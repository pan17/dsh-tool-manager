import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { assertNoEmptyGroups } from "../dist/index.js";

function loadClient() {
  let definition;
  const context = {
    window: {
      __ModuleLoader__: {
        load(value) { definition = value; },
      },
    },
    console,
  };
  vm.runInNewContext(readFileSync(new URL("../dist/client.js", import.meta.url), "utf8"), context);
  return definition.factory(() => ({}));
}

const client = loadClient();
const plain = (value) => JSON.parse(JSON.stringify(value));

function preset(id, toolNames, policy) {
  return {
    id,
    tools: toolNames.map((name) => ({ name, description: name + " description", parameters: {} })),
    policy,
  };
}

describe("copyPresetPolicy", () => {
  it("copies groups and disabled names, pruning to the target catalog", () => {
    const source = preset("standard", ["alpha", "beta", "gamma", "delta"], {
      disabled: ["delta", "missing"],
      groups: [
        { name: "组一", description: "第一组", patterns: ["alpha", "beta", "missing"] },
        { name: "组二", patterns: ["beta", "gamma"] },
        { name: "组三", patterns: ["missing"] },
      ],
    });
    const target = preset("minimal", ["alpha", "beta", "gamma", "extra"], {
      disabled: ["extra"],
      groups: [{ name: "旧组", patterns: ["extra"] }],
    });

    assert.deepEqual(plain(client.copyPresetPolicy(source, target)), {
      disabled: [],
      groups: [
        { name: "组一", description: "第一组", patterns: ["alpha", "beta"] },
        { name: "组二", patterns: ["gamma"] },
      ],
      skippedGroups: ["组三"],
    });
  });

  it("expands wildcard groups to exact target members", () => {
    const source = preset("standard", ["mcp__a", "mcp__b"], {
      disabled: [],
      groups: [{ name: "MCP", patterns: ["mcp__*"] }],
    });
    const target = preset("minimal", ["mcp__b", "mcp__c"], { disabled: [], groups: [] });

    assert.deepEqual(plain(client.copyPresetPolicy(source, target).groups), [
      { name: "MCP", patterns: ["mcp__b"] },
    ]);
  });

  it("never puts a disabled tool into a copied group", () => {
    const source = preset("standard", ["alpha", "beta"], {
      disabled: ["beta"],
      groups: [{ name: "组", patterns: ["alpha", "beta"] }],
    });
    const target = preset("minimal", ["alpha", "beta"], { disabled: [], groups: [] });

    assert.deepEqual(plain(client.copyPresetPolicy(source, target)), {
      disabled: ["beta"],
      groups: [{ name: "组", patterns: ["alpha"] }],
      skippedGroups: [],
    });
  });

  it("deduplicates overlapping source groups in first-match order", () => {
    const source = preset("standard", ["alpha", "beta", "gamma"], {
      disabled: [],
      groups: [
        { name: "第一组", patterns: ["alpha", "beta"] },
        { name: "第二组", patterns: ["beta", "gamma"] },
      ],
    });
    const target = preset("minimal", ["alpha", "beta", "gamma"], { disabled: [], groups: [] });

    assert.deepEqual(plain(client.copyPresetPolicy(source, target).groups), [
      { name: "第一组", patterns: ["alpha", "beta"] },
      { name: "第二组", patterns: ["gamma"] },
    ]);
  });

  it("copies group loading and group-level disables", () => {
    const source = preset("standard", ["alpha", "beta", "gamma"], {
      disabled: [],
      groups: [
        { name: "常驻", patterns: ["alpha", "beta"], loading: "always", disabled: ["beta"] },
        { name: "关闭", patterns: ["gamma"], loading: "off", disabled: [] },
      ],
    });
    const target = preset("minimal", ["alpha", "beta", "gamma"], { disabled: [], groups: [] });

    assert.deepEqual(plain(client.copyPresetPolicy(source, target).groups), [
      { name: "常驻", patterns: ["alpha", "beta"], loading: "always", disabled: ["beta"] },
      { name: "关闭", patterns: ["gamma"], loading: "off" },
    ]);
  });

  it("keeps the target preset in MCP mode", () => {
    const source = preset("standard", ["alpha", "beta"], {
      disabled: [],
      groups: [{ name: "组", patterns: ["alpha"] }],
    });
    const target = preset("cordis", ["alpha", "beta"], { disabled: [], groups: [], mode: "mcp" });

    assert.deepEqual(plain(client.copyPresetPolicy(source, target)), {
      disabled: [],
      groups: [{ name: "组", patterns: ["alpha"] }],
      mode: "mcp",
      skippedGroups: [],
    });
  });

  it("does not move the source's MCP mode onto a default-mode target", () => {
    const source = preset("cordis", ["alpha"], {
      disabled: [],
      groups: [{ name: "组", patterns: ["alpha"] }],
      mode: "mcp",
    });
    const target = preset("standard", ["alpha"], {
      disabled: [],
      groups: [{ name: "旧组", patterns: ["alpha"] }],
    });

    const copied = plain(client.copyPresetPolicy(source, target));
    assert.equal("mode" in copied, false);
    assert.deepEqual(copied.groups, [{ name: "组", patterns: ["alpha"] }]);
  });

  it("keeps the target's mode when the source has no groups to copy", () => {
    const source = preset("standard", ["alpha"], { disabled: [], groups: [] });
    const target = preset("cordis", ["alpha"], { disabled: [], groups: [], mode: "mcp" });

    assert.deepEqual(plain(client.copyPresetPolicy(source, target)), {
      disabled: [],
      groups: [],
      mode: "mcp",
      skippedGroups: [],
    });
  });

  it("produces a policy accepted by the save validator", async () => {
    const source = preset("standard", ["alpha", "beta", "gamma", "delta"], {
      disabled: ["delta"],
      groups: [
        { name: "组一", patterns: ["alpha", "beta"] },
        { name: "组二", patterns: ["beta", "gamma"] },
      ],
    });
    const target = preset("minimal", ["alpha", "beta", "gamma", "extra"], { disabled: [], groups: [] });
    const copied = client.copyPresetPolicy(source, target);

    await assertNoEmptyGroups(
      { compositionInventory: async () => [{ id: "minimal", isDefault: false }] },
      {},
      { presets: { minimal: copied } },
      undefined,
      () => target.tools.map((tool) => tool.name),
    );
  });
});

