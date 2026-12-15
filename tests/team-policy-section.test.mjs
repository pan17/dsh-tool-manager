import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ToolPolicyRuntime } from "../dist/runtime.js";

const TEAM_TOOLS = ["team_task_create", "team_task_list", "team_task_get", "team_task_update"];
const ALL_SCHEMAS = ["read", ...TEAM_TOOLS].map((name) => ({ name, description: name, parameters: {} }));

describe("team mode prompt section follows its on-demand group", () => {
  it("hides team:policy while all four team tools are folded, and restores it when the group opens", async () => {
    let assemble;
    let discovery;
    const scopedTools = {
      schemas: () => ALL_SCHEMAS,
      register: () => { throw new Error("scope register should not be used"); },
      restrict: () => () => {},
      guard: () => () => {},
    };
    const agent = {
      ctx: {
        get: (name) => (name === "tools" ? scopedTools : undefined),
        on(name, handler) { if (name === "system-prompt/assemble") assemble = handler; return () => {}; },
      },
      session: { seq: 0, eventAt: () => undefined, surface: { nodes: [] } },
    };
    const context = {
      get(name) {
        if (name === "tools") return {
          schemas: () => ALL_SCHEMAS,
          register(definition) { discovery = definition; return () => {}; },
        };
        if (name === "agents") return { list: () => [agent] };
        return undefined;
      },
      on: () => () => {},
    };
    const affinity = {
      install() {},
      lookup(name) {
        return name === "team:policy"
          ? { owned: true, tools: TEAM_TOOLS }
          : { owned: false, tools: [] };
      },
    };
    const runtime = new ToolPolicyRuntime(
      context,
      { composedPreset: () => "standard" },
      {
        presets: {
          standard: {
            disabled: [],
            groups: [{ name: "团队任务协作", patterns: TEAM_TOOLS }],
          },
        },
      },
      undefined,
      undefined,
      affinity,
    );
    runtime.start();

    const kept = async () => (await assemble({}, {}, async () => ({
      sections: [{ name: "team:policy" }, { name: "tool:read" }, { name: "identity" }],
      contexts: [],
      variables: {},
    }))).sections.map((section) => section.name);

    // All four team tools are members of a closed on-demand group: their schemas
    // are hidden, and the Team-only guidance section is dead weight too.
    assert.deepEqual(await kept(), ["tool:read", "identity"]);

    await discovery.execute({ group: "团队任务协作" }, { agent });
    assert.deepEqual(await kept(), ["team:policy", "tool:read", "identity"]);

    await runtime.dispose();
  });
});
