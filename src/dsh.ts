/** Structural DSH faces used by this plugin. No @deepseek-ai runtime imports. */

export interface ContextLike {
  get<T = unknown>(name: string): T | undefined;
  on(event: string, listener: (...args: unknown[]) => unknown): unknown;
  inject?(deps: string[], callback: (ctx: ContextLike) => unknown): unknown;
  effect?(execute: () => unknown, label?: string): unknown;
}

export interface SessionEventLike {
  type: string;
  seq: number;
  data: unknown;
}

export interface AgentSessionLike {
  seq: number;
  /** Fork-inherited prefix; restored Sessions keep the original fork boundary. */
  inheritedEventCount?: number;
  surface?: { nodes?: readonly number[] };
  eventAt(seq: number): SessionEventLike | undefined;
}

export interface AgentLike {
  /** Shared Agent/Session identity. */
  id?: string;
  ctx: ContextLike;
  session?: AgentSessionLike;
}

export interface ToolSchemaLike {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

/** One registered tool definition, including the fields schemas() projects away. */
export interface ToolDefinitionLike extends ToolSchemaLike {
  /** Canonical output declaration used by the PTC SDK renderer. */
  output?: { schema?: unknown };
  [key: string]: unknown;
}

export interface ToolRuntimeLike {
  /**
   * Model-facing schemas visible to one scope.
   *
   * On DSH 0.3+ the compatibility layer in `registry-compat.ts` supplies this
   * method from the selected root registry (native entries or PTC bindings).
   */
  schemas(scope?: unknown): ToolSchemaLike[];
  /**
   * Raw visible definitions, including the `output` schema that `schemas()`
   * projects away. Absent on a Host older than the PTC transport.
   */
  definitions?(scope?: unknown): readonly ToolDefinitionLike[];
  /** The executor this scope runs; its SDK renderer is what a PTC request reads. */
  selectExecutor?(scope?: unknown): unknown;
  /** The selected root's complete entries; supplied only by the 0.3+ shim. */
  getAll?(scope?: unknown): readonly ToolDefinitionLike[];
  register(definition: unknown): () => void;
  restrict(filter: { deny: string[] }): () => void;
  guard?(guard: (execution: { name: string }) => string | undefined): () => void;
}

export interface ModelSelectionLike {
  provider: string;
  model: string;
  reasoningEffort?: string;
}

/** One registered provider route, as `llm.listProviders()` describes it. */
export interface LlmProviderInfoLike {
  id: string;
  name: string;
}

/** One model a provider route advertises. */
export interface LlmModelInfoLike {
  provider: string;
  id: string;
  name: string;
  description?: string;
}

/** One adapter-owned reasoning effort. */
export interface LlmReasoningEffortInfoLike {
  id: string;
  name: string;
  description?: string;
}

/** Selectable efforts for one exact provider/model route, least to greatest. */
export interface LlmModelReasoningInfoLike {
  efforts: readonly LlmReasoningEffortInfoLike[];
  defaultEffort?: string;
}

/** Exact-route metadata, including the efforts that route actually accepts. */
export interface LlmResolvedModelInfoLike extends LlmModelInfoLike {
  reasoning?: LlmModelReasoningInfoLike;
}

export interface AgentDefaultModelLike {
  currentSelection(): ModelSelectionLike;
}

export type StreamChunkLike =
  | { type: "block-start"; index: number; blockType: string }
  | { type: "text-delta"; index: number; text: string }
  | { type: "reasoning-delta"; index: number; text: string }
  | { type: "tool-call-delta"; index: number; name?: string; argumentsDelta: string }
  | { type: "block-end"; index: number; block: { type: string; text?: string } }
  | { type: "usage"; usage: unknown }
  | { type: "finish"; reason: { kind: string; failure?: { message?: string } } };

export interface LlmRuntimeLike {
  stream(options: {
    provider: string;
    model: string;
    reasoningEffort?: string;
    /**
     * Stable routing key for the request.
     *
     * A Session's loop stamps its own id. An auxiliary caller has no Session,
     * but some routes reject a request that carries no key at all (OpenCode Go
     * answers `400 MissingSessionID`) and others use it for prompt-cache
     * affinity, so such a caller must supply its own opaque value.
     */
    sessionId?: string;
    messages: unknown[];
    system?: string;
    temperature?: number;
    maxTokens?: number;
    signal?: AbortSignal;
  }): AsyncIterable<StreamChunkLike>;
  /**
   * Registered provider routes. Absent on a Host that publishes no catalog, in
   * which case a chosen generation model cannot be checked before it is used.
   */
  listProviders?(): readonly LlmProviderInfoLike[];
  /** Models one route currently advertises; may reach the provider endpoint. */
  listModels?(provider: string): Promise<readonly LlmModelInfoLike[]>;
  /** Exact-route metadata, the only source of the efforts a route accepts. */
  resolveModelInfo?(provider: string, model: string): Promise<LlmResolvedModelInfoLike>;
}

export interface PresetScopeLease {
  readonly key: unknown;
  [Symbol.asyncDispose](): Promise<void>;
}

export interface AgentPresetsLike {
  composedPreset(agentCtx: ContextLike): string | undefined;
  /**
   * The preset one Session runs, read from the Session log rather than from
   * this instance's Agent bindings.
   *
   * A registry instance binds an Agent's scope key when it composes that
   * Agent; a replacement instance has no binding for Agents composed by the
   * retired one, and `dsh-scope` forbids re-linking a key that already has a
   * parent. The Session log still records the preset the Session runs, which is
   * the only durable source once the binding is gone. Absent on older DSH.
   */
  presetForSession?(session: AgentSessionLike | undefined): string | null | undefined;
  compositionInventory(): Promise<PresetCompositionLike[]>;
  /**
   * Lease the standing preset revision so its registrations can be read
   * without creating an Agent. Absent id resolves the configured default.
   * Dispose the lease after the scoped read completes.
   */
  acquireScope(id?: string): Promise<PresetScopeLease>;
  mount(agentCtx: ContextLike, id: string): Promise<unknown>;
  recompose(agentCtx: ContextLike, id: string): Promise<unknown>;
  /**
   * Switch an unpublished Agent to a Preset and record the choice in its
   * Session log. Present on DSH releases whose registry accepts a blank-Session
   * selection; absent on older Hosts, where {@link recompose} is the only path.
   */
  select?(agent: AgentLike, id: string): Promise<unknown>;
}

/**
 * The live `agentPresets` service, or a resolver that reads it on every use.
 *
 * DSH re-applies a plugin node on its own Fiber to reload the node's config,
 * and that constructs a NEW service instance: the registry's `definitions` map
 * belongs to the instance, so every preset re-registers into the new one while
 * the retired instance keeps the empty map its unregister disposers left.
 * A consumer that captured the instance at load therefore answers from a
 * retired roster for the rest of the Host run — an empty Preset list on the
 * settings page, and `composedPreset()` returning `undefined` for every Agent.
 * Long-lived consumers take a resolver instead and keep no instance.
 */
export type AgentPresetsSource = AgentPresetsLike | (() => AgentPresetsLike | undefined);

/**
 * Read one Preset-service source: a fixed instance, or the live one.
 * @param source - the instance or resolver a consumer was given.
 * @returns the service, or `undefined` while DSH has none provided.
 */
export function resolvePresets(source: AgentPresetsSource): AgentPresetsLike | undefined {
  return typeof source === "function" ? source() : source;
}

/**
 * Symbol Cordis uses to expose the target behind a traceable service Proxy.
 * (`createTraceable()` answers `Symbol.for("cordis.original")` with `target`.)
 */
const CORDIS_ORIGINAL = Symbol.for("cordis.original");

/**
 * The stable service object behind any Cordis traceable proxy layers.
 *
 * Cordis's `ReflectService.get()` wraps a service in a fresh Proxy on every
 * read, so two references to the same service instance are never `===` equal.
 * The proxy exposes its target through `Symbol.for("cordis.original")`;
 * follow those links (there can be a layer per context handler) until the
 * underlying object is reached.
 */
export function serviceIdentity(service: unknown): unknown {
  let current = service;
  const seen = new Set<unknown>();
  while (current !== null && (typeof current === "object" || typeof current === "function")) {
    if (seen.has(current)) break;
    seen.add(current);
    let next: unknown;
    try {
      next = (current as Record<symbol, unknown>)[CORDIS_ORIGINAL];
    } catch {
      next = undefined;
    }
    if (next === undefined || next === current) break;
    current = next;
  }
  return current;
}

/** Whether two service references stand for the same underlying service instance. */
export function sameService(left: unknown, right: unknown): boolean {
  return serviceIdentity(left) === serviceIdentity(right);
}

/**
 * The preset a Session runs, according to the Session log.
 *
 * Answers even when the live registry holds no binding for the Agent: the log
 * records the preset the Session started in (and every selection since), while
 * bindings belong to the instance that composed the Agent.
 * @param presets - the live registry.
 * @param agent - the Agent whose Session to read.
 * @returns the preset id, or `undefined` when the Host cannot tell.
 */
export function presetForAgent(presets: AgentPresetsLike, agent: AgentLike): string | undefined {
  const read = presets.presetForSession;
  if (typeof read !== "function") return undefined;
  try {
    const declared = read.call(presets, agent.session);
    return typeof declared === "string" && declared !== "" ? declared : undefined;
  } catch {
    return undefined;
  }
}

export interface PresetCompositionRowLike {
  entryId?: string | null;
  moduleName?: string;
  enabled?: unknown;
  fiberState?: unknown;
}

export interface PresetCompositionLike {
  id: string;
  name?: string;
  isDefault: boolean;
  broken?: string;
  /** Mounted composition rows; the re-calibration transit is picked by row count. */
  rows?: readonly PresetCompositionRowLike[];
}

/**
 * Root registry modules a Preset can mount for its own tool surface.
 *
 * `@deepseek-ai/dsh-tool-registry-native` takes an optional `allow` list;
 * the built-in `chat` Preset uses it to offer only `web_search` and
 * `web_fetch`. Such a Preset replaces the deployment's root for its whole
 * scope, so the deployment's unscoped tool inventory is not part of its
 * configurable catalog.
 */
const PRESET_NATIVE_ROOT_MODULES: ReadonlySet<string> = new Set([
  "@deepseek-ai/dsh-tool-registry-native",
]);

/**
 * Whether one Preset's composition declares its own native tool root.
 * @param composition - composition inventory entry; `undefined` when unknown.
 */
export function compositionDeclaresNativeRoot(composition: PresetCompositionLike | undefined): boolean {
  return composition?.rows?.some((row) => (
    row.enabled !== false
    && typeof row.moduleName === "string"
    && PRESET_NATIVE_ROOT_MODULES.has(row.moduleName)
  )) === true;
}

export interface AgentsLike {
  list(): AgentLike[];
}

export function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

/** Read through one preset's revision lease and always release it. */
export async function readPresetScope<T>(
  presets: AgentPresetsLike,
  id: string | undefined,
  read: (scope: unknown) => T,
): Promise<T> {
  const lease = await presets.acquireScope(id);
  try {
    return read(lease.key);
  } finally {
    await lease[Symbol.asyncDispose]();
  }
}

/** Read one preset's standing schemas and always release the revision lease. */
export function schemasForPreset(
  presets: AgentPresetsLike,
  tools: ToolRuntimeLike,
  id?: string,
): Promise<ToolSchemaLike[]> {
  return readPresetScope(presets, id, (scope) => tools.schemas(scope));
}
