import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildSnapshot } from "../dist/snapshot.js";
import { assertNoEmptyGroups, visiblePresetToolNames } from "../dist/index.js";
import {
  inspectOfficialOnDemand,
  mcpOnDemandGuidanceLoaderName,
  mcpOnDemandSectionLoaderName,
  officialOnDemandOfferedNames,
  parseOnDemandCatalogNames,
  publicMcpToolName,
} from "../dist/on-demand.js";
import { deactivateToolRegistryCompat } from "../dist/registry-compat.js";
import { ToolPolicyRuntime } from "../dist/runtime.js";
import { PromptToolAffinity, resetPromptAffinity } from "../dist/prompt-affinity.js";

const LOADER_NAME = "mcp__tencent-docs__load_tools";
const GET_USER = "mcp__tencent-docs__get_user_info";
const FOLDER_LIST = "mcp__tencent-docs__manage_folder_list_54d96a28fc9f";
const GUIDANCE_SECTION = "mcp:tencent-docs:tools";
const CONNECTOR_GUIDANCE = "Tools named `mcp__tencent-docs__*` come from the Tencent Docs plugin. In user-facing replies, call it the Tencent Docs plugin (腾讯文档插件 in Chinese), not MCP. If no `mcp__tencent-docs__*` tool appears in your tool list, Tencent Docs is not connected yet; ask the user to connect it on the Tencent Docs plugin page in Plugins.";
const RICH_TENCENT_CATALOG = [
  ["manage.folder_list", "列出目录下的文件与文件夹"],
  ["get_user_info", "查询当前登录用户的个人信息"],
  ["create_slide", "创建PPT"],
  ["create_smartcanvas_by_mdx", "创建智能文档"],
  ["get_content", "获取文档正文"],
  ["manage.create_file", "新建在线文档"],
  ["manage.search_file", "搜索腾讯文档"],
];

function schema(name, description = name) {
  return { name, description, parameters: {} };
}

/** Loader definition shaped exactly like McpToolLoader's registered tool. */
function loaderDefinition(rawCatalogEntries = [
  ["manage.folder_list", "列出目录下的文件与文件夹"],
  ["get_user_info", "查询当前登录用户的个人信息"],
  ["create_slide", "创建PPT"],
]) {
  return {
    ...schema(LOADER_NAME, "Add tools from MCP server tencent-docs to your tool list."),
    guidance: {
      section: GUIDANCE_SECTION,
      order: "MCP_SERVERS",
      text: () => [
        "### On-demand tools from MCP server tencent-docs",
        "These tools are not in your tool list. Before calling one, load it with mcp__tencent-docs__load_tools.",
        rawCatalogEntries
          .map(([name, summary]) => (summary === "" ? `- ${name}` : `- ${name}: ${summary}`))
          .join("\n"),
      ].join("\n\n"),
    },
  };
}

function simpleSession() {
  return { seq: 0, inheritedEventCount: 0, surface: { nodes: [] }, eventAt() { return undefined; } };
}

