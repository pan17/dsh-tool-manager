import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sameService, serviceIdentity } from "../dist/dsh.js";
import { ToolPolicyRuntime } from "../dist/runtime.js";
import { createPresetCatalog, DefaultPresetMount, PresetSchemaProbe } from "../dist/index.js";
import { PresetBindingRepair } from "../dist/preset-repair.js";
import { buildSnapshot } from "../dist/snapshot.js";
import { TOOL_MANAGER_PROBE_SESSION_ID } from "../dist/types.js";

const CORDIS_ORIGINAL = Symbol.for("cordis.original");

/** One fresh traceable Proxy per context read, like Cordis's getTraceable(). */
function cordisProxy(target) {
  return new Proxy(target, {
    get(object, prop, receiver) {
      if (prop === CORDIS_ORIGINAL) return object;
      return Reflect.get(object, prop, receiver);
    },
  });
}

function schema(name) {
  return { name, description: name, parameters: {} };
}

describe("Cordis service identity", () => {
  it("unwraps fresh proxies to the same underlying service", () => {
    const raw = { answer: 42 };
    const first = cordisProxy(raw);
    const second = cordisProxy(raw);
    assert.notEqual(first, second);
    assert.equal(serviceIdentity(first), raw);
    assert.equal(sameService(first, second), true);
    assert.equal(sameService(cordisProxy(first), second), true);
    assert.equal(sameService(first, { answer: 42 }), false);
    assert.equal(sameService(undefined, undefined), true);
    assert.equal(sameService(first, undefined), false);
  });

  it("keeps the runtime's observed schemas across fresh proxies in observe/reconcile", async () => {
    const scopedSchemas = ["read", "subagent"].map(schema);
    const scopedTools = {
      schemas() { return scopedSchemas; },
      register() { return () => {}; },
      restrict() { return () => {}; },
      guard() { return () => {}; },
    };
    const agent = {
      id: "session-1",
      ctx: { get(name) { return name === "tools" ? scopedTools : undefined; }, on() { return () => {}; } },
      session: { seq: 0, eventAt: () => undefined, surface: { nodes: [] } },
    };
    const context = {
      get(name) {
        if (name === "tools") return { schemas: () => [], register: () => () => {}, restrict: () => () => {} };
        if (name === "agents") return { list: () => [agent] };
        if (name === "logger") return { warn() {} };
        return undefined;
      },
      on() { return () => {}; },
    };
    let raw = { composedPreset: () => "standard" };
    const settings = { presets: { standard: { disabled: ["subagent"], groups: [] } } };
    const runtime = new ToolPolicyRuntime(context, () => cordisProxy(raw), settings);

    runtime.start();
    assert.deepEqual(runtime.observedSchemasFor("standard").map((item) => item.name), ["read", "subagent"]);
    runtime.update(settings);
    assert.deepEqual(runtime.observedSchemasFor("standard").map((item) => item.name), ["read", "subagent"]);

    // A genuinely different instance is still a new registry generation.
    raw = { composedPreset: () => "standard" };
    runtime.update(settings);
    assert.deepEqual(runtime.observedSchemasFor("standard").map((item) => item.name), ["read", "subagent"]);
    await runtime.dispose();
  });

  it("keeps the preset catalog cache when every read returns a fresh proxy", async () => {
    const raw = { composedPreset: () => undefined };
    const tools = { schemas: () => [], register: () => () => {}, restrict: () => () => {} };
    const context = {
      get(name) {
        if (name === "agents") return { list: () => [] };
        if (name === "tools") return tools;
        return undefined;
      },
      on() { return () => {}; },
    };
    const presets = {
      async compositionInventory() { return [{ id: "standard", isDefault: true }, { id: "minimal", isDefault: false }]; },
      async acquireScope() { return { key: undefined, async [Symbol.asyncDispose]() {} }; },
    };
    let inspected = [];
    const catalog = createPresetCatalog({
      context,
      presets: () => cordisProxy(presets),
      probe: { async inspect(id) { inspected.push(id); return [schema(`tool-${id}`)]; } },
      defaultPreset: { async ensure() {} },
      observed: () => [],
    });
    await catalog.ensure("standard");
    await catalog.ensure("minimal");
    assert.deepEqual(catalog.schemasFor("standard").map((item) => item.name), ["tool-standard"]);
    assert.deepEqual(catalog.schemasFor("minimal").map((item) => item.name), ["tool-minimal"]);
    assert.deepEqual(inspected, ["standard", "minimal"]);
  });

  it("composes the default preset once for fresh proxies of the same registry", async () => {
    let composed = 0;
    const raw = {
      async acquireScope() {
        composed += 1;
        return { key: undefined, async [Symbol.asyncDispose]() {} };
      },
    };
    const mount = new DefaultPresetMount(() => cordisProxy(raw), () => {});
    await mount.ensure();
    await mount.ensure();
    assert.equal(composed, 1);
  });

  it("only records a retired instance when the service really changes", () => {
    delete globalThis[Symbol.for("dsh-tool-manager.preset-registry-history")];
    const first = { composedPreset: () => "standard" };
    const second = { composedPreset: () => "standard" };
    const repair = new PresetBindingRepair({ warn: () => {} });
    repair.observe(cordisProxy(first));
    repair.observe(cordisProxy(first));
    assert.equal(repair.diagnostics().retired, false);
    repair.observe(cordisProxy(second));
    assert.equal(repair.diagnostics().retired, true);
  });

  it("rebinds the probe only when the service really changes", async () => {
    let created = 0;
    const tools = { schemas: () => [schema("read")] };
    const context = {
      get(name) {
        if (name === "agents") {
          return {
            list: () => [],
            async create(options) {
              created += 1;
              const handle = { agent: { ctx: { get: (s) => (s === "tools" ? tools : undefined) } }, async dispose() {} };
              await options.setup?.(handle.agent.ctx, handle.agent);
              return handle;
            },
          };
        }
        if (name === "sessionPersistence") return { stat: async () => undefined };
        return undefined;
      },
      on() { return () => {}; },
    };
    const raw = { composedPreset: () => "standard", async mount() {}, async recompose() {} };
    const probe = new PresetSchemaProbe(context, () => cordisProxy(raw));
    await probe.inspect("standard");
    await probe.inspect("standard");
    assert.equal(created, 1);
    await probe.dispose();
  });

  it("does not apply restrict() or guard() to the probe Agent", async () => {
    let restricted = 0;
    let guarded = 0;
    const probeAgent = {
      id: TOOL_MANAGER_PROBE_SESSION_ID,
      ctx: {
        get(name) {
          return name === "tools" ? {
            schemas: () => [schema("bcdp_help")],
            register: () => () => {},
            restrict() { restricted += 1; return () => {}; },
            guard() { guarded += 1; return () => {}; },
          } : undefined;
        },
        on() { return () => {}; },
      },
      session: { seq: 0, eventAt: () => undefined, surface: { nodes: [] } },
    };
    const context = {
      get(name) {
        if (name === "tools") return { schemas: () => [], register: () => () => {}, restrict: () => () => {} };
        if (name === "agents") return { list: () => [probeAgent] };
        return undefined;
      },
      on() { return () => {}; },
    };
    const runtime = new ToolPolicyRuntime(context, { composedPreset: () => "standard" }, {
      presets: { standard: { disabled: ["bcdp_help"], groups: [] } },
    });
    runtime.start();
    assert.equal(restricted, 0);
    assert.equal(guarded, 0);
    await runtime.dispose();
  });

  it("syncs a live Agent's baseline in observedSchemasFor when tools land after agent/created", async () => {
    let tools = ["read"].map(schema);
    let restricted = new Set();
    const scopedTools = {
      schemas() { return tools.filter((item) => !restricted.has(item.name)); },
      register: () => () => {},
      restrict({ deny }) { restricted = new Set(deny); return () => { restricted = new Set(); }; },
      guard: () => () => {},
    };
    const agent = {
      id: "session-1",
      ctx: { get: (name) => (name === "tools" ? scopedTools : undefined), on: () => () => {} },
      session: { seq: 0, eventAt: () => undefined, surface: { nodes: [] } },
    };
    const context = {
      get(name) {
        if (name === "tools") return { schemas: () => [], register: () => () => {}, restrict: () => () => {} };
        if (name === "agents") return { list: () => [agent] };
        return undefined;
      },
      on: () => () => {},
    };
    const runtime = new ToolPolicyRuntime(context, { composedPreset: () => "standard" }, {
      presets: { standard: { disabled: ["read"], groups: [{ name: "浏览器（bcdp）", patterns: ["bcdp_*"] }] } },
    });
    runtime.start();
    // A plugin adding its Agent-scoped tools after agent/created, without a tools/change edge.
    tools = [...tools, ...["bcdp_help", "bcdp_snapshot"].map(schema)];
    assert.deepEqual(runtime.observedSchemasFor("standard").map((item) => item.name), ["read", "bcdp_help", "bcdp_snapshot"]);
    await runtime.dispose();
  });

  it("buildSnapshot resolves an on-demand group whose members live only in Agent scope", async () => {
    const scoped = ["read", "bcdp_help", "bcdp_snapshot"].map(schema);
    const agent = {
      id: "session-1",
      ctx: {
        get(name) {
          if (name !== "tools") return undefined;
          return { schemas: () => scoped, register: () => () => {}, restrict: () => () => {}, guard: () => () => {} };
        },
        on: () => () => {},
      },
      session: { seq: 0, eventAt: () => undefined, surface: { nodes: [] } },
    };
    const context = {
      get(name) {
        if (name === "tools") return { schemas: () => [], register: () => () => {}, restrict: () => () => {} };
        if (name === "agents") return { list: () => [agent] };
        return undefined;
      },
      on: () => () => {},
    };
    const settings = { presets: { standard: { disabled: [], groups: [{ name: "浏览器（bcdp）", patterns: ["bcdp_*"] }] } } };
    const runtime = new ToolPolicyRuntime(context, { composedPreset: () => "standard" }, settings);
    runtime.start();

    const presets = {
      async compositionInventory() { return [{ id: "standard", isDefault: true }]; },
      async acquireScope() { return { key: "standing", async [Symbol.asyncDispose]() {} }; },
    };
    const standingTools = { schemas: () => [schema("read")] };
    const snapshot = await buildSnapshot(presets, standingTools, settings, 1, "/tmp/tool-manager-test.json",
      (id) => runtime.observedSchemasFor(id));
    const view = snapshot.presets[0];
    assert.deepEqual(view.groups[0].tools, ["bcdp_help", "bcdp_snapshot"]);
    assert.deepEqual(view.orphans.emptyGroups, []);
    await runtime.dispose();
  });
});
