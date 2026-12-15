import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ToolPolicyRuntime } from "../dist/runtime.js";

function schema(name) {
  return { name, description: name, parameters: {} };
}

/**
 * A 0.3 AgentToolRegistry has two different views:
 *  - scoped `getAll(agent)` is the per-Agent `added` set, which dsh-browser-cdp
 *    replaces from `namesFor(depth)` when `toolInjection` is lazy -> always;
 *  - unscoped `getAll()` lists the complete registered inventory.
 * The settings page must list the latter: toggling `toolInjection` to lazy
 * must not make the tools disappear from 工具管理.
 */
function host() {
  const full = ["read", "bcdp_help", "bcdp_snapshot", "bcdp_click"].map(schema);
  let injected = ["read", "bcdp_help"].map(schema); // lazy: only the entry tool is added
  const scopedTools = {
    schemas: () => injected,
    register: () => () => {},
    restrict: () => () => {},
    guard: () => () => {},
  };
  const hostTools = {
    // DSH 0.3's AgentToolRegistry.getAll(undefined) is the complete catalog.
    schemas(scope) { return scope === undefined ? full : []; },
    register: () => () => {},
    restrict: () => () => {},
  };
  const agent = {
    id: "session-1",
    ctx: { get: (name) => (name === "tools" ? scopedTools : undefined), on: () => () => {} },
    session: { seq: 0, eventAt: () => undefined, surface: { nodes: [] } },
  };
  const context = {
    get(name) {
      if (name === "tools") return hostTools;
      if (name === "agents") return { list: () => [agent] };
      return undefined;
    },
    on: () => () => {},
  };
  return {
    context,
    full,
    setInjected: (names) => { injected = names.map(schema); },
  };
}

describe("dsh-browser-cdp toolInjection switches", () => {
  it("keeps tools that are not injected by a lazy Agent in the settings catalog", async () => {
    const h = host();
    const runtime = new ToolPolicyRuntime(h.context, { composedPreset: () => "standard" }, {
      presets: { standard: { disabled: [], groups: [] } },
    });
    runtime.start();

    // After toolInjection=lazy the Agent-scoped view (the `added` set) holds
    // only bcdp_help. The settings catalog still has to offer every registered
    // bcdp_* tool, otherwise the group becomes an empty group after the switch.
    assert.deepEqual(
      runtime.observedSchemasFor("standard").map((item) => item.name),
      ["read", "bcdp_help", "bcdp_snapshot", "bcdp_click"],
    );
    await runtime.dispose();
  });

  it("recovers the full catalog after a lazy -> always round trip", async () => {
    const h = host();
    const runtime = new ToolPolicyRuntime(h.context, { composedPreset: () => "standard" }, {
      presets: { standard: { disabled: [], groups: [] } },
    });
    runtime.start();

    h.setInjected(["bcdp_help"]); // switch to lazy: set shrinks to the lone entry
    assert.equal(runtime.observedSchemasFor("standard").length, 4);
    h.setInjected(["read", "bcdp_help", "bcdp_snapshot", "bcdp_click"]); // back to always
    assert.deepEqual(
      runtime.observedSchemasFor("standard").map((item) => item.name),
      ["read", "bcdp_help", "bcdp_snapshot", "bcdp_click"],
    );
    await runtime.dispose();
  });
});