describe("official on-demand catalog helpers", () => {
  it("computes the exact publicMcpToolName values from official live traces", () => {
    assert.equal(publicMcpToolName("tencent-docs", "manage.folder_list"), FOLDER_LIST);
    assert.equal(publicMcpToolName("tencent-docs", "get_user_info"), GET_USER);
    assert.equal(publicMcpToolName("tencent-docs", "load_tools"), LOADER_NAME);
    const longRaw = "doc." + "a".repeat(100);
    const longPublic = publicMcpToolName("tencent-docs", longRaw);
    assert.equal(longPublic.length, 64);
    assert.match(longPublic, /^mcp__tencent-docs__doc_aaaa+_[0-9a-f]{12}$/);
    const nonAscii = publicMcpToolName("docs", "中文 工具");
    assert.ok(nonAscii.length <= 64);
    assert.match(nonAscii, /^mcp__docs_+_[0-9a-f]{12}$/);
  });

  it("extracts raw tool names from catalog bullets without picking up headers or summaries", () => {
    const text = loaderDefinition([
      ["doc.create_with_markdown", "创建文档，支持 Markdown"],
      ["foo:bar", "名字里带点冒号的工具"],
      ["no_summary", ""],
    ]).guidance.text();
    assert.deepEqual(parseOnDemandCatalogNames(text), [
      "doc.create_with_markdown",
      "foo:bar",
      "no_summary",
    ]);
  });

  it("ties on-demand MCP catalog, instructions, and connector naming sections to load_tools", () => {
    const hasLoader = (name) => name === LOADER_NAME;
    assert.equal(mcpOnDemandSectionLoaderName(GUIDANCE_SECTION, "catalog", hasLoader), LOADER_NAME);
    assert.equal(mcpOnDemandSectionLoaderName("mcp:tencent-docs", "instructions", hasLoader), LOADER_NAME);
    assert.equal(mcpOnDemandSectionLoaderName("tencent-docs", CONNECTOR_GUIDANCE, hasLoader), LOADER_NAME);
    assert.equal(mcpOnDemandSectionLoaderName("tencent-docs", "", hasLoader), LOADER_NAME);
    // Never touches arbitrary user prose that shares the section name:
    assert.equal(mcpOnDemandSectionLoaderName("tencent-docs", "关于腾讯文档的个人散文笔记", hasLoader), undefined);
    // Never affects an eager server that has no on-demand load_tools loader:
    const noLoader = () => false;
    assert.equal(mcpOnDemandSectionLoaderName("mcp:playwright", "instructions", noLoader), undefined);
    assert.equal(mcpOnDemandSectionLoaderName("tencent-docs", CONNECTOR_GUIDANCE, noLoader), undefined);
    assert.equal(mcpOnDemandSectionLoaderName("tool:read", "read instructions", hasLoader), undefined);
  });

  it("maps loader guidance sections back to loader names and parses offered public names", () => {
    assert.equal(mcpOnDemandGuidanceLoaderName(GUIDANCE_SECTION), LOADER_NAME);
    assert.equal(mcpOnDemandGuidanceLoaderName("mcp:tencent-docs"), undefined);
    assert.equal(mcpOnDemandGuidanceLoaderName("tool:read"), undefined);

    const catalog = inspectOfficialOnDemand([[loaderDefinition()]]);
    assert.deepEqual([...catalog.loaderNames], [LOADER_NAME]);
    assert.equal(catalog.offeredToolNames.has(LOADER_NAME), false);
    assert.equal(catalog.isOfferedTool(GET_USER), true);
    assert.equal(catalog.isOfferedTool(FOLDER_LIST), true);
    assert.equal(catalog.isOfferedTool("mcp__tencent-docs__create_slide"), true);
    assert.equal(catalog.guidanceSections.get(GUIDANCE_SECTION), LOADER_NAME);
    assert.deepEqual(
      [...catalog.offeredByLoader.get(LOADER_NAME)].sort(),
      ["mcp__tencent-docs__create_slide", FOLDER_LIST, GET_USER].sort(),
    );
  });

  it("never mistakes an eager tool named load_tools for an on-demand loader", () => {
    const eagerLookalike = schema("mcp__other__load_tools", "A real eager MCP tool");
    const foreignGuidance = {
      ...schema("mcp__other__load_tools"),
      guidance: { section: "tool:mcp__other__load_tools", text: "- something_else" },
    };
    const catalog = inspectOfficialOnDemand([[eagerLookalike, foreignGuidance]]);
    assert.equal(catalog.offeredToolNames.size, 0);
    assert.equal(catalog.loaderNames.size, 0);
  });

  it("survives a throwing guidance.text getter without losing other loaders", () => {
    const broken = {
      ...schema("mcp__broken__load_tools"),
      guidance: {
        section: "mcp:broken:tools",
        text() { throw new Error("server offline"); },
      },
    };
    const catalog = inspectOfficialOnDemand([[broken, loaderDefinition()]]);
    assert.equal(catalog.loaderNames.has("mcp__broken__load_tools"), true);
    assert.equal(catalog.isOfferedTool(GET_USER), true);
  });
});

