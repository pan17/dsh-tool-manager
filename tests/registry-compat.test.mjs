import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  activateToolRegistryCompat,
  deactivateToolRegistryCompat,
  installToolRegistryCompat,
} from "../dist/registry-compat.js";

function tool(name) {
  return {
    name,
    description: name,
    parameters: {},
    output: { schema: { type: "object", additionalProperties: true } },
  };
}

/** A minimal 0.3-shaped service: getAll/execute plus a selectable root. */
class NewToolsService {
  constructor(root) {
    this.root = root;
  }

  getAll(scope) {
    return this.root.getAll(scope);
  }

  execute(input) {
    this.lastInput = input;
    return input;
  }

  selectBaseRoot() {
    return this.root;
  }

  register() {
    return () => {};
  }

  restrict() {
    return () => {};
  }
}

function hooks(agent, { dispatchGrouped = true } = {}) {
  return {
    beforeRead() {},
    declarationHidden: (scope) => scope === agent ? new Set(["grouped", "disabled"]) : undefined,
    callHidden: (scope) => scope === agent ? new Set(dispatchGrouped ? ["disabled"] : ["grouped", "disabled"]) : undefined,
    dispatchAllowed: (scope, name) => dispatchGrouped && scope === agent && name === "grouped",
  };
}

describe("ToolRegistryCompat", { concurrency: false }, () => {
  it("leaves a host with the native schemas() method untouched", () => {
    const oldTools = { schemas: () => [], register: () => () => {}, restrict: () => () => {} };
    assert.equal(installToolRegistryCompat(oldTools), false);
  });

  it("projects native definitions and hides declarations from getAll", () => {
    const definitions = [tool("visible"), tool("grouped"), tool("disabled")];
    const root = { getAll: () => definitions };
    const tools = new NewToolsService(root);
    const agent = { id: "agent" };
    const h = hooks(agent);
    assert.equal(installToolRegistryCompat(tools), true);
    activateToolRegistryCompat(h);
    assert.deepEqual(tools.getAll(agent).map((item) => item.name), ["visible"]);
    assert.deepEqual(tools.schemas(agent).map((item) => item.name), ["visible", "grouped", "disabled"]);
    deactivateToolRegistryCompat(h);
  });

  it("lets a grouped MCP declaration through the execute wrapper without declaring it", () => {
    const definitions = [tool("visible"), tool("grouped"), tool("disabled")];
    const root = { getAll: () => definitions };
    const tools = new NewToolsService(root);
    const agent = { id: "agent" };
    const h = hooks(agent);
    installToolRegistryCompat(tools);
    activateToolRegistryCompat(h);
    const step = {
      agent,
      declarations: [definitions[0]],
      declares(definition) { return this.declarations.includes(definition); },
    };
    tools.execute({ calls: [], agent, toolStep: step });
    assert.equal(tools.lastInput.toolStep.declares(definitions[1]), true);
    assert.equal(tools.lastInput.toolStep.declares(definitions[2]), false);
    deactivateToolRegistryCompat(h);
  });

  it("filters PTC bindings and SDK text while keeping program bindings for MCP", () => {
    const definitions = [tool("visible"), tool("grouped"), tool("disabled")];
    const root = {
      getAll: () => [tool("run_code")],
      bindings: () => definitions,
      renderSdk(step) {
        return this.bindings(step.agent, step).map((item) => item.name).join(",");
      },
      get: () => tool("run_code"),
    };
    const tools = new NewToolsService(root);
    const agent = { id: "agent" };
    const h = hooks(agent);
    installToolRegistryCompat(tools);
    activateToolRegistryCompat(h);
    // Reading definitions is what discovers and wraps a PTC root in the plugin.
    assert.deepEqual(tools.schemas(agent).map((item) => item.name), ["visible", "grouped", "disabled"]);
    assert.deepEqual(root.bindings(agent).map((item) => item.name), ["visible", "grouped"]);
    const step = { agent, declarations: tools.getAll(agent) };
    assert.equal(root.renderSdk(step), "visible");
    assert.deepEqual(tools.definitions(agent).map((item) => item.name), ["visible", "grouped", "disabled"]);
    const executor = tools.selectExecutor(agent);
    assert.match(executor.renderSdk(definitions), /visible,grouped,disabled/);
    deactivateToolRegistryCompat(h);
  });

  it("filters a 0.4-style PTC root whose bindings pin per ToolStep", () => {
    const definitions = [tool("visible"), tool("grouped"), tool("disabled")];
    const runCode = tool("run_code");
    const pinned = new WeakMap();
    const root = {
      getAll: () => [runCode],
      get: (name) => (name === "run_code" ? runCode : undefined),
      bindings(scope, toolStep) {
        if (toolStep === undefined) return definitions;
        let stepBindings = pinned.get(toolStep);
        if (stepBindings === undefined) {
          stepBindings = [...definitions];
          pinned.set(toolStep, stepBindings);
        }
        return stepBindings;
      },
      renderSdk(toolStep) {
        const blocks = this.bindings(toolStep.agent, toolStep).map((item) => (
          "Available `run_code` tool `" + item.name + "`:\n" + item.description
          + "\n```ts\ntools." + item.name + ": (args: {}) => Promise<unknown>\n```"
        ));
        return "## Writing code for run_code\n\n" + blocks.join("\n\n");
      },
      declaredBy(toolStep) {
        return toolStep.declarations.includes(runCode);
      },
    };
    const tools = new NewToolsService(root);
    const agent = { id: "agent" };
    const h = hooks(agent);
    installToolRegistryCompat(tools);
    activateToolRegistryCompat(h);
    assert.deepEqual(tools.schemas(agent).map((item) => item.name), ["visible", "grouped", "disabled"]);
    const step = { agent, declarations: tools.getAll(agent) };
    assert.deepEqual(step.declarations.map((item) => item.name), ["run_code"]);
    assert.equal(root.declaredBy(step), true);
    assert.deepEqual(root.bindings(agent, step).map((item) => item.name), ["visible", "grouped"]);
    const sdk = root.renderSdk(step);
    assert.match(sdk, /Available `run_code` tool `visible`:/);
    assert.doesNotMatch(sdk, /`grouped`|`disabled`/);
    const executor = tools.selectExecutor(agent);
    assert.match(executor.renderSdk(definitions), /`visible`[\s\S]*`grouped`[\s\S]*`disabled`/);
    deactivateToolRegistryCompat(h);
  });

  it("reads a 0.4 tools:ptc-only section record whose text is a function", () => {
    const definitions = [tool("visible")];
    const runCode = tool("run_code");
    const root = {
      getAll: () => [runCode],
      get: () => runCode,
      bindings: () => definitions,
      renderSdk: () => "sdk",
    };
    const tools = new NewToolsService(root);
    tools.ctx = {
      get(name) {
        if (name !== "systemPrompt") return undefined;
        return {
          layers: {
            global: {
              sections: new Map([["tools:ptc-only", [{
                definition: {
                  text: ({ toolStep }) => (
                    toolStep.declarations.includes(runCode) ? "`run_code` is the only tool you can call directly" : ""
                  ),
                },
              }]]]),
            },
          },
        };
      },
    };
    const agent = { id: "agent" };
    const h = hooks(agent);
    installToolRegistryCompat(tools);
    activateToolRegistryCompat(h);
    const executor = tools.selectExecutor(agent);
    assert.deepEqual(executor.sections.map((section) => section.text), ["`run_code` is the only tool you can call directly"]);
    deactivateToolRegistryCompat(h);
  });
});
