import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createPresetCatalog, DefaultPresetMount } from "../dist/index.js";

function schema(name) {
  return { name, description: name, parameters: {} };
}

/**
 * A catalog whose probe switches Presets the way `PresetSchemaProbe` does:
 * `select()` emits `tools/change`, then the probe waits one event-loop turn
 * (`nextEventLoopTurn()`) before reading the new Preset's schemas. The probe is
 * serialized on one Agent, so each Preset's read starts only after the
 * previous Preset's read settled.
 */
function harness() {
  const ids = ["standard", "chat", "ptc", "minimal"];
  const listeners = new Map();
  let current = "minimal";
  const emit = (event) => {
    for (const listener of listeners.get(event) ?? []) listener();
  };

  const context = {
    get(name) {
      if (name === "agents") return { list: () => [] };
      return undefined;
    },
    on(event, listener) {
      listeners.set(event, [...(listeners.get(event) ?? []), listener]);
      return () => {};
    },
  };

  const presets = {
    async compositionInventory() {
      return ids.map((id) => ({ id, isDefault: id === "standard", rows: [] }));
    },
    composedPreset() {
      return current;
    },
    async acquireScope() {
      return { key: {}, async [Symbol.asyncDispose]() {} };
    },
    async recompose(_ctx, id) {
      current = id;
      emit("tools/change");
    },
  };

  let queue = Promise.resolve();
  const probe = {
    inspect(id) {
      const operation = queue.then(() => serial(id));
      queue = operation.then(() => undefined, () => undefined);
      return operation;
    },
  };
  async function serial(id) {
    if (current !== id) {
      current = id;
      emit("tools/change");
      await new Promise((resolve) => setImmediate(resolve));
    }
    // Every Preset has its standing tools; cua_run_code is the per-Agent tool
    // the catalog can only learn from the probe's scoped read.
    return [schema(`standing-${id}`), schema("cua_run_code")];
  }

  const catalog = createPresetCatalog({
    context,
    presets,
    probe,
    defaultPreset: new DefaultPresetMount(presets, () => {}),
    observed: () => [],
  });

  return { ids, emit, catalog };
}

const names = (catalog, id) => catalog.schemasFor(id).map((item) => item.name);

describe("Preset catalog against the tools/change its probe emits", () => {
  it("keeps every probed Preset's agent-scoped tools across its own Preset switches", async () => {
    const h = harness();

    await h.catalog.ensureAll();

    for (const id of h.ids) {
      assert.deepEqual(
        names(h.catalog, id),
        [`standing-${id}`, "cua_run_code"],
        `${id} keeps the tool only its scoped read can see`,
      );
    }
  });

  it("still drops the accumulated catalog on a tools/change no probe is answering", async () => {
    const h = harness();
    await h.catalog.ensureAll();

    h.emit("tools/change");
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));

    assert.deepEqual(names(h.catalog, "standard"), [], "the change invalidates the union cache");

    await h.catalog.ensureAll();
    for (const id of h.ids) {
      assert.deepEqual(names(h.catalog, id), [`standing-${id}`, "cua_run_code"]);
    }
  });
});
