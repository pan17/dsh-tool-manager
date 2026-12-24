/**
 * Compatibility shims between the 0.2.x tool executor and the 0.3.x root
 * tool-registry model.
 *
 * 0.2.x exposed `ToolsService.schemas()`, `definitions()`, `selectExecutor()`
 * and `resolve()`. 0.3.x exposes `ToolsService.getAll()` and `ToolRegistry`
 * roots. The plugin's policy runtime still speaks the old vocabulary, so this
 * module translates the new surface into the old one and adds the two
 * declaration-level filters the old `resolve()` wrapper used to provide.
 *
 * The shim is intentionally feature-detected. A Host that still provides
 * `schemas()` is left untouched and keeps using its native 0.2.x methods.
 */

import type { ToolDefinitionLike, ToolSchemaLike } from "./dsh.js";

type AnyFunction = (this: unknown, ...args: unknown[]) => unknown;

/** The parts of `ToolsService` this shim reads or patches. */
interface ToolServiceLike {
  getAll?: AnyFunction;
  execute?: AnyFunction;
  schemas?: AnyFunction;
  definitions?: AnyFunction;
  selectExecutor?: AnyFunction;
  selectBaseRoot?: (scope?: unknown) => unknown;
  selectRoot?: (scope?: unknown) => unknown;
}

/** The parts of a PTC root registry this shim reads or patches. */
interface ToolRootLike {
  bindings?: AnyFunction;
  renderSdk?: AnyFunction;
  getAll?: (scope?: unknown) => readonly ToolDefinitionLike[];
  get?: (name: string) => ToolDefinitionLike | undefined;
  [key: string]: unknown;
}

/** One model step, as the execute wrapper receives it. */
interface ToolStepLike {
  agent?: unknown;
  declarations?: readonly unknown[];
  declares?: (definition: unknown) => boolean;
}

/** The policy callbacks the runtime supplies to the shim. */
export interface RegistryPolicyHooks {
  /**
   * Refresh the baseline before a declaration read if a tool landed since the
   * previous step. This is the 0.3 equivalent of the pre-`resolve()` check in
   * `installStepFilter()`.
   */
  beforeRead?(scope: unknown): void;
  /** Names hidden from model-facing declarations for one Agent scope. */
  declarationHidden(scope: unknown): ReadonlySet<string> | undefined;
  /** Names hidden from the callable set for one Agent scope. */
  callHidden(scope: unknown): ReadonlySet<string> | undefined;
  /** Whether a name outside the declaration list may still be dispatched. */
  dispatchAllowed(agent: unknown, name: string): boolean;
}

interface Store {
  originalGetAll?: AnyFunction;
  originalExecute?: AnyFunction;
  patchedGetAll: boolean;
  patchedExecute: boolean;
  methodsInstalled: WeakSet<object>;
  rawBindings: WeakMap<object, AnyFunction>;
  rawRenderers: WeakMap<object, AnyFunction>;
  patchedRoots: WeakSet<object>;
  executors: WeakMap<object, unknown>;
  current?: RegistryPolicyHooks;
}

const STORE_KEY = Symbol.for("dsh-tool-manager.registry-compat-v1");
const SCHEMAS_MARK = Symbol.for("dsh-tool-manager.registry-compat.schemas");
const PTC_ONLY_SECTION = "tools:ptc-only";

function sharedStore(): Store {
  const holder = globalThis as unknown as Record<symbol, Store | undefined>;
  let store = holder[STORE_KEY];
  if (store === undefined) {
    store = {
      patchedGetAll: false,
      patchedExecute: false,
      methodsInstalled: new WeakSet<object>(),
      rawBindings: new WeakMap<object, AnyFunction>(),
      rawRenderers: new WeakMap<object, AnyFunction>(),
      patchedRoots: new WeakSet<object>(),
      executors: new WeakMap<object, unknown>(),
    };
    holder[STORE_KEY] = store;
  }
  return store;
}

/**
 * Find the object in the prototype chain that owns one method.
 * @param value - service or object to inspect.
 * @param name - method name.
 * @returns the owner, or undefined when no method of that name exists.
 */
