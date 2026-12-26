import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ToolPolicyRuntime } from "../dist/runtime.js";
import { deactivateToolRegistryCompat } from "../dist/registry-compat.js";

const LOADER_NAME = "mcp__tencent-docs__load_tools";
const GET_USER = "mcp__tencent-docs__get_user_info";
const GUIDANCE_SECTION = "mcp:tencent-docs:tools";
const GROUP = "腾讯文档工具";

function schema(name, description = name) {
  return { name, description, parameters: {} };
}

/** Loader definition shaped like the official McpToolLoader registration. */
function loaderDefinition() {
  return {
    ...schema(LOADER_NAME, "Add tools from MCP server tencent-docs to your tool list."),
    guidance: {
      section: GUIDANCE_SECTION,
      order: "MCP_SERVERS",
      text: () => "### On-demand tools from MCP server tencent-docs\n\n- get_user_info: 查询当前登录用户的个人信息",
    },
  };
}

/**
 * A 0.3-shaped ToolsService whose root reads are counted and whose scoped view
 * honors restrict(). The scoped view is a separate object from the host view,
 * as the Cordis context proxies are in a real Host.
 */
class CompatTools {
  constructor(root) {
    this.root = root;
    this.guardFn = undefined;
    this.registered = [];
  }

  getAll(scope) {
    return this.root.getAll(scope);
  }

  execute(input) {
    return input;
  }

  selectBaseRoot() {
    return this.root;
  }

  register(definition) {
    this.registered.push(definition);
    return () => {};
  }

  restrict(filter) {
    return this.root.restrict(filter);
  }

  guard(guard) {
    this.guardFn = guard;
    return () => {};
  }
}

function createHarness({ definitions, preset }) {
  let denied = new Set();
  let getAllCalls = 0;
  const hostRoot = {
    getAll() {
      getAllCalls += 1;
      return definitions;
    },
    restrict() {
      return () => {};
    },
  };
  const scopedRoot = {
    getAll() {
      getAllCalls += 1;
      return definitions.filter((definition) => !denied.has(definition.name));
    },
    restrict(filter) {
      const added = (filter.deny ?? []).filter((name) => !denied.has(name));
      for (const name of added) denied.add(name);
      return () => {
        for (const name of added) denied.delete(name);
      };
    },
  };
  const hostTools = new CompatTools(hostRoot);
  const scopedTools = new CompatTools(scopedRoot);
  const listeners = new Map();
  const agent = {
    id: "compat-reentrancy-agent",
    ctx: {
      get(name) {
        return name === "tools" ? scopedTools : undefined;
      },
      on() {
        return () => {};
      },
    },
    session: { seq: 0, surface: { nodes: [] }, eventAt: () => undefined },
  };
  const context = {
    get(name) {
      if (name === "tools") return hostTools;
      if (name === "agents") return { list: () => [agent] };
      return undefined;
    },
    on(name, callback) {
      const list = listeners.get(name) ?? [];
      list.push(callback);
      listeners.set(name, list);
      return () => {};
    },
  };
  const runtime = new ToolPolicyRuntime(context, { composedPreset: () => "standard" }, {
    presets: { standard: preset },
  });
  return {
    runtime,
    agent,
    hostTools,
    scopedTools,
    definitions,
    getAllCalls: () => getAllCalls,
    resetCalls: () => {
      getAllCalls = 0;
    },
    emit: (name) => {
      for (const callback of listeners.get(name) ?? []) callback();
    },
  };
}

describe("offeredByLoader re-entrancy (issue #22)", { concurrency: false }, () => {
  it("does not recurse through the getAll wrapper when no official loader exists", async () => {
    const harness = createHarness({
      definitions: [schema("read"), schema("write")],
      preset: { disabled: ["write"], groups: [] },
    });
    harness.runtime.start();
    try {
      assert.ok(harness.getAllCalls() < 100, `getAll called ${harness.getAllCalls()} times during start`);
      harness.resetCalls();
      assert.deepEqual(harness.hostTools.getAll(harness.agent).map((item) => item.name), ["read"]);
      assert.ok(harness.getAllCalls() < 100, `getAll called ${harness.getAllCalls()} times on a read`);
    } finally {
      await harness.runtime.dispose();
      deactivateToolRegistryCompat(undefined);
    }
  });

  it("hides a closed loader's loaded tools after tools/change without recursing", async () => {
    const harness = createHarness({
      definitions: [loaderDefinition(), schema("read")],
      preset: { disabled: [], groups: [{ name: GROUP, patterns: [LOADER_NAME] }] },
    });
    harness.runtime.start();
    try {
      // The official load_tools registered this offered tool in the Agent's own scope.
      harness.definitions.push(schema(GET_USER));
      // tools/change invalidates offeredByLoaderCache and defers the baseline refresh.
      harness.emit("tools/change");
      harness.resetCalls();
      assert.deepEqual(harness.hostTools.getAll(harness.agent).map((item) => item.name), ["read"]);
      assert.ok(harness.getAllCalls() < 100, `getAll called ${harness.getAllCalls()} times after tools/change`);
      assert.match(harness.scopedTools.guardFn({ name: GET_USER }), /腾讯文档工具/);

      await new Promise((resolve) => setImmediate(resolve));
      harness.resetCalls();
      assert.deepEqual(harness.hostTools.getAll(harness.agent).map((item) => item.name), ["read"]);
      assert.ok(harness.getAllCalls() < 100, `getAll called ${harness.getAllCalls()} times after the refresh`);

      // Opening the loader's group restores load_tools and its loaded tools together.
      const discovery = harness.hostTools.registered.find((item) => item.name === "tool_list");
      await discovery.execute({ group: GROUP }, { agent: harness.agent });
      assert.deepEqual(
        harness.hostTools.getAll(harness.agent).map((item) => item.name).sort(),
        [GET_USER, LOADER_NAME, "read"].sort(),
      );
      assert.equal(harness.scopedTools.guardFn({ name: GET_USER }), undefined);
    } finally {
      await harness.runtime.dispose();
      deactivateToolRegistryCompat(undefined);
    }
  });
});
