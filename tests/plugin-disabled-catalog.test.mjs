import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ToolPolicyRuntime } from "../dist/runtime.js";
import { createPresetCatalog, DefaultPresetMount } from "../dist/index.js";

function schema(name) {
  return { name, description: name, parameters: {} };
}

function eventBus() {
  const listeners = new Map();
  return {
    on(event, listener) {
      listeners.set(event, [...(listeners.get(event) ?? []), listener]);
      return () => {};
    },
    emit(event) {
      for (const listener of listeners.get(event) ?? []) listener();
    },
  };
}

describe("disabling dsh-browser-cdp removes its tools from the catalog", () => {
  it("drops a disabled plugin's schemas from observedSchemasFor after tools/change", async () => {
    let registered = ["read", "bcdp_help", "bcdp_snapshot"].map(schema);
    const scopedTools = {
      schemas: () => registered,
      register: () => () => {},
      restrict: () => () => {},
      guard: () => () => {},
    };
    const hostTools = {
      schemas: () => registered,
      register: () => () => {},
      restrict: () => () => {},
    };
    const agent = {
      id: "session-1",
      ctx: { get: (name) => (name === "tools" ? scopedTools : undefined), on: () => () => {} },
      session: { seq: 0, eventAt: () => undefined, surface: { nodes: [] } },
    };
    const bus = eventBus();
    const context = {
      get(name) {
        if (name === "tools") return hostTools;
        if (name === "agents") return { list: () => [agent] };
        return undefined;
      },
      on: bus.on,
    };
    const runtime = new ToolPolicyRuntime(context, { composedPreset: () => "standard" }, {
      presets: { standard: { disabled: [], groups: [] } },
    });
    runtime.start();
    assert.deepEqual(runtime.observedSchemasFor("standard").map((item) => item.name), ["read", "bcdp_help", "bcdp_snapshot"]);

    // The plugin is disabled: its registrations and its Agent-scoped entry are gone.
    registered = ["read"].map(schema);
    bus.emit("tools/change");
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));

    assert.deepEqual(runtime.observedSchemasFor("standard").map((item) => item.name), ["read"]);
    await runtime.dispose();
  });

  it("does not keep a union cache of a disabled plugin's tools in the settings catalog", async () => {
    let liveSchemas = ["pwsh", "bcdp_help", "bcdp_snapshot"].map(schema);
    const live = { schemas: () => liveSchemas };
    const agent = {
      ctx: { get: (name) => (name === "tools" ? live : undefined) },
    };
    const bus = eventBus();
    const presets = {
      composedPreset: () => "standard",
      async compositionInventory() { return [{ id: "standard", isDefault: true }]; },
    };
    const catalog = createPresetCatalog({
      context: {
        get(name) { return name === "agents" ? { list: () => [agent] } : undefined; },
        on: bus.on,
      },
      presets,
      probe: { inspect: async () => { throw new Error("must not probe a live preset"); } },
      defaultPreset: new DefaultPresetMount({ acquireScope: async () => { throw new Error("no compose"); } }, () => {}),
      observed: () => [],
    });
    await catalog.ensureAll();
    assert.deepEqual(catalog.schemasFor("standard").map((item) => item.name), ["pwsh", "bcdp_help", "bcdp_snapshot"]);

    liveSchemas = ["pwsh"].map(schema);
    bus.emit("tools/change");
    await new Promise((resolve) => setImmediate(resolve));
    await catalog.ensureAll();

    assert.deepEqual(catalog.schemasFor("standard").map((item) => item.name), ["pwsh"]);
  });
});
