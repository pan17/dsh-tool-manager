import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ToolPolicyRuntime } from "../dist/runtime.js";
import { installToolRegistryCompat } from "../dist/registry-compat.js";

/**
 * A 0.3-shaped ToolsService whose `bash` definition reads the tool surface
 * from its description getter, like dsh-gitbash-shell 0.59.1 does.
 */
class NewToolsService {
  constructor(root) {
    this.root = root;
  }

  getAll(scope) {
    return this.root.getAll(scope);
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

function schema(name) {
  return { name, description: name, parameters: {} };
}

describe("syncBaseline re-entrancy (issue #20)", { concurrency: false }, () => {
  it("does not recurse through a description getter calling getAll during beforeRead", async () => {
    let descriptionReads = 0;
    const definitions = [
      {
        name: "bash",
        parameters: {},
        get description() {
          descriptionReads += 1;
          if (descriptionReads > 1000) throw new Error("syncBaseline recursion");
          return `bash (${tools.getAll(agent).length} tools)`;
        },
      },
      schema("read"),
    ];
    const root = { getAll: () => definitions };
    const tools = new NewToolsService(root);
    let agent;
    agent = {
      id: "session-1",
      ctx: {
        get(name) {
          return name === "tools" ? tools : undefined;
        },
        on() {
          return () => {};
        },
      },
      session: { seq: 0, eventAt: () => undefined, surface: { nodes: [] } },
    };
    const warnings = [];
    const context = {
      get(name) {
        if (name === "tools") return tools;
        if (name === "agents") return { list: () => [agent] };
        if (name === "logger") return { warn: (message) => warnings.push(message) };
        return undefined;
      },
      on() {
        return () => {};
      },
    };

    assert.equal(installToolRegistryCompat(tools), true);
    const runtime = new ToolPolicyRuntime(context, { composedPreset: () => "standard" }, {
      presets: { standard: { disabled: [], groups: [] } },
    });
    runtime.start();

    const all = tools.getAll(agent);
    assert.equal(all.length, 2);
    assert.ok(descriptionReads > 0);
    assert.ok(descriptionReads < 100, `description getter read ${descriptionReads} times`);
    assert.deepEqual(warnings, []);
    await runtime.dispose();
  });
});