function methodOwner(value: unknown, name: string): object | undefined {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) return undefined;
  // Walk own descriptors: a plain object with its own method is patched there,
  // while a class instance resolves its prototype method without shadowing it
  // on one instance only.
  let cursor: object | null = value;
  while (cursor !== null) {
    const descriptor = Object.getOwnPropertyDescriptor(cursor, name);
    if (descriptor !== undefined && typeof descriptor.value === "function") return cursor;
    cursor = Object.getPrototypeOf(cursor) as object | null;
  }
  return undefined;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function isCompatibilitySchemas(value: unknown): boolean {
  return typeof value === "function" && (value as AnyFunction & Record<symbol, unknown>)[SCHEMAS_MARK] === true;
}

/**
 * Install the compatibility methods and filters on a new-style ToolsService.
 *
 * @param tools - the live `ctx.tools` service.
 * @returns whether the new-style surface was detected and installed.
 */
export function installToolRegistryCompat(tools: unknown): boolean {
  const service = tools as ToolServiceLike | undefined;
  if (service === undefined) return false;
  // 0.2.x owns schemas(); leave it and its native executor projection alone.
  if (typeof service.schemas === "function" && !isCompatibilitySchemas(service.schemas)) return false;
  if (typeof service.getAll !== "function") return false;

  const store = sharedStore();
  const getAllOwner = methodOwner(service, "getAll");
  const executeOwner = methodOwner(service, "execute");
  if (getAllOwner === undefined) return false;

  if (store.originalGetAll === undefined) {
    store.originalGetAll = (getAllOwner as Record<string, unknown>)["getAll"] as AnyFunction;
  }
  if (store.originalExecute === undefined && executeOwner !== undefined) {
    store.originalExecute = (executeOwner as Record<string, unknown>)["execute"] as AnyFunction;
  }

  if (!store.patchedGetAll && store.originalGetAll !== undefined) {
    const original = store.originalGetAll;
    (getAllOwner as Record<string, unknown>)["getAll"] = function compatGetAll(this: unknown, scope?: unknown): readonly ToolDefinitionLike[] {
      const hooks = sharedStore().current;
      hooks?.beforeRead?.(scope);
      const all = original.call(this, scope) as readonly ToolDefinitionLike[];
      const hidden = hooks?.declarationHidden(scope);
      return hidden === undefined || hidden.size === 0
        ? all
        : all.filter((definition) => !hidden.has(definition.name));
    };
    store.patchedGetAll = true;
  }

  if (!store.patchedExecute && executeOwner !== undefined && store.originalExecute !== undefined) {
    const original = store.originalExecute;
    (executeOwner as Record<string, unknown>)["execute"] = function compatExecute(this: unknown, input: unknown): unknown {
      const record = asRecord(input);
      const step = record?.["toolStep"] as ToolStepLike | undefined;
      if (step === undefined || step === null || typeof step !== "object") {
        return original.call(this, input);
      }
      const originalDeclares = typeof step.declares === "function"
        ? step.declares.bind(step)
        : () => false;
      const proxy: ToolStepLike = {
        agent: step.agent,
        declarations: step.declarations ?? [],
        declares: (definition: unknown): boolean => {
          if (originalDeclares(definition)) return true;
          const name = asRecord(definition)?.["name"];
          return typeof name === "string" && sharedStore().current?.dispatchAllowed(step.agent, name) === true;
        },
      };
      return original.call(this, { ...(record ?? {}), toolStep: proxy });
    };
    store.patchedExecute = true;
  }

  if (!store.methodsInstalled.has(getAllOwner)) {
    const proto = getAllOwner as Record<string, unknown>;
    if (typeof proto["schemas"] !== "function") {
      const schemas = function compatSchemas(this: unknown, scope?: unknown): ToolSchemaLike[] {
        return projectSchemas(readRawDefinitions(this, scope));
      } as AnyFunction & Record<symbol, unknown>;
      schemas[SCHEMAS_MARK] = true;
      proto["schemas"] = schemas;
    }
    if (typeof proto["definitions"] !== "function") {
      proto["definitions"] = function compatDefinitions(this: unknown, scope?: unknown): readonly ToolDefinitionLike[] {
        return readRawDefinitions(this, scope);
      };
    }
    if (typeof proto["selectExecutor"] !== "function") {
      proto["selectExecutor"] = function compatSelectExecutor(this: unknown, scope?: unknown): unknown {
        return executorFor(this, scope);
      };
    }
    store.methodsInstalled.add(getAllOwner);
  }
  return true;
}

