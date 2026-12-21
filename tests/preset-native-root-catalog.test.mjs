import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { compositionDeclaresNativeRoot } from "../dist/dsh.js";
import { visiblePresetToolNames } from "../dist/index.js";
import { ToolPolicyRuntime } from "../dist/runtime.js";
import { buildSnapshot } from "../dist/snapshot.js";

function schema(name) {
  return { name, description: name, parameters: {} };
}

/** What the built-in chat Preset's `tool-registry-native` allow list leaves. */
const CHAT_TOOLS = ["web_search", "web_fetch"];
/** Everything the deployment-wide unscoped root can see. */
const HOST_INVENTORY = ["read", "web_search", "web_fetch", "mcp__demo__run", "browser_click"];

const CHAT_ROOT_ROW = {
  entryId: "tool-registry-native",
  moduleName: "@deepseek-ai/dsh-tool-registry-native",
  enabled: true,
};

function compositions() {
  return [
    {
      id: "standard",
      isDefault: true,
      rows: [{ entryId: "tool-web", moduleName: "@deepseek-ai/dsh-tool-web", enabled: true }],
    },
    {
      id: "chat",
      isDefault: false,
      rows: [
        CHAT_ROOT_ROW,
        { entryId: "tool-web", moduleName: "@deepseek-ai/dsh-tool-web", enabled: true },
      ],
    },
  ];
}

function host() {
  const hostTools = {
    schemas(scope) {
      if (scope === undefined) return HOST_INVENTORY.map(schema);
      return (scope === "chat-scope" ? CHAT_TOOLS : HOST_INVENTORY).map(schema);
    },
    names(scope) {
      return { known: scope === undefined ? HOST_INVENTORY : [] };
    },
    register() { return () => {}; },
    restrict() { return () => {}; },
    guard() { return () => {}; },
  };
  const context = {
    get(name) {
      if (name === "tools") return hostTools;
      if (name === "agents") return { list: () => [] };
      return undefined;
    },
    on() { return () => {}; },
  };
  const presets = {
    async compositionInventory() { return compositions(); },
    async acquireScope(id) {
      return { key: `${id}-scope`, async [Symbol.asyncDispose]() {} };
    },
  };
  return { hostTools, context, presets };
}

describe("a Preset with its own native tool root", () => {
  it("is recognised from the composition inventory rows", () => {
    assert.equal(compositionDeclaresNativeRoot(compositions()[1]), true);
    assert.equal(compositionDeclaresNativeRoot(compositions()[0]), false);
    assert.equal(compositionDeclaresNativeRoot(undefined), false);
    assert.equal(compositionDeclaresNativeRoot({
      id: "chat",
      isDefault: false,
      rows: [{ ...CHAT_ROOT_ROW, enabled: false }],
    }), false);
    assert.equal(compositionDeclaresNativeRoot({
      id: "chat",
      isDefault: false,
      rows: [{ ...CHAT_ROOT_ROW, enabled: "conditional" }],
    }), true);
  });

  it("does not inherit the deployment-wide inventory into the chat snapshot", async () => {
    const h = host();
    const runtime = new ToolPolicyRuntime(h.context, { composedPreset: () => "standard" }, { presets: {} });
    runtime.start();

    // The unscoped inventory is still what observedSchemasFor answers by default.
    assert.deepEqual(
      runtime.observedSchemasFor("chat").map((item) => item.name),
      HOST_INVENTORY,
    );

    const snapshot = await buildSnapshot(
      h.presets,
      h.hostTools,
      { presets: {} },
      1,
      "tool-manager.json",
      (id, options) => runtime.observedSchemasFor(id, options),
    );
    const standard = snapshot.presets.find((item) => item.id === "standard");
    const chat = snapshot.presets.find((item) => item.id === "chat");

    // standard inherits the deployment root, so the inventory still describes it
    assert.deepEqual(standard.tools.map((item) => item.name), HOST_INVENTORY);
    // chat's own allow list (web_search, web_fetch) filters every other name
    assert.deepEqual(chat.tools.map((item) => item.name), CHAT_TOOLS);
    assert.deepEqual(chat.groups, []);
    assert.deepEqual(chat.orphans, { disabled: [], emptyGroups: [] });

    await runtime.dispose();
  });

  it("keeps observed Agent-scoped schemas when the host inventory is opted out", async () => {
    const h = host();
    const runtime = new ToolPolicyRuntime(h.context, { composedPreset: () => "chat" }, { presets: {} });
    runtime.start();
    runtime.observeSchemas("chat", [schema("web_search"), schema("cua_run_code")]);

    assert.deepEqual(
      runtime.observedSchemasFor("chat", { hostInventory: false }).map((item) => item.name),
      ["web_search", "cua_run_code"],
    );
    // Default still includes the unscoped inventory for callers that want it.
    assert.deepEqual(
      runtime.observedSchemasFor("chat").map((item) => item.name),
      ["web_search", "cua_run_code", "read", "web_fetch", "mcp__demo__run", "browser_click"],
    );
    await runtime.dispose();
  });

  it("save validation reads the same filtered catalog for chat", async () => {
    const h = host();
    const seen = [];
    const catalog = {
      async ensure() {},
      schemasFor(presetId, options) {
        seen.push([presetId, options]);
        return options?.hostInventory === false ? CHAT_TOOLS.map(schema) : HOST_INVENTORY.map(schema);
      },
    };
    const names = await visiblePresetToolNames(h.presets, h.hostTools, catalog, "chat");

    assert.deepEqual(seen, [["chat", { hostInventory: false }]]);
    assert.deepEqual(names, CHAT_TOOLS);
  });
});