describe("group loading settings payload", () => {
  it("writes non-default loading and non-empty disabled arrays only", () => {
    const payload = plain(client.settingsPayload({
      presets: [{
        id: "standard",
        policy: {
          disabled: [],
          groups: [
            { name: "常驻", patterns: ["alpha", "beta"], loading: "always", disabled: ["beta"] },
            { name: "按需", patterns: ["gamma"], loading: "ondemand", disabled: [] },
          ],
        },
      }],
    }));
    assert.deepEqual(payload.presets.standard.groups, [
      { name: "常驻", patterns: ["alpha", "beta"], loading: "always", disabled: ["beta"] },
      { name: "按需", patterns: ["gamma"] },
    ]);
  });
});

describe("resetPresetPolicy", () => {
  it("clears groups and disabled names but keeps MCP mode", () => {
    const policy = {
      disabled: ["alpha"],
      groups: [{ name: "组", description: "说明", patterns: ["beta"] }],
      mode: "mcp",
    };

    assert.deepEqual(plain(client.resetPresetPolicy(policy)), {
      disabled: [],
      groups: [],
      mode: "mcp",
    });
  });

  it("returns a default-mode policy for a default-mode preset", () => {
    assert.deepEqual(plain(client.resetPresetPolicy({ disabled: ["alpha"], groups: [] })), {
      disabled: [],
      groups: [],
    });
  });

  it("tolerates a missing policy", () => {
    assert.deepEqual(plain(client.resetPresetPolicy(undefined)), { disabled: [], groups: [] });
  });
});