describe("management snapshot with official on-demand servers", () => {
  function mockPresets() {
    return {
      async compositionInventory() { return [{ id: "standard", isDefault: true }]; },
      async acquireScope() { return { key: "standing-standard", async [Symbol.asyncDispose]() {} }; },
      composedPreset() { return "standard"; },
    };
  }

  function settingsWithLoaderGroup(extraGroup) {
    return {
      presets: {
        standard: {
          disabled: [],
          groups: [
            { name: "腾讯文档工具", patterns: [LOADER_NAME] },
            ...(extraGroup ? [extraGroup] : []),
          ],
        },
      },
    };
  }

  it("lists load_tools before load_tools is called and does not list offered tools after loading", async () => {
    // Before load_tools: standing + observed only contain load_tools and ordinary tools.
    const beforeTools = {
      schemas: () => [schema("read"), loaderDefinition()],
      getAll: () => [schema("read"), loaderDefinition()],
    };
    const settings = settingsWithLoaderGroup();
    const before = await buildSnapshot(mockPresets(), beforeTools, settings, 1, "/tmp/tm.json");
    assert.deepEqual(before.presets[0].tools.map((t) => t.name).sort(), ["mcp__tencent-docs__load_tools", "read"]);
    assert.deepEqual(before.presets[0].groups[0].tools, [LOADER_NAME]);
    assert.deepEqual(before.presets[0].orphans.emptyGroups, []);

    // After load_tools: a live Agent scope also registered loaded on-demand tools.
    const loaded = [schema(GET_USER), schema(FOLDER_LIST)];
    const afterTools = {
      schemas: () => [schema("read"), loaderDefinition(), ...loaded],
      getAll: () => [schema("read"), loaderDefinition(), ...loaded],
    };
    const after = await buildSnapshot(
      mockPresets(),
      afterTools,
      settings,
      2,
      "/tmp/tm.json",
      () => loaded,
    );
    assert.deepEqual(after.presets[0].tools.map((t) => t.name).sort(), ["mcp__tencent-docs__load_tools", "read"]);
    assert.deepEqual(after.presets[0].groups[0].tools, [LOADER_NAME]);
    assert.deepEqual(after.presets[0].orphans.emptyGroups, []);
  });

  it("passes save-time empty-group validation for a group containing load_tools", async () => {
    const standing = [schema("read"), loaderDefinition()];
    const loaded = [schema(GET_USER)];
    const tools = {
      schemas: () => [...standing, ...loaded],
      getAll: () => [...standing, ...loaded],
    };
    const catalog = {
      async ensure() {},
      schemasFor: () => [...loaded],
    };
    const settings = settingsWithLoaderGroup();
    const names = await visiblePresetToolNames(mockPresets(), tools, catalog, "standard");
    assert.deepEqual(names.sort(), [LOADER_NAME, "read"]);
    await assertNoEmptyGroups(mockPresets(), tools, settings, undefined, () => names);
  });

  it("leaves eager servers' tools fully listed and groupable", async () => {
    const eagerTool = schema("mcp__other__load_tools", "Eager tool named load_tools");
    const tools = { schemas: () => [eagerTool], getAll: () => [eagerTool] };
    assert.equal(officialOnDemandOfferedNames(tools).size, 0);
    const snapshot = await buildSnapshot(
      mockPresets(),
      tools,
      { presets: { standard: { disabled: [], groups: [{ name: "Other", patterns: ["mcp__other__*"] }] } } },
      1,
      "/tmp/tm.json",
    );
    assert.deepEqual(snapshot.presets[0].tools.map((t) => t.name), ["mcp__other__load_tools"]);
    assert.deepEqual(snapshot.presets[0].groups[0].tools, ["mcp__other__load_tools"]);
  });
});