/** Set the active runtime hooks after a successful install. */
export function activateToolRegistryCompat(hooks: RegistryPolicyHooks): void {
  sharedStore().current = hooks;
}

/** Remove hooks only when this instance still owns them. */
export function deactivateToolRegistryCompat(hooks: RegistryPolicyHooks): void {
  const store = sharedStore();
  if (store.current === hooks) store.current = undefined;
}

/**
 * Read `getAll()` without the policy declaration filter or `beforeRead` hook.
 *
 * Used to inspect tool metadata (such as a loader's `guidance`) even while that
 * tool is hidden inside a closed on-demand group. Returns `undefined` when the
 * 0.3 compatibility layer is not active on this Host.
 */
export function readUnfilteredGetAll(
  service: unknown,
  scope?: unknown,
): readonly ToolDefinitionLike[] | undefined {
  const original = sharedStore().originalGetAll;
  if (original === undefined || service === undefined || service === null) return undefined;
  return original.call(service, scope) as readonly ToolDefinitionLike[];
}

/**
 * Read the complete definition roster for one scope, bypassing the declaration
 * filter. PTC roots expose their program bindings through `bindings()`; native
 * roots expose entries through the original `getAll()`.
 */
function readRawDefinitions(service: unknown, scope?: unknown): readonly ToolDefinitionLike[] {
  const store = sharedStore();
  const root = baseRootOf(service, scope);
  if (root !== undefined) {
    patchRoot(root);
    const rawBindings = store.rawBindings.get(root);
    if (rawBindings !== undefined) {
      return rawBindings.call(root, scope) as readonly ToolDefinitionLike[];
    }
  }
  if (store.originalGetAll === undefined) return [];
  return store.originalGetAll.call(service, scope) as readonly ToolDefinitionLike[];
}

/** Resolve the nearest root registry for one viewing scope. */
function baseRootOf(service: unknown, scope?: unknown): ToolRootLike | undefined {
  const tools = service as ToolServiceLike | undefined;
  for (const method of [tools?.selectBaseRoot, tools?.selectRoot]) {
    if (typeof method !== "function") continue;
    try {
      const root = method.call(service, scope);
      if (root !== null && typeof root === "object") return root as ToolRootLike;
    } catch {
      // A scope without a root is not an error for a read-only catalog probe.
    }
  }
  return undefined;
}

/** Wrap one PTC root so declarations and SDK text follow the policy. */
function patchRoot(root: ToolRootLike): void {
  const store = sharedStore();
  if (store.patchedRoots.has(root)) return;
  if (typeof root.bindings !== "function") return;
  const rawBindings = root.bindings;
  const rawRender = typeof root.renderSdk === "function" ? root.renderSdk : undefined;
  store.rawBindings.set(root, rawBindings);
  if (rawRender !== undefined) store.rawRenderers.set(root, rawRender);
  store.patchedRoots.add(root);

  root.bindings = function compatBindings(this: unknown, scope?: unknown, toolStep?: unknown): readonly ToolDefinitionLike[] {
    const all = rawBindings.call(this, scope, toolStep) as readonly ToolDefinitionLike[];
    const hidden = sharedStore().current?.callHidden(scope);
    return hidden === undefined || hidden.size === 0
      ? all
      : all.filter((definition) => !hidden.has(definition.name));
  };

  if (rawRender !== undefined) {
    root.renderSdk = function compatRenderSdk(this: unknown, toolStep: unknown): string {
      const step = asRecord(toolStep);
      const agent = step?.["agent"];
      const hidden = sharedStore().current?.declarationHidden(agent);
      if (hidden === undefined || hidden.size === 0) return rawRender.call(this, toolStep) as string;
      const all = rawBindings.call(this, agent, toolStep) as readonly ToolDefinitionLike[];
      const visible = all.filter((definition) => !hidden.has(definition.name));
      const proxy = Object.create(this as object) as ToolRootLike;
      proxy.bindings = () => visible;
      return rawRender.call(proxy, toolStep) as string;
    };
  }
}