describe("compaction keep limit settings", () => {
  it("carries the source limit through a copy and overwrites the target's", () => {
    const source = preset("standard", ["alpha", "beta"], {
      disabled: [],
      groups: [{ name: "组", patterns: ["alpha"] }],
      keepAfterCompaction: 2,
    });
    const target = preset("minimal", ["alpha", "beta"], {
      disabled: [],
      groups: [],
      keepAfterCompaction: 5,
    });

    const copied = plain(client.copyPresetPolicy(source, target));
    assert.equal(copied.keepAfterCompaction, 2);
    assert.deepEqual(copied.groups, [{ name: "组", patterns: ["alpha"] }]);
  });

  it("clears the target limit when the source has none, like the rest of the policy", () => {
    const source = preset("standard", ["alpha"], { disabled: [], groups: [] });
    const target = preset("minimal", ["alpha"], {
      disabled: [],
      groups: [],
      keepAfterCompaction: 4,
    });

    const copied = plain(client.copyPresetPolicy(source, target));
    assert.equal("keepAfterCompaction" in copied, false);
  });

  it("keeps the limit when a preset config is reset", () => {
    const policy = {
      disabled: ["alpha"],
      groups: [{ name: "组", patterns: ["beta"] }],
      keepAfterCompaction: 0,
    };
    assert.deepEqual(plain(client.resetPresetPolicy(policy)), {
      disabled: [],
      groups: [],
      keepAfterCompaction: 0,
    });
    assert.deepEqual(plain(client.resetPresetPolicy(undefined)), { disabled: [], groups: [] });
  });

  it("sends the limit in the saved page payload", () => {
    const payload = plain(client.settingsPayload({
      presets: [
        { id: "standard", policy: { disabled: [], groups: [], keepAfterCompaction: 0 } },
        { id: "minimal", policy: { disabled: [], groups: [] } },
      ],
    }));
    assert.deepEqual(payload.presets.standard, { disabled: [], groups: [], keepAfterCompaction: 0 });
    assert.deepEqual(payload.presets.minimal, { disabled: [], groups: [] });
    assert.equal("keepAfterCompaction" in payload.presets.minimal, false);
  });

  it("writes the copied limit into the confirmed draft policy, including 0", () => {
    let seq = 0;
    for (const limit of [0, 2]) {
      const source = preset("standard", ["alpha", "beta"], {
        disabled: [],
        groups: [{ name: "组", patterns: ["alpha"] }],
        keepAfterCompaction: limit,
      });
      const target = preset("minimal", ["alpha", "beta"], {
        disabled: [],
        groups: [],
        keepAfterCompaction: 5,
      });

      const copied = client.copyPresetPolicy(source, target);
      const draftPolicy = plain(client.copiedDraftPolicy(copied, () => `g-test-${seq++}`));
      assert.equal(draftPolicy.keepAfterCompaction, limit);
      assert.deepEqual(draftPolicy.groups, [{ name: "组", patterns: ["alpha"], _key: draftPolicy.groups[0]._key }]);

      const saved = plain(client.settingsPayload({
        presets: [{ id: target.id, policy: draftPolicy }],
      }));
      assert.equal(saved.presets.minimal.keepAfterCompaction, limit);
    }
  });

  it("clears the target's old limit in the confirmed draft when the source has none", () => {
    const source = preset("standard", ["alpha"], { disabled: [], groups: [{ name: "组", patterns: ["alpha"] }] });
    const target = preset("cordis", ["alpha"], {
      disabled: [],
      groups: [],
      mode: "mcp",
      keepAfterCompaction: 4,
    });

    const copied = client.copyPresetPolicy(source, target);
    const draftPolicy = plain(client.copiedDraftPolicy(copied, () => "g-test-key"));
    assert.deepEqual(draftPolicy, {
      disabled: [],
      groups: [{ name: "组", patterns: ["alpha"], _key: "g-test-key" }],
      mode: "mcp",
    });
    assert.equal("keepAfterCompaction" in draftPolicy, false);
  });
});
