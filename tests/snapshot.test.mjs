import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { renderCatalogLine } from "../dist/catalog.js";
import { buildSnapshot, mergeSchemas } from "../dist/snapshot.js";
import { estimateToolTokens, estimateToolsTokens } from "../dist/stats.js";

function schema(name, description = name) {
  return { name, description, parameters: {} };
}

describe("snapshot schema merging", () => {
  it("includes agent-scoped tools missing from the standing preset view", () => {
    const merged = mergeSchemas(
      [schema("read"), schema("subagent_fork")],
      [schema("subagent", "agent-scoped delegation"), schema("read", "newer scoped schema")],
    );

    assert.deepEqual(merged.map((item) => item.name), ["read", "subagent_fork", "subagent"]);
    assert.equal(merged.find((item) => item.name === "read").description, "newer scoped schema");
  });

  it("reads standing schemas through acquireScope and always releases the lease", async () => {
    const released = [];
    const presets = {
      async compositionInventory() {
        return [{ id: "standard", isDefault: true }];
      },
      async acquireScope(id) {
        assert.equal(id, "standard");
        return {
          key: "standing-standard",
          async [Symbol.asyncDispose]() {
            released.push(id);
          },
        };
      },
    };
    const tools = {
      schemas(key) {
        assert.equal(key, "standing-standard");
        return [schema("read"), schema("tool_list"), schema("run_code")];
      },
    };

    const snapshot = await buildSnapshot(presets, tools, { presets: {} }, 1, "/tmp/tool-manager.json");

    assert.deepEqual(snapshot.presets.map((item) => item.id), ["standard"]);
    assert.deepEqual(snapshot.presets[0].tools.map((item) => item.name), ["read"]);
    // DSH stopped reporting preset trust; the snapshot must not invent one.
    assert.equal(snapshot.presets[0].trust, undefined);
    assert.deepEqual(released, ["standard"]);
  });

  it("still releases the standing lease when schema projection throws", async () => {
    const released = [];
    const presets = {
      async compositionInventory() {
        return [{ id: "standard", isDefault: true }];
      },
      async acquireScope() {
        return {
          key: "standing-standard",
          async [Symbol.asyncDispose]() {
            released.push("standard");
          },
        };
      },
    };
    const tools = {
      schemas() {
        throw new Error("schemas unavailable");
      },
    };

    const snapshot = await buildSnapshot(presets, tools, { presets: {} }, 1, "/tmp/tool-manager.json");

    assert.equal(snapshot.presets[0].broken, "schemas unavailable");
    assert.equal(snapshot.presets[0].tokenStats, undefined);
    assert.deepEqual(released, ["standard"]);
  });

  it("attaches per-tool, per-group, and preset token estimates", async () => {
    const presets = {
      async compositionInventory() {
        return [{ id: "standard", isDefault: true }];
      },
      async acquireScope() {
        return { key: "standing-standard", async [Symbol.asyncDispose]() {} };
      },
    };
    const catalog = [
      schema("read", "Read a file"),
      schema("web_search", "Search the web"),
      schema("web_fetch", "Fetch a page"),
      schema("old", "Old tool"),
    ];
    const tools = { schemas: () => catalog };
    const settings = {
      presets: {
        standard: {
          disabled: ["old"],
          groups: [
            { name: "Web", description: "Web tools", patterns: ["web_*"] },
            { name: "Empty", patterns: ["missing_*"] },
          ],
        },
      },
    };

    const snapshot = await buildSnapshot(presets, tools, settings, 1, "/tmp/tool-manager.json");
    const preset = snapshot.presets[0];
    const group = preset.groups[0];

    assert.deepEqual(preset.tools.map((tool) => tool.tokens), catalog.map(estimateToolTokens));
    const schemaTokens = estimateToolTokens(catalog[1]) + estimateToolTokens(catalog[2]);
    const catalogTokens = Math.ceil(renderCatalogLine({
      name: "Web",
      description: "Web tools",
      tools: ["web_search", "web_fetch"],
    }).length / 4);
    assert.deepEqual(group.tokens, {
      schema: schemaTokens,
      catalog: catalogTokens,
      net: schemaTokens - catalogTokens,
    });
    assert.deepEqual(preset.groups[1].tokens, { schema: 0, catalog: 0, net: 0 });
    assert.deepEqual(preset.tokenStats, {
      totalTokens: estimateToolsTokens(catalog),
      alwaysOnTools: 1,
      alwaysOnTokens: estimateToolsTokens([catalog[0]]),
      onDemandTools: 2,
      onDemandTokens: estimateToolTokens(catalog[1]) + estimateToolTokens(catalog[2]),
      onDemandGroups: 1,
      onDemandSavings: schemaTokens - catalogTokens,
      disabledTools: 1,
      disabledTokens: estimateToolsTokens([catalog[3]]),
      pluginOnDemandTools: 0,
      pluginOnDemandTokens: 0,
    });
  });

  it("reflects always and off group loading in group views and token stats", async () => {
    const presets = {
      async compositionInventory() {
        return [{ id: "standard", isDefault: true }];
      },
      async acquireScope() {
        return { key: "standing-standard", async [Symbol.asyncDispose]() {} };
      },
    };
    const catalog = [schema("read", "Read a file"), schema("old", "Old tool")];
    const tools = { schemas: () => catalog };
    const settings = {
      presets: {
        standard: {
          disabled: [],
          groups: [
            { name: "Always", patterns: ["read"], loading: "always" },
            { name: "Off", patterns: ["old"], loading: "off", disabled: [] },
          ],
        },
      },
    };

    const snapshot = await buildSnapshot(presets, tools, settings, 1, "/tmp/tool-manager.json");
    const preset = snapshot.presets[0];
    assert.equal(preset.groups[0].loading, "always");
    assert.deepEqual(preset.groups[0].tokens, {
      schema: estimateToolTokens(catalog[0]),
      catalog: 0,
      net: estimateToolTokens(catalog[0]),
    });
    assert.equal(preset.groups[1].loading, "off");
    assert.deepEqual(preset.groups[1].tokens, { schema: 0, catalog: 0, net: 0 });
    assert.deepEqual(preset.tokenStats, {
      totalTokens: estimateToolsTokens(catalog),
      alwaysOnTools: 1,
      alwaysOnTokens: estimateToolsTokens([catalog[0]]),
      onDemandTools: 0,
      onDemandTokens: 0,
      onDemandGroups: 0,
      onDemandSavings: 0,
      disabledTools: 1,
      disabledTokens: estimateToolsTokens([catalog[1]]),
      pluginOnDemandTools: 0,
      pluginOnDemandTokens: 0,
    });
  });

  it("prices a PTC preset from the rendered SDK text and reconciles the total", async () => {
    const presets = {
      async compositionInventory() {
        return [{ id: "standard", isDefault: true }];
      },
      async acquireScope() {
        return { key: "ptc-standard", async [Symbol.asyncDispose]() {} };
      },
    };
    const definitions = [
      { name: "read", description: "Read a file", parameters: { type: "object" }, output: { schema: { type: "string" } } },
      { name: "web_search", description: "Search the web", parameters: { type: "object" }, output: { schema: { type: "string" } } },
      { name: "tool_list", description: "List on-demand tools", parameters: { type: "object" }, output: { schema: { type: "object" } } },
    ];
    const render = (list) => "const tools = {\n" + list.map((tool) => "  " + tool.name + ": { output: " + JSON.stringify(tool.output.schema) + " },").join("\n") + "\n};";
    const executor = {
      renderSdk: render,
      describe: () => ({ schemas: [{ name: "run_code", description: "Run TypeScript", parameters: { type: "object", properties: { code: { type: "string" } } } }] }),
      sections: [{ name: "tools:ptc-only", text: "PTC instruction text" }, { name: "tools:sdk", text: render }],
    };
    const tools = { schemas: () => definitions, definitions: () => definitions, selectExecutor: () => executor };

    const snapshot = await buildSnapshot(presets, tools, { presets: {} }, 1, "/tmp/tool-manager.json");
    const preset = snapshot.presets[0];

    assert.equal(preset.transport, "ptc");
    assert.deepEqual(preset.tools.map((tool) => tool.name), ["read", "web_search"]);
    const priced = (list) => Math.ceil(render(list).length / 4);
    assert.equal(preset.tools[0].tokens, priced(definitions) - priced(definitions.slice(1)));
    assert.equal(preset.tools[1].tokens, priced(definitions) - priced([definitions[0], definitions[2]]));
    const listed = preset.tools.reduce((sum, tool) => sum + tool.tokens, 0);
    assert.equal(preset.tokenStats.totalTokens, listed + preset.constantTokens);
    // The floor covers run_code, the SDK scaffolding, and the hidden directory tool.
    assert.ok(preset.constantTokens > priced(definitions) - listed);
  });
});