/**
 * Read the PTC-only instruction section the runtime adds beside the SDK text.
 *
 * `renderSdk()` covers the generated declarations, but the model also pays for
 * this separate section. The old executor exposed it as `sections`; the 0.3
 * root keeps it as a normal system-prompt section, so recover its rendered text
 * from the live section registry.
 */
function ptcSections(service: unknown, root: ToolRootLike, scope?: unknown): Array<{ text?: string }> {
  try {
    const owner = asRecord(asRecord(service)?.["ctx"]);
    const getter = owner?.["get"];
    const systemPrompt = typeof getter === "function"
      ? asRecord(getter.call(owner, "systemPrompt"))
      : undefined;
    const layers = asRecord(systemPrompt?.["layers"]);
    if (layers === undefined) return [];
    const texts = new Set<string>();
    const collect = (sections: unknown): void => {
      const getter = asRecord(sections)?.["get"];
      const records = typeof getter === "function" ? getter.call(sections, PTC_ONLY_SECTION) : undefined;
      for (const registration of Array.isArray(records) ? records : []) {
        const definition = asRecord(asRecord(registration)?.["definition"]);
        const text = definition?.["text"];
        if (typeof text === "string") {
          if (text.length > 0) texts.add(text);
          continue;
        }
        if (typeof text !== "function") continue;
        try {
          const render = text as (context: unknown) => unknown;
          const rendered = render({
            scope,
            toolStep: { agent: scope, declarations: root.getAll?.(scope) ?? [] },
          });
          if (typeof rendered === "string" && rendered.length > 0) texts.add(rendered);
        } catch {
          // A section that cannot render is simply not part of the constant.
        }
      }
    };
    const global = asRecord(layers["global"]);
    collect(global?.["sections"]);
    const scoped = layers["scoped"];
    if (scoped !== null && typeof scoped === "object" && typeof (scoped as Map<unknown, unknown>).values === "function") {
      for (const layer of (scoped as Map<unknown, unknown>).values()) collect(asRecord(layer)?.["sections"]);
    }
    return [...texts].map((text) => ({ text }));
  } catch {
    return [];
  }
}

/** Build the synthetic SDK executor used by the old token-pricing path. */
function executorFor(service: unknown, scope?: unknown): unknown {
  const root = baseRootOf(service, scope);
  if (root === undefined || typeof root.bindings !== "function" || typeof root.renderSdk !== "function") return undefined;
  patchRoot(root);
  const store = sharedStore();
  const cached = store.executors.get(root);
  if (cached !== undefined) return cached;
  const rawBindings = store.rawBindings.get(root) ?? root.bindings;
  const rawRender = store.rawRenderers.get(root) ?? root.renderSdk;
  const executor = {
    renderSdk: (definitions: readonly unknown[]): string => {
      const proxy = Object.create(root as object) as ToolRootLike;
      proxy.bindings = () => definitions;
      return rawRender.call(proxy, { agent: scope, declarations: definitions }) as string;
    },
    describe: (): { schemas: ToolSchemaLike[] } => {
      const run = root.get?.("run_code");
      return {
        schemas: run === undefined
          ? []
          : [{
              name: run.name,
              description: typeof run.description === "string" ? run.description : "",
              parameters: run.parameters ?? {},
            }],
      };
    },
    sections: ptcSections(service, root, scope),
  };
  store.executors.set(root, executor);
  return executor;
}

function projectSchemas(definitions: readonly ToolDefinitionLike[]): ToolSchemaLike[] {
  return definitions.map((definition) => ({
    name: definition.name,
    description: typeof definition.description === "string" ? definition.description : "",
    parameters: definition.parameters ?? {},
  }));
}
