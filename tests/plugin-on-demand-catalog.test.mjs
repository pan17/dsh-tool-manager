import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ToolPolicyRuntime } from "../dist/runtime.js";
import { buildSnapshot } from "../dist/snapshot.js";
import { estimateToolsTokens, presetTokenStats } from "../dist/stats.js";
import { createPresetCatalog, DefaultPresetMount } from "../dist/index.js";

function schema(name) {
  return { name, description: name, parameters: {} };
}

function host() {
  const full = ["read", "bcdp_help", "bcdp_snapshot", "bcdp_click"].map(schema);
  const injected = ["read", "bcdp_help"].map(schema);
  const scopedTools = {
    schemas: () => injected,
    register: () => () => {},
    restrict: () => () => {},
    guard: () => () => {},
  };
  const hostTools = {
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
  return { context };
}

describe("plugin on-demand recognition", () => {
  it("marks tools whose only source is the unscoped host inventory", async () => {
    const h = host();
    const runtime = new ToolPolicyRuntime(h.context, { composedPreset: () => "standard" }, {
      presets: { standard: { disabled: [], groups: [] } },
    });
    runtime.start();

    const schemas = runtime.observedSchemasFor("standard");
    assert.deepEqual(schemas.filter((item) => item.pluginOnDemand === true).map((item) => item.name), ["bcdp_snapshot", "bcdp_click"]);
    assert.deepEqual(schemas.filter((item) => item.pluginOnDemand !== true).map((item) => item.name), ["read", "bcdp_help"]);
    assert.ok(runtime.observedSchemasFor("standard", { hostInventory: false }).every((item) => item.pluginOnDemand === undefined));
    await runtime.dispose();
  });

  it("projects pluginOnDemand into the snapshot view and token stats", async () => {
    const presets = {
      async compositionInventory() { return [{ id: "standard", isDefault: true }]; },
      async acquireScope() { return { key: "standing-standard", async [Symbol.asyncDispose]() {} }; },
    };
    const tools = { schemas: () => [schema("read")] };
    const observed = [
      { ...schema("bcdp_snapshot"), pluginOnDemand: true },
      { ...schema("read"), pluginOnDemand: true },
    ];
    const snapshot = await buildSnapshot(presets, tools, { presets: {} }, 1, "/tmp/tool-manager.json", () => observed);
    const preset = snapshot.presets[0];
    const byName = new Map(preset.tools.map((tool) => [tool.name, tool]));

    assert.equal(byName.get("bcdp_snapshot").pluginOnDemand, true);
    assert.equal(byName.get("read").pluginOnDemand, undefined);
    assert.equal(preset.tokenStats.pluginOnDemandTools, 1);
    assert.equal(preset.tokenStats.pluginOnDemandTokens, estimateToolsTokens([byName.get("bcdp_snapshot")]));
    assert.equal(preset.tokenStats.alwaysOnTools, 1);
    assert.equal(preset.tokenStats.alwaysOnTokens, estimateToolsTokens([byName.get("read")]));
  });

  it("buckets a pluginOnDemand tool out of alwaysOn in presetTokenStats", () => {
    const stats = presetTokenStats(
      [schema("read"), { ...schema("remote_list"), pluginOnDemand: true }],
      { disabled: [], groups: [] },
    );
    assert.equal(stats.alwaysOnTools, 1);
    assert.equal(stats.pluginOnDemandTools, 1);
    assert.ok(stats.pluginOnDemandTokens > 0);
  });

  it("clears the mark when a scoped read already saw the tool", async () => {
    const live = { schemas: () => [schema("read"), schema("bcdp_snapshot")] };
    const agent = { ctx: { get: (name) => (name === "tools" ? live : undefined) } };
    const presets = {
      composedPreset: () => "standard",
      async compositionInventory() { return [{ id: "standard", isDefault: true }]; },
    };
    const catalog = createPresetCatalog({
      context: { get(name) { return name === "agents" ? { list: () => [agent] } : undefined; }, on: () => () => {} },
      presets,
      probe: { inspect: async () => { throw new Error("must not probe a live preset"); } },
      defaultPreset: new DefaultPresetMount({ acquireScope: async () => { throw new Error("no compose"); } }, () => {}),
      observed: () => [
        { ...schema("bcdp_snapshot"), pluginOnDemand: true },
        { ...schema("inventory_only"), pluginOnDemand: true },
      ],
    });
    await catalog.ensureAll();
    const byName = new Map(catalog.schemasFor("standard").map((item) => [item.name, item]));
    assert.notEqual(byName.get("bcdp_snapshot").pluginOnDemand, true);
    assert.equal(byName.get("inventory_only").pluginOnDemand, true);
  });
});