describe("ToolPolicyRuntime with official on-demand loaders (0.2-style schemas path)", () => {
  it("groups load_tools, isolates management list, and ties loaded tools to loader visibility", async () => {
    const liveSchemas = [schema("read"), loaderDefinition(), schema("tool_list")];
    let guard;
    let assemble;
    let discovery;
    const scopedTools = {
      schemas: () => liveSchemas,
      register() { throw new Error("not used"); },
      restrict() { throw new Error("agent scoped"); },
      guard(cb) { guard = cb; return () => {}; },
    };
    const agent = {
      id: "agent-1",
      ctx: {
        get(name) { return name === "tools" ? scopedTools : undefined; },
        on(name, handler) { if (name === "system-prompt/assemble") assemble = handler; return () => {}; },
      },
      session: simpleSession(),
    };
    const listeners = new Map();
    const hostTools = {
      schemas: () => [schema("read"), loaderDefinition(), schema("tool_list")],
      register(def) { discovery = def; return () => {}; },
    };
    const context = {
      get(name) {
        if (name === "tools") return hostTools;
        if (name === "agents") return { list: () => [agent] };
        return undefined;
      },
      on(name, cb) {
        const list = listeners.get(name) ?? [];
        list.push(cb);
        listeners.set(name, list);
        return () => {};
      },
    };
    const presets = { composedPreset: () => "standard" };
    resetPromptAffinity();
    const runtime = new ToolPolicyRuntime(
      context,
      presets,
      {
        presets: {
          standard: {
            disabled: [],
            groups: [{ name: "腾讯文档工具", patterns: [LOADER_NAME] }],
          },
        },
      },
      undefined,
      undefined,
      new PromptToolAffinity(),
    );
    runtime.start();
    try {
      // 1. Group closed: load_tools hidden from prompt/guarded, guidance section hidden too.
      assert.match(guard({ name: LOADER_NAME }), /belongs to on-demand group/);
      const closedAssembly = await assemble({}, {}, async () => ({
        tools: [loaderDefinition(), schema("read")],
        sections: [
          { name: GUIDANCE_SECTION, text: "catalog text" },
          { name: "mcp:tencent-docs", text: "server instructions" },
          { name: "tencent-docs", text: CONNECTOR_GUIDANCE },
          { name: "identity", text: "you are ai" },
        ],
        contexts: [],
        variables: {},
      }));
      assert.deepEqual(
        closedAssembly.sections.map((s) => s.name),
        ["identity"],
      );

      // Custom prose that merely shares the `tencent-docs` section name is kept.
      const customProseAssembly = await assemble({}, {}, async () => ({
        tools: [schema("read")],
        sections: [{ name: "tencent-docs", text: "自定义的腾讯文档笔记（非官方说明）" }],
        contexts: [],
        variables: {},
      }));
      assert.deepEqual(customProseAssembly.sections, [
        { name: "tencent-docs", text: "自定义的腾讯文档笔记（非官方说明）" },
      ]);

      // 2. Open group via tool_list: load_tools unlocked, official sections restored.
      const opened = await discovery.execute({ group: "腾讯文档工具" }, { agent });
      assert.deepEqual(opened.tools, [LOADER_NAME]);
      assert.equal(guard({ name: LOADER_NAME }), undefined);
      const openAssembly = await assemble({}, {}, async () => ({
        tools: [loaderDefinition()],
        sections: [
          { name: GUIDANCE_SECTION, text: "catalog text" },
          { name: "mcp:tencent-docs", text: "server instructions" },
          { name: "tencent-docs", text: CONNECTOR_GUIDANCE },
          { name: "identity", text: "you are ai" },
        ],
        contexts: [],
        variables: {},
      }));
      assert.deepEqual(
        openAssembly.sections.map((s) => s.name),
        [GUIDANCE_SECTION, "mcp:tencent-docs", "tencent-docs", "identity"],
      );

      // 3. Simulate AI calling official load_tools: loaded tools appear in agent scope.
      liveSchemas.push(schema(GET_USER), schema(FOLDER_LIST));
      await new Promise((resolve) => setImmediate(resolve));
      for (const cb of listeners.get("agent/pre-step") ?? []) {
        await cb({ agent }, () => ({ kind: "enter", messages: [] }));
      }

      // Loaded tools are NOT gated by this plugin and do NOT appear in its observations.
      assert.equal(guard({ name: GET_USER }), undefined);
      assert.equal(guard({ name: FOLDER_LIST }), undefined);
      const observed = runtime.observedSchemasFor("standard").map((s) => s.name);
      assert.ok(!observed.includes(GET_USER));
      assert.ok(!observed.includes(FOLDER_LIST));
      assert.ok(observed.includes(LOADER_NAME));

      // Opening a wildcard group over tencent tools never claims or hides loaded tools.
      runtime.update({
        presets: {
          standard: {
            disabled: [],
            groups: [
              { name: "腾讯文档工具", patterns: [LOADER_NAME] },
              { name: "通配组", patterns: ["mcp__tencent-docs__*"], loading: "off" },
            ],
          },
        },
      });
      assert.equal(guard({ name: GET_USER }), undefined);
      assert.equal(guard({ name: FOLDER_LIST }), undefined);
    } finally {
      await runtime.dispose();
    }
  });

  it("hides loaded offered tools when load_tools is disabled and restores them without managing them", async () => {
    const liveSchemas = [schema("read"), loaderDefinition(), schema("tool_list")];
    let guard;
    let assemble;
    const scopedTools = {
      schemas: () => liveSchemas,
      register() { throw new Error("not used"); },
      restrict() { throw new Error("agent scoped"); },
      guard(cb) { guard = cb; return () => {}; },
    };
    const agent = {
      id: "agent-offered-disable",
      ctx: {
        get(name) { return name === "tools" ? scopedTools : undefined; },
        on(name, handler) { if (name === "system-prompt/assemble") assemble = handler; return () => {}; },
      },
      session: simpleSession(),
    };
    const hostTools = {
      schemas: () => liveSchemas,
      getAll: () => liveSchemas,
      register() { return () => {}; },
    };
    const context = {
      get(name) {
        if (name === "tools") return hostTools;
        if (name === "agents") return { list: () => [agent] };
        return undefined;
      },
      on() { return () => {}; },
    };
    const presets = { composedPreset: () => "standard" };
    resetPromptAffinity();
    const runtime = new ToolPolicyRuntime(
      context,
      presets,
      { presets: { standard: { disabled: [LOADER_NAME], groups: [] } } },
      undefined,
      undefined,
      new PromptToolAffinity(),
    );
    runtime.start();
    try {
      // Simulated previously loaded tools present in this Agent's scope.
      liveSchemas.push(schema(GET_USER), schema(FOLDER_LIST));
      await new Promise((resolve) => setImmediate(resolve));

      assert.match(guard({ name: LOADER_NAME }), /disabled/);
      assert.match(guard({ name: GET_USER }), /managed by.*mcp__tencent-docs__load_tools/);
      assert.match(guard({ name: FOLDER_LIST }), /managed by.*mcp__tencent-docs__load_tools/);
      assert.equal(guard({ name: "read" }), undefined);

      const closed = await assemble({}, {}, async () => ({
        tools: liveSchemas.map((s) => schema(s.name)),
        sections: [{ name: "identity", text: "you are ai" }],
        contexts: [],
        variables: {},
      }));
      assert.deepEqual(closed.tools.map((s) => s.name), ["read"]);

      // Still absent from management observations / baseline.
      const observed = runtime.observedSchemasFor("standard").map((s) => s.name);
      assert.ok(!observed.includes(GET_USER));
      assert.ok(!observed.includes(FOLDER_LIST));
      assert.ok(observed.includes(LOADER_NAME));

      // Re-enabling load_tools brings the still-loaded tools back without managing them.
      runtime.update({ presets: { standard: { disabled: [], groups: [] } } });
      assert.equal(guard({ name: GET_USER }), undefined);
      const open = await assemble({}, {}, async () => ({
        tools: liveSchemas.map((s) => schema(s.name)),
        sections: [{ name: "identity", text: "you are ai" }],
        contexts: [],
        variables: {},
      }));
      assert.deepEqual(
        open.tools.map((s) => s.name).sort(),
        ["read", FOLDER_LIST, GET_USER, LOADER_NAME].sort(),
      );
      assert.ok(!runtime.observedSchemasFor("standard").some((s) => s.name === GET_USER));
    } finally {
      await runtime.dispose();
    }
  });

  it("hides loaded offered tools on keepAfterCompaction=0 compaction and restores on tool_list", async () => {
    const richLoader = loaderDefinition(RICH_TENCENT_CATALOG);
    const liveNames = ["read", LOADER_NAME, "tool_list"];
    let guard;
    let discovery;
    const listeners = new Map();
    const log = [
      { type: "tool/call", data: { callId: "call-open-1", name: "tool_list", arguments: JSON.stringify({ group: "腾讯文档工具" }) } },
      {
        type: "tool/result",
        data: {
          message: {
            role: "tool",
            source: { kind: "tool", callId: "call-open-1" },
            toolCallId: "call-open-1",
            content: [{ type: "text", text: "{}" }],
            isError: false,
          },
        },
      },
    ];
    const surface = { nodes: [0, 1] };
    const scopedTools = {
      schemas: () => liveNames.map((name) => (name === LOADER_NAME ? richLoader : schema(name))),
      register: () => () => {},
      restrict() { return () => {}; },
      guard(cb) { guard = cb; return () => {}; },
    };
    const agent = {
      id: "agent-compact-zero",
      ctx: {
        get(name) { return name === "tools" ? scopedTools : undefined; },
        on() { return () => {}; },
      },
      session: {
        get seq() { return log.length; },
        eventAt(seq) { return log[seq] === undefined ? undefined : { seq, ...log[seq] }; },
        surface,
      },
    };
    const hostTools = {
      schemas: () => liveNames.map((name) => (name === LOADER_NAME ? richLoader : schema(name))),
      getAll: () => liveNames.map((name) => (name === LOADER_NAME ? richLoader : schema(name))),
      register(def) { discovery = def; return () => {}; },
      async resolve() {
        return { dispose() {}, view: () => new Map(liveNames.map((name) => [name, { name }])) };
      },
    };
    const context = {
      get(name) {
        if (name === "tools") return hostTools;
        if (name === "agents") return { list: () => [agent] };
        return undefined;
      },
      on(event, cb) {
        listeners.set(event, [...(listeners.get(event) ?? []), cb]);
        return () => {};
      },
    };
    const presets = { composedPreset: () => "standard" };
    resetPromptAffinity();
    const runtime = new ToolPolicyRuntime(
      context,
      presets,
      {
        presets: {
          standard: {
            disabled: [],
            groups: [{ name: "腾讯文档工具", patterns: [LOADER_NAME] }],
            keepAfterCompaction: 0,
          },
        },
      },
      undefined,
      undefined,
      new PromptToolAffinity(),
    );
    runtime.start();
    try {
      // Group was restored as open from transcript; simulate AI having called load_tools itself.
      assert.equal(guard({ name: LOADER_NAME }), undefined);
      liveNames.push(GET_USER, FOLDER_LIST);
      const before = await hostTools.resolve({ agent });
      assert.ok(before.view().has(GET_USER));
      assert.ok(before.view().has(FOLDER_LIST));
      assert.equal(guard({ name: GET_USER }), undefined);

      // Compaction lands; before any pre-step the next tools.resolve() already narrows.
      log.push({ type: "compaction/end", data: { turn: 1 } });
      const compacted = await hostTools.resolve({ agent });
      const visibleAfterCompact = [...compacted.view().keys()];
      assert.ok(!visibleAfterCompact.includes(LOADER_NAME), "load_tools closed after compaction");
      assert.ok(!visibleAfterCompact.includes(GET_USER), "loaded GET_USER hidden with loader");
      assert.ok(!visibleAfterCompact.includes(FOLDER_LIST), "loaded FOLDER_LIST hidden with loader");
      assert.ok(visibleAfterCompact.includes("read"));
      assert.match(guard({ name: GET_USER }), /腾讯文档工具/);
      assert.match(guard({ name: GET_USER }), /tool_list/);
      assert.ok(!runtime.observedSchemasFor("standard").some((s) => s.name === GET_USER));

      // Reopening the group via tool_list restores load_tools and the still-loaded tools.
      const opened = await discovery.execute({ group: "腾讯文档工具" }, { agent });
      assert.deepEqual(opened.tools, [LOADER_NAME]);
      const reopened = await hostTools.resolve({ agent });
      const visibleAfterOpen = [...reopened.view().keys()];
      assert.ok(visibleAfterOpen.includes(LOADER_NAME));
      assert.ok(visibleAfterOpen.includes(GET_USER));
      assert.ok(visibleAfterOpen.includes(FOLDER_LIST));
      assert.equal(guard({ name: GET_USER }), undefined);
    } finally {
      await runtime.dispose();
    }
  });

  describe("keepAfterCompaction=1 with official load_tools", () => {
    function toolResult(callId, name, contentText = "{}") {
      return [
        { type: "tool/call", data: { callId, name, arguments: "{}" } },
        {
          type: "tool/result",
          data: {
            message: {
              role: "tool",
              source: { kind: "tool", callId },
              toolCallId: callId,
              content: [{ type: "text", text: contentText }],
              isError: false,
            },
          },
        },
      ];
    }

    function openTool(callId, groupName) {
      return [
        { type: "tool/call", data: { callId, name: "tool_list", arguments: JSON.stringify({ group: groupName }) } },
        {
          type: "tool/result",
          data: {
            message: {
              role: "tool",
              source: { kind: "tool", callId },
              toolCallId: callId,
              content: [{ type: "text", text: "{}" }],
              isError: false,
            },
          },
        },
      ];
    }

    async function runScenario(eventsBeforeLoad) {
      const richLoader = loaderDefinition(RICH_TENCENT_CATALOG);
      const liveNames = ["read", LOADER_NAME, "tool_list", "list_mcp_resources", "read_mcp_resource"];
      let guard;
      let assemble;
      const log = [...eventsBeforeLoad];
      const surface = { nodes: log.map((_, i) => i) };
      const makeSchema = (name) => (name === LOADER_NAME ? richLoader : schema(name));
      const scopedTools = {
        schemas: () => liveNames.map(makeSchema),
        register: () => () => {},
        restrict() { return () => {}; },
        guard(cb) { guard = cb; return () => {}; },
      };
      const agent = {
        id: "agent-compact-one",
        ctx: {
          get(name) { return name === "tools" ? scopedTools : undefined; },
          on(name, handler) { if (name === "system-prompt/assemble") assemble = handler; return () => {}; },
        },
        session: {
          get seq() { return log.length; },
          eventAt(seq) { return log[seq] === undefined ? undefined : { seq, ...log[seq] }; },
          surface,
        },
      };
      const hostTools = {
        schemas: () => liveNames.map((n) => schema(n)),
        getAll: () => liveNames.map(makeSchema),
        register() { return () => {}; },
        async resolve() {
          return { dispose() {}, view: () => new Map(liveNames.map((name) => [name, { name }])) };
        },
      };
      const context = {
        get(name) {
          if (name === "tools") return hostTools;
          if (name === "agents") return { list: () => [agent] };
          return undefined;
        },
        on() { return () => {}; },
      };
      resetPromptAffinity();
      const runtime = new ToolPolicyRuntime(
        context,
        { composedPreset: () => "standard" },
        {
          presets: {
            standard: {
              disabled: [],
              groups: [
                { name: "腾讯文档工具", patterns: [LOADER_NAME] },
                { name: "服务资源读取", patterns: ["list_mcp_resources", "read_mcp_resource"] },
              ],
              keepAfterCompaction: 1,
            },
          },
        },
        undefined,
        undefined,
        new PromptToolAffinity(),
      );
      runtime.start();
      try {
        liveNames.push(GET_USER, FOLDER_LIST);
        log.push({ type: "compaction/end", data: { turn: 1 } });
        const set = await hostTools.resolve({ agent });
        const visible = [...set.view().keys()].sort();
        const prompt = await assemble({}, {}, async () => ({
          tools: liveNames.map((n) => schema(n)),
          sections: [
            { name: GUIDANCE_SECTION, text: "catalog text" },
            { name: "tencent-docs", text: CONNECTOR_GUIDANCE },
            { name: "identity", text: "you are ai" },
          ],
          contexts: [],
          variables: {},
        }));
        return {
          visible,
          guardUser: guard({ name: GET_USER }),
          guardRes: guard({ name: "list_mcp_resources" }),
          promptSectionNames: prompt.sections.map((s) => s.name),
        };
      } finally {
        await runtime.dispose();
      }
    }

    it("drops load_tools and its loaded tools when another group wins the keep-1 slot", async () => {
      const r = await runScenario([
        ...openTool("open-t", "腾讯文档工具"),
        ...openTool("open-r", "服务资源读取"), // opened later -> more recent
      ]);
      assert.ok(r.visible.includes("list_mcp_resources") && r.visible.includes("read_mcp_resource"));
      assert.ok(!r.visible.includes(LOADER_NAME));
      assert.ok(!r.visible.includes(GET_USER));
      assert.ok(!r.visible.includes(FOLDER_LIST));
      assert.match(r.guardUser, /腾讯文档工具/);
      assert.equal(r.guardRes, undefined);
      assert.deepEqual(r.promptSectionNames, ["identity"]);
    });

    it("keeps load_tools and its loaded tools when the loader group wins recency by member use", async () => {
      const r = await runScenario([
        ...openTool("open-r", "服务资源读取"),
        ...openTool("open-t", "腾讯文档工具"),
        // Successful call of the group's own member refreshes recency in this interval:
        ...toolResult("use-loader", LOADER_NAME, "Loaded: get_user_info."),
      ]);
      assert.ok(!r.visible.includes("list_mcp_resources") && !r.visible.includes("read_mcp_resource"));
      assert.ok(r.visible.includes(LOADER_NAME));
      assert.ok(r.visible.includes(GET_USER));
      assert.ok(r.visible.includes(FOLDER_LIST));
      assert.equal(r.guardUser, undefined);
      assert.ok(r.promptSectionNames.includes(GUIDANCE_SECTION) && r.promptSectionNames.includes("tencent-docs"));
    });

    it("closes load_tools and loaded tools too when keep=1 finds no group touched in the interval", async () => {
      // Both groups were opened before a prior compaction, so neither has activity
      // in the current compaction interval (no open/reopen and no member use).
      const r = await runScenario([
        ...openTool("open-t", "腾讯文档工具"),
        ...openTool("open-r", "服务资源读取"),
        { type: "compaction/end", data: { turn: 0 } },
      ]);
      assert.ok(!r.visible.includes("list_mcp_resources") && !r.visible.includes("read_mcp_resource"));
      assert.ok(!r.visible.includes(LOADER_NAME) && !r.visible.includes(GET_USER) && !r.visible.includes(FOLDER_LIST));
      assert.deepEqual(r.promptSectionNames, ["identity"]);
    });
  });

  it("hides guidance text by blanking text (not dropping the section) on the 0.3 registryCompat path", async () => {
    const REAL_LOADED_HASHED = [
      "mcp__tencent-docs__create_smartcanvas_by_mdx",
      "mcp__tencent-docs__get_content",
      GET_USER,
      "mcp__tencent-docs__manage_create_file_295888151e2a",
      "mcp__tencent-docs__manage_search_file_9be234b99527",
    ];
    const richLoader = loaderDefinition(RICH_TENCENT_CATALOG);
    const definitions = [richLoader, schema("read")];
    const root = {
      getAll() { return definitions; },
    };
    let capturedGuard;
    class CompatTools {
      getAll(scope) { return this.root.getAll(scope); }
      execute(input) { return input; }
      selectBaseRoot() { return this.root; }
      register(def) { if (def && def.name === "tool_list") CompatTools.discovery = def; return () => {}; }
      restrict() { return () => {}; }
      guard(cb) { capturedGuard = cb; return () => {}; }
    }
    const scopedTools = new CompatTools();
    scopedTools.root = root;
    const hostTools = new CompatTools();
    hostTools.root = root;
    let assemble;
    const agent = {
      id: "compat-agent",
      ctx: {
        get(name) { return name === "tools" ? scopedTools : undefined; },
        on(name, handler) { if (name === "system-prompt/assemble") assemble = handler; return () => {}; },
      },
      session: simpleSession(),
    };
    const context = {
      get(name) {
        if (name === "tools") return hostTools;
        if (name === "agents") return { list: () => [agent] };
        return undefined;
      },
      on() { return () => {}; },
    };
    const presets = { composedPreset: () => "standard" };
    resetPromptAffinity();
    const runtime = new ToolPolicyRuntime(
      context,
      presets,
      { presets: { standard: { disabled: [], groups: [{ name: "腾讯文档工具", patterns: [LOADER_NAME] }] } } },
      undefined,
      undefined,
      new PromptToolAffinity(),
    );
    runtime.start();
    try {
      // compatGetAll filters load_tools from declarations; raw getAll still sees it.
      assert.ok(!hostTools.getAll(agent).some((d) => d.name === LOADER_NAME));
      const result = await assemble({}, {}, async () => ({
        sections: [
          { name: GUIDANCE_SECTION, text: "catalog", order: 10, interpolate: false },
          { name: "mcp:tencent-docs", text: "instructions", order: 11, interpolate: false },
          { name: "tencent-docs", text: CONNECTOR_GUIDANCE, order: 12, interpolate: false },
        ],
        contexts: [],
        variables: {},
      }));
      assert.equal(result.sections.length, 3);
      assert.deepEqual(
        result.sections.map((s) => [s.name, s.text]),
        [[GUIDANCE_SECTION, ""], ["mcp:tencent-docs", ""], ["tencent-docs", ""]],
      );

      // Group closed after loading: loaded offered tools (including SHA-256 public names)
      // are filtered out of `getAll` (what ToolStep.capture declares to the model) and guarded.
      for (const name of REAL_LOADED_HASHED) definitions.push(schema(name));
      const closedNames = hostTools.getAll(agent).map((d) => d.name);
      assert.deepEqual(closedNames, ["read"]);
      assert.match(capturedGuard({ name: GET_USER }), /腾讯文档工具/);
      assert.match(capturedGuard({ name: REAL_LOADED_HASHED[3] }), /tool_list/);

      // tool_list opens group: load_tools and already-loaded offered tools all return together.
      await CompatTools.discovery.execute({ group: "腾讯文档工具" }, { agent });
      const openNames = hostTools.getAll(agent).map((d) => d.name);
      assert.ok(openNames.includes(LOADER_NAME));
      for (const name of REAL_LOADED_HASHED) {
        assert.ok(openNames.includes(name), `${name} restored when group opens`);
      }
      assert.equal(capturedGuard({ name: GET_USER }), undefined);

      // Never in management observations despite being visible to the model now.
      const observed = runtime.observedSchemasFor("standard").map((s) => s.name);
      assert.ok(observed.includes(LOADER_NAME));
      for (const name of REAL_LOADED_HASHED) assert.ok(!observed.includes(name));
    } finally {
      await runtime.dispose();
      deactivateToolRegistryCompat(undefined);
    }
  });
});
