import type {
  AgentLike,
  AgentPresetsLike,
  AgentPresetsSource,
  ContextLike,
  ToolDefinitionLike,
  ToolRuntimeLike,
  ToolSchemaLike,
} from "./dsh.js";
import { presetForAgent, resolvePresets, sameService } from "./dsh.js";
import { fillParams } from "./i18n.js";
import {
  applyCatalogDecision,
  catalogEntriesFromGroups,
  catalogHistory,
  isEnterDecision,
} from "./catalog.js";
import { restoredExposureNames } from "./exposure-history.js";
import {
  applyMcpNoticeDecision,
  createMcpToolDefinitions,
  mcpNoticeHistory,
  groupLookup,
  type McpGroupLookupResult,
} from "./mcp-mode.js";
import { PresetBindingRepair, type RepairAgentDiagnostics, type RepairDiagnostics } from "./preset-repair.js";
import type { UserNoticeInput } from "./notices.js";
import {
  collectDefinitionSources,
  inspectOfficialOnDemand,
  mcpOnDemandSectionLoaderName,
  officialOnDemandOfferedNames,
} from "./on-demand.js";
import { PromptToolAffinity } from "./prompt-affinity.js";
import {
  activateToolRegistryCompat,
  deactivateToolRegistryCompat,
  installToolRegistryCompat,
  type RegistryPolicyHooks,
} from "./registry-compat.js";
import {
  asRecord,
  denyNames,
  findGroup,
  groupForTool,
  isMcpMode,
  matchesAnyPattern,
  mcpDenyNames,
  mcpGroupedNames,
  mcpGroups,
  parseKnownRestrictable,
  policyFor,
  resolveOnDemandGroups,
  sameNames,
} from "./policy.js";
import {
  DISCOVERY_TOOL_NAME,
  MCP_FIND_TOOL_NAME,
  PTC_TRANSPORT_NAME,
  TOOL_MANAGER_PROBE_SESSION_ID,
  type PresetToolPolicy,
  type ToolListResult,
  type ToolManagerSettings,
} from "./types.js";

interface AgentState {
  readonly agent: AgentLike;
  /**
   * Last preset this Agent was observed on.
   *
   * DSH binds an Agent to a revision of the registry instance that composed it.
   * When that instance is reloaded the new one holds no such binding and
   * reports no preset for the Agent, which would read as "no policy" — every
   * tool the user disabled would come back. The remembered id keeps the policy
   * the Session was actually running under in force.
   */
  preset?: string;
  /** Whether the lost registry binding was already explained to this Session. */
  bindingNotice?: boolean;
  baseline: string[];
  baselineSchemas: ToolSchemaLike[];
  restriction?: () => void;
  guard?: () => void;
  assemblyFilter?: () => void;
  readonly exposures: Set<string>;
  /** Event position the exposure fold has already consumed. */
  exposureScanSeq: number;
  /** Whether the next catalog publication must explain a compaction reset. */
  catalogReset?: boolean;
}

/** Options for reading one Preset's observed tool catalog. */
export interface ObservedSchemaOptions {
  /**
   * Whether the deployment's unscoped host inventory belongs to the answer.
   * Defaults to `true`.
   *
   * A Preset that mounts its own native root replaces the deployment root for
   * its scope (the built-in `chat` Preset allows only `web_search` and
   * `web_fetch`). Its catalog must not inherit the unscoped inventory: those
   * names are filtered out by that root and never reach an Agent.
   */
  hostInventory?: boolean;
}

/** A catalog schema; `pluginOnDemand` marks the host-inventory-only entries. */
export type ObservedToolSchema = ToolSchemaLike & { pluginOnDemand?: boolean };

export class ToolPolicyRuntime {
  private settings: ToolManagerSettings;
  private readonly states = new Map<AgentLike, AgentState>();
  /** States whose baseline is already being synchronized higher on this stack. */
  private readonly syncingBaselines = new Set<AgentState>();
  private readonly observedSchemas = new Map<string, Map<string, ToolSchemaLike>>();
  /** Re-attaches Sessions to a registry instance that replaced their own. */
  private readonly repairs: PresetBindingRepair;
  /** Sessions whose re-attach already failed once, so the log stays readable. */
  private readonly healFailures = new Set<string>();
  private mutating = false;
  private refreshQueued = false;
  private discoveryDisposer?: () => void;
  /** The MCP-style proxy pair, registered only while some preset uses mcp mode. */
  private mcpDisposers: Array<() => void> = [];
  private mcpRegistered = false;
  /**
   * Whether `system-prompt/assemble` still owns the tool declarations.
   * DSH < 0.2.2 hands over a PromptAssembly (declarations included);
   * DSH >= 0.2.2 hands over a PromptPresentation and re-attaches the
   * provider's declarations after the waterfall. Undefined until the first
   * assembly with something to hide is observed.
   */
  private declarationFiltering: boolean | undefined;
  /** Names `restrict()` refused because they are not global tools. */
  private readonly unrestrictable = new Set<string>();
  private warnedUnrestrictable = false;
  /**
   * Whether this Host filters the per-step admitted set.
   * DSH >= 0.2.2 derives declarations, PTC bindings, and execution lookup from
   * `tools.resolve()`, which is the only seam that can hide a registration made
   * in the Agent's own scope. `undefined` on older Hosts (no `resolve`).
   */
  private stepFilter: "installed" | "failed" | undefined;
  private restoreStepFilter?: () => void;
  private restoreSchemasBridge?: () => void;
  /** The registry instance the observed schemas belong to. */
  private presetsInstance?: AgentPresetsLike;
  /**
   * Cached `loaderName -> offered public tool names` map, invalidated on `tools/change`.
   *
   * The empty map is published before its sources are read. Reading a source
   * can re-enter the 0.3 `getAll()` wrapper, whose declaration filter asks for
   * this same map (`declarationHidden` -> `deniedLoaderOfferedNames`); that
   * re-entrant call has to see the placeholder instead of collecting again
   * (issue #22).
   */
  private offeredByLoaderCache?: ReadonlyMap<string, ReadonlySet<string>>;
  /** Whether the 0.3 root-registry compatibility layer is active. */
  private registryCompat = false;
  /** Policy callbacks the compatibility layer asks for on every read. */
  private readonly compatHooks: RegistryPolicyHooks;

  constructor(
    private readonly ctx: ContextLike,
    /** The live registry, or a resolver: DSH replaces the instance on reload. */
    private readonly presets: AgentPresetsSource,
    initial: ToolManagerSettings,
    /** The reader's inbox: what the model cannot fix and the person must see. */
    private readonly onUserNotice?: (notice: UserNoticeInput) => void,
    /** Called when a repair succeeds, so its transient notice can be withdrawn. */
    private readonly onBindingHealed?: (sessionId: string | undefined, presetId: string | undefined) => void,
    /**
     * Registration-identity view of prompt sections and their tool families.
     * Defaults to the process-wide instance so a plugin reload keeps what was
     * learned before it. Tests pass a fresh instance with a reset store.
     */
    private readonly affinity: PromptToolAffinity = PromptToolAffinity.shared(),
  ) {
    this.settings = initial;
    this.repairs = new PresetBindingRepair({ warn: (message) => this.warn(message) });
    this.compatHooks = {
      beforeRead: (scope) => this.compatBeforeRead(scope),
      declarationHidden: (scope) => this.compatDeclarationHidden(scope),
      callHidden: (scope) => this.compatCallHidden(scope),
      dispatchAllowed: (agent, name) => this.compatDispatchAllowed(agent, name),
    };
  }

  start(): void {
    // Observe future section/tool registrations, and recover exact ownership
    // for the preset sections already mounted before this profile plugin.
    this.affinity.install(
      this.ctx.get("systemPrompt"),
      this.ctx.get("tools"),
      (this.ctx as ContextLike & { registry?: unknown }).registry,
    );
    // DSH 0.3 replaced the executor API with root registries. Install the
    // translation layer before any baseline read or the first model step.
    if (installToolRegistryCompat(this.ctx.get("tools"))) {
      this.registryCompat = true;
      activateToolRegistryCompat(this.compatHooks);
    }
    this.registerDiscovery();
    this.syncMcpTools();
    // The old executor hooks are retained for DSH 0.2.x. On 0.3.x the root
    // registry compatibility layer above owns declaration filtering.
    if (!this.registryCompat) {
      this.installStepFilter();
      this.installSchemasBridge();
    }
    const agents = this.ctx.get<{ list(): AgentLike[] }>("agents");
    for (const agent of agents?.list() ?? []) this.install(agent);

    this.ctx.on("agent/created", (...args: unknown[]) => {
      const payload = asCreated(args[0]);
      if (payload) this.install(payload.agent);
    });
    this.ctx.on("agent/disposed", (...args: unknown[]) => {
      const payload = asCreated(args[0]);
      if (payload) this.uninstall(payload.agent);
    });
    this.ctx.on("tools/change", () => {
      this.offeredByLoaderCache = undefined;
      this.queueBaselineRefresh();
    });
    this.ctx.on("agent/pre-step", (...args: unknown[]) => this.onPreStep(args[0], args[1]));
    // Compaction is not a step: `tools.resolve()` runs before `agent/pre-step`,
    // so the first request after `/compact` would otherwise be built from the
    // pre-compaction tool set. Narrowing the moment `compaction/end` lands puts
    // the new set in place before the next resolve.
    this.ctx.on("session/event", (...args: unknown[]) => this.onSessionEvent(args[0], args[1]));
  }

  update(next: ToolManagerSettings): void {
    this.settings = next;
    // Registering or dropping the discovery tool changes the inherited surface,
    // so every live baseline has to be re-snapshotted before the next step.
    const mcpChanged = this.syncMcpTools();
    for (const state of this.states.values()) {
      // Groups can be edited at any time, so the exposure set is re-derived on
      // every update instead of being trusted from the previous policy:
      //  - group mode stores group names, and a renamed or deleted group must go;
      //  - mcp mode stores nothing today, but the set is cleared so a switch back
      //    to group mode never inherits stale names from an earlier policy.
      // A new `keepAfterCompaction` limit deliberately does not close anything
      // here: it is read at the next completed compaction, and by the restore
      // replay, so lowering it never yanks an answer out of an open turn.
      const policy = this.policy(state.agent);
      if (isMcpMode(policy)) {
        state.exposures.clear();
        continue;
      }
      const known = new Set(
        resolveOnDemandGroups(policy, state.baseline).map((group) => group.name.toLowerCase()),
      );
      for (const name of [...state.exposures]) {
        if (!known.has(name.toLowerCase())) state.exposures.delete(name);
      }
    }
    if (mcpChanged) this.refreshAllBaselines();
    for (const state of this.states.values()) this.reconcile(state);
  }

  private install(agent: AgentLike): void {
    if (this.states.has(agent)) return;
    // The probe Agent only exists to read a preset's full composed tool
    // surface for the settings catalog; it never runs a model turn. It must
    // not receive this preset's restrict() or guard, or the probe would only
    // see its own restricted view and silently lose every include() tool
    // (dsh-browser-cdp registers its bcdp_* tools that way).
    if (agent.id === TOOL_MANAGER_PROBE_SESSION_ID) return;
    if (!agent.ctx.get("tools")) return;

    const baselineSchemas = this.inheritedSchemas(agent);
    const baseline = baselineSchemas.map((schema) => schema.name);
    const policy = this.policy(agent);
    const exposures = new Set<string>();
    if (!isMcpMode(policy)) {
      const groups = resolveOnDemandGroups(policy, baseline);
      const restored = restoredExposureNames(agent.session, {
        groups,
        keepAfterCompaction: policy.keepAfterCompaction,
      });
      for (const name of restored) {
        const group = findGroup(groups, name);
        if (group) exposures.add(group.name);
      }
    }
    const state: AgentState = {
      agent,
      baseline,
      baselineSchemas,
      exposures,
      exposureScanSeq: agent.session?.seq ?? 0,
    };
    this.states.set(agent, state);
    this.observe(state);
    this.installLocalPolicy(state);
    this.reconcile(state);
  }

  private uninstall(agent: AgentLike): void {
    const state = this.states.get(agent);
    if (!state) return;
    this.states.delete(agent);
    this.mutating = true;
    try {
      state.restriction?.();
      state.guard?.();
      state.assemblyFilter?.();
    } finally {
      this.mutating = false;
    }
  }

  private presetId(agent: AgentLike): string | undefined {
    const presets = resolvePresets(this.presets);
    if (presets !== undefined) {
      this.retain(presets);
      this.repairs.observe(presets);
      const live = presets.composedPreset(agent.ctx);
      if (live !== undefined) {
        const state = this.states.get(agent);
        if (state) state.preset = live;
        return live;
      }
      // DSH binds a Session's preset composition when its Agent is created, and
      // `dsh-scope` refuses to re-link a key that already has a parent. A
      // reloaded registry therefore cannot answer for Agents composed by the
      // instance it replaced; the Session log still names the preset those
      // Sessions run, and their policy has to keep applying to it.
      const declared = this.declaredPreset(presets, agent);
      if (declared !== undefined) {
        const state = this.states.get(agent);
        if (state) state.preset = declared;
        return declared;
      }
    }
    // No live instance at all: keep the preset this Agent was last seen on
    // rather than dropping its policy.
    return this.states.get(agent)?.preset;
  }

  /** The preset a Session runs, per the Session log, when the live registry has no binding. */
  private declaredPreset(presets: AgentPresetsLike, agent: AgentLike): string | undefined {
    return presetForAgent(presets, agent);
  }

  /** Whether the live registry lost this Agent's preset binding to a reload. */
  private lostBinding(state: AgentState): boolean {
    const presets = resolvePresets(this.presets);
    if (presets === undefined) return false;
    if (presets.composedPreset(state.agent.ctx) !== undefined) return false;
    // The Session projection belongs to the instance that was replaced and is
    // rebuilt lazily, so on the first step after a reload it can still be empty.
    // The binding the Agent lost names the preset either way.
    return this.declaredPreset(presets, state.agent) !== undefined
      || state.preset !== undefined
      || this.repairs.boundPreset(state.agent) !== undefined;
  }

  /**
   * Drop observations taken through a registry instance DSH has replaced.
   *
   * A preset id identifies a composition of ONE registry instance. After a
   * reload the same id is a different composition, so schemas observed under
   * the retired instance would describe tools no live preset owns.
   */
  private retain(presets: AgentPresetsLike): void {
    if (sameService(this.presetsInstance, presets)) return;
    this.presetsInstance = presets;
    this.observedSchemas.clear();
    this.offeredByLoaderCache = undefined;
  }

  private policy(agent: AgentLike): PresetToolPolicy {
    return policyFor(this.settings, this.presetId(agent));
  }

  private stateForScope(scope: unknown): AgentState | undefined {
    if (scope === null || typeof scope !== "object") return undefined;
    return this.states.get(scope as AgentLike);
  }

  /** Adopt tools that landed after this Agent's baseline snapshot. */
  private compatBeforeRead(scope: unknown): void {
    const state = this.stateForScope(scope);
    if (state === undefined) return;
    try {
      this.syncBaseline(state);
    } catch {
      // A refresh must never break a step; the guard still enforces the policy.
    }
  }

  /**
   * Names the compatibility layer must remove from model-facing declarations.
   *
   * Group mode hides explicit disables, closed groups and still-folded
   * on-demand groups. MCP mode additionally keeps every on-demand group member
   * out of the declaration list while leaving those names dispatchable.
   */
  private compatDeclarationHidden(scope: unknown): ReadonlySet<string> | undefined {
    const state = this.stateForScope(scope);
    if (state === undefined) return undefined;
    const policy = this.policy(state.agent);
    const hidden = new Set(denyNames(policy, state.baseline, state.exposures));
    if (isMcpMode(policy)) {
      for (const name of mcpGroupedNames(policy, state.baseline)) hidden.add(name);
    }
    for (const name of this.deniedLoaderOfferedNames(state, policy, "declaration")) {
      hidden.add(name);
    }
    return hidden;
  }

  /** Names the compatibility layer must remove from callable/program bindings. */
  private compatCallHidden(scope: unknown): ReadonlySet<string> | undefined {
    const state = this.stateForScope(scope);
    if (state === undefined) return undefined;
    const policy = this.policy(state.agent);
    const hidden = new Set(isMcpMode(policy)
      ? mcpDenyNames(policy, state.baseline)
      : denyNames(policy, state.baseline, state.exposures));
    for (const name of this.deniedLoaderOfferedNames(state, policy, "call")) {
      hidden.add(name);
    }
    return hidden;
  }

  /** MCP mode only: grouped names stay callable after a direct model call. */
  private compatDispatchAllowed(agent: unknown, name: string): boolean {
    const state = this.stateForScope(agent);
    if (state === undefined) return false;
    const policy = this.policy(state.agent);
    if (!isMcpMode(policy)) return false;
    if (mcpDenyNames(policy, state.baseline).includes(name)) return false;
    return !this.deniedLoaderOfferedNames(state, policy, "call").has(name);
  }

  /** Cached map from official `load_tools` public name to the tools it offers. */
  private offeredByLoader(): ReadonlyMap<string, ReadonlySet<string>> {
    if (this.offeredByLoaderCache !== undefined) return this.offeredByLoaderCache;
    const byLoader = new Map<string, ReadonlySet<string>>();
    // Publish the placeholder before reading definitions: collectDefinitionSources
    // may fall back to the patched getAll(), whose declaration filter calls back
    // into offeredByLoader(). Without the placeholder that is unbounded recursion.
    this.offeredByLoaderCache = byLoader;
    try {
      const sources = collectDefinitionSources(this.hostTools(), undefined);
      for (const state of this.states.values()) {
        const scopedTools = state.agent.ctx.get<ToolRuntimeLike>("tools");
        if (scopedTools) sources.push(...collectDefinitionSources(scopedTools, state.agent));
      }
      for (const [loaderName, offered] of inspectOfficialOnDemand(sources).offeredByLoader) {
        byLoader.set(loaderName, offered);
      }
      return byLoader;
    } catch (error) {
      if (this.offeredByLoaderCache === byLoader) this.offeredByLoaderCache = undefined;
      throw error;
    }
  }

  /**
   * Public tool names offered by official `load_tools` loaders that are
   * currently hidden/denied by policy, so those loaded tools hide together.
   *
   * Official `load_tools` keeps loaded tools registered in a scope keyed to the
   * Agent (`createScope(this.ctx, agent)`), which `restrict()` exempts and which
   * is never in `state.baseline`. When `load_tools` itself is hidden (group
   * closed — including a `keepAfterCompaction` reset — group `off`, or loader
   * disabled), leaving its previously loaded tools declared strands them outside
   * their loader. Following `load_tools`'s own policy visibility (declaration
   * visibility for `kind: "declaration"`, call deny set for `kind: "call"`) hides
   * them via `declarationHidden` / `filterStepToolSet` / `guard` while keeping
   * them out of `baseline` and the management catalog. Opening the loader's group
   * clears this set, so already-loaded tools and `load_tools` return together.
   */
  private deniedLoaderOfferedNames(
    state: AgentState,
    policy: PresetToolPolicy,
    kind: "declaration" | "call",
  ): Set<string> {
    const result = new Set<string>();
    const byLoader = this.offeredByLoader();
    if (byLoader.size === 0) return result;

    let loaderHidden: ReadonlySet<string>;
    if (isMcpMode(policy)) {
      loaderHidden = kind === "declaration"
        ? new Set([
            ...mcpDenyNames(policy, state.baseline),
            ...mcpGroupedNames(policy, state.baseline),
          ])
        : new Set(mcpDenyNames(policy, state.baseline));
    } else {
      loaderHidden = new Set(denyNames(policy, state.baseline, state.exposures));
    }
    for (const [loaderName, offered] of byLoader) {
      if (!loaderHidden.has(loaderName)) continue;
      for (const name of offered) result.add(name);
    }
    return result;
  }

  private hostTools(): ToolRuntimeLike | undefined {
    return this.ctx.get<ToolRuntimeLike>("tools");
  }

  private inheritedSchemas(agent: AgentLike): ToolSchemaLike[] {
    const scopedTools = agent.ctx.get<ToolRuntimeLike>("tools");
    if (!scopedTools) return [];
    const schemas = scopedTools.schemas(agent);
    // Tools offered by an official on-demand `load_tools` belong to that loader,
    // not to tool-manager: keep them out of baseline (and therefore out of group
    // matching, `denyNames`, `guard`, `tool_list` and `tool_find`) both before
    // and after an Agent loads them. The loader tool itself stays in baseline.
    const sources: Array<readonly ToolDefinitionLike[]> = collectDefinitionSources(scopedTools, agent);
    const hostTools = this.hostTools();
    if (hostTools && hostTools !== scopedTools) {
      sources.push(...collectDefinitionSources(hostTools, undefined));
    }
    const offered = inspectOfficialOnDemand(sources).offeredToolNames;
    if (offered.size === 0) return schemas;
    return schemas.filter((schema) => !offered.has(schema.name));
  }

  private observe(state: AgentState): void {
    const presetId = this.presetId(state.agent);
    if (!presetId || state.agent.id === TOOL_MANAGER_PROBE_SESSION_ID) return;
    this.observeSchemas(presetId, state.baselineSchemas);
  }

  observeSchemas(presetId: string, schemasToAdd: readonly ToolSchemaLike[]): void {
    let schemas = this.observedSchemas.get(presetId);
    if (!schemas) {
      schemas = new Map();
      this.observedSchemas.set(presetId, schemas);
    }
    for (const schema of schemasToAdd) schemas.set(schema.name, schema);
  }

  observedSchemasFor(presetId: string, options: ObservedSchemaOptions = {}): ObservedToolSchema[] {
    const merged = new Map<string, ObservedToolSchema>();
    for (const schema of this.observedSchemas.get(presetId)?.values() ?? []) {
      merged.set(schema.name, schema);
    }
    // A fresh Session's baseline may have been read before its per-Agent
    // plugins registered their tools (tool-manager listens to agent/created
    // before some of them). Merge the live baseline as a fallback so those
    // tools still reach the settings catalog. The live baseline wins over the
    // historical observation for the same name.
    const presets = resolvePresets(this.presets);
    const agents = this.ctx.get<{ list(): AgentLike[] }>("agents")?.list() ?? [];
    for (const agent of agents) {
      if (agent.id === TOOL_MANAGER_PROBE_SESSION_ID) continue;
      let composed: string | undefined;
      try {
        composed = presets?.composedPreset(agent.ctx);
      } catch {
        composed = undefined;
      }
      if (composed !== presetId) continue;
      const state = this.states.get(agent);
      if (!state) continue;
      try {
        this.syncBaseline(state);
      } catch {
        // best effort: a stale baseline is still better than no catalog
      }
      for (const schema of state.baselineSchemas) merged.set(schema.name, schema);
    }
    const beforeInventory = new Set(merged.keys());
    if (options.hostInventory !== false) {
      // The settings catalog describes the tool inventory that CAN be configured,
      // not the subset one session currently lets through. 0.3 plugins such as
      // dsh-browser-cdp put their tools into an AgentToolRegistry: its scoped
      // read is the per-Agent `added` set and shrinks when a setting such as
      // `toolInjection` flips to `lazy`. Its unscoped read is still the complete
      // registered inventory, so merge that inventory into the catalog as well.
      // Otherwise toggling lazy/always makes the setting page lose every tool
      // that is temporarily not injected (and it cannot be grouped back).
      const hostTools = this.ctx.get<ToolRuntimeLike>("tools");
      try {
        for (const schema of hostTools?.schemas() ?? []) merged.set(schema.name, schema);
      } catch {
        // Fall through to the name-only inventory below.
      }
      try {
        // The unscoped read needs a deployment root on some Hosts. `names()` is
        // the root-independent inventory (registrations plus every inclusion's
        // unscoped entries), so use its names as a schema-less fallback: the
        // page only needs names to keep a group from resolving to zero members.
        const names = (hostTools as unknown as {
          names?: (scope?: unknown) => { known?: Iterable<string> };
        })?.names?.(undefined)?.known;
        for (const name of names ?? []) {
          if (typeof name === "string" && !merged.has(name)) {
            merged.set(name, { name, description: "", parameters: {} });
          }
        }
      } catch {
        // A Host whose inventory is unavailable keeps the observation-only catalog.
      }
    }
    // Names that entered only from the unscoped host inventory were never
    // returned by a scope-resolved read: a plugin adds them to an Agent on its
    // own cue (dsh-tool-agent-team's per-Agent added set, ds-harness-remote's
    // include closure). They are the plugin's on-demand tools, not resident.
    for (const name of merged.keys()) {
      if (beforeInventory.has(name)) continue;
      merged.set(name, { ...merged.get(name)!, pluginOnDemand: true });
    }
    const mergedValues = [...merged.values()];
    const onDemandOffered = officialOnDemandOfferedNames(this.hostTools());
    return onDemandOffered.size === 0
      ? mergedValues
      : mergedValues.filter((schema) => !onDemandOffered.has(schema.name));
  }

  private installLocalPolicy(state: AgentState): void {
    const scopedTools = state.agent.ctx.get<ToolRuntimeLike>("tools");
    state.guard = scopedTools?.guard?.((execution) => {
      const policy = this.policy(state.agent);
      const hidden = denyNames(policy, state.baseline, state.exposures);
      if (!hidden.includes(execution.name)) {
        const offeredDenied = this.deniedLoaderOfferedNames(state, policy, "call");
        if (!offeredDenied.has(execution.name)) return undefined;
        let ownerLoader: string | undefined;
        for (const [loaderName, offered] of this.offeredByLoader()) {
          if (offered.has(execution.name)) {
            ownerLoader = loaderName;
            break;
          }
        }
        const loaderGroup = ownerLoader !== undefined
          ? groupForTool(policy, state.baseline, ownerLoader)
          : undefined;
        if (loaderGroup?.loading === "ondemand") {
          return `tool ${JSON.stringify(execution.name)} is managed by ${ownerLoader}, which is hidden inside on-demand group ${JSON.stringify(loaderGroup.name)}; call ${DISCOVERY_TOOL_NAME} with ${JSON.stringify({ group: loaderGroup.name })} to open that group first`;
        }
        return `tool ${JSON.stringify(execution.name)} is managed by ${ownerLoader ?? "an on-demand loader"} which is currently unavailable or disabled under the tool-manager policy`;
      }
      if (policy.disabled.includes(execution.name)) {
        return `tool ${JSON.stringify(execution.name)} is disabled by the tool-manager policy for this Agent preset`;
      }
      const group = groupForTool(policy, state.baseline, execution.name);
      if (group?.loading === "off") {
        return `tool ${JSON.stringify(execution.name)} belongs to group ${JSON.stringify(group.name)} which is off`;
      }
      if (group?.disabled.includes(execution.name)) {
        return `tool ${JSON.stringify(execution.name)} is disabled inside group ${JSON.stringify(group.name)}`;
      }
      if (group && group.loading === "ondemand") {
        const open = new Set([...state.exposures].map((name) => name.toLowerCase()));
        if (!open.has(group.name.toLowerCase())) {
          return `tool ${JSON.stringify(execution.name)} belongs to on-demand group ${JSON.stringify(group.name)} which is not open; call ${DISCOVERY_TOOL_NAME} with ${JSON.stringify({ group: group.name })} first`;
        }
      }
      return `tool ${JSON.stringify(execution.name)} is unavailable under the tool-manager policy for this Agent preset`;
    });
    state.assemblyFilter = state.agent.ctx.on("system-prompt/assemble", async (...args: unknown[]) => {
      const next = args.at(-1);
      if (typeof next !== "function") return args[0];
      const assembly = await (next as () => Promise<unknown>)();
      if (!isPromptPresentation(assembly)) return assembly;
      const policy = this.policy(state.agent);
      const hidden = new Set(denyNames(policy, state.baseline, state.exposures));
      for (const name of this.deniedLoaderOfferedNames(state, policy, "declaration")) {
        hidden.add(name);
      }
      const folded = foldedGroups(policy, state.exposures);
      if (hidden.size === 0 && folded.length === 0 && policy.disabled.length === 0) return assembly;
      // DSH < 0.2.2: the waterfall receives a PromptAssembly and the returned
      // tool list is authoritative, so hiding declarations here works.
      // DSH >= 0.2.2: it receives a PromptPresentation (sections/contexts/
      // variables) and the provider's declarations are re-attached AFTER the
      // waterfall. 0.3.x hides declarations at the root registry instead; only
      // section text can be changed here. Omitting a section no longer retires
      // it (the admission fold keeps the last committed text), so hidden
      // sections are emptied rather than dropped.
      if (Array.isArray(assembly.tools) || this.registryCompat) {
        this.declarationFiltering = true;
      } else {
        this.declarationFiltering = false;
        this.warnUnrestrictable();
      }
      const hideSection = (section: { name: string; [key: string]: unknown }): boolean => sectionHidden(
        section as PromptSectionLike,
        state.baseline,
        policy,
        folded,
        hidden,
        this.affinity,
      );
      const sections = this.registryCompat
        ? assembly.sections.map((section) => (hideSection(section) ? { ...section, text: "" } : section))
        : assembly.sections.filter((section) => !hideSection(section));
      const filtered: PromptPresentationLike = { ...assembly, sections };
      if (Array.isArray(assembly.tools)) {
        filtered.tools = assembly.tools.filter((schema) => !hidden.has(schema.name));
      }
      return filtered;
    }) as (() => void) | undefined;
  }

  private queueBaselineRefresh(): void {
    if (this.mutating || this.refreshQueued) return;
    this.refreshQueued = true;
    // Tool registry changes can be emitted before asynchronous scoped plugin
    // disposal/installation has settled (notably model-selectable subagent
    // tools during Preset recomposition). Refresh on the next event-loop turn
    // so the baseline is never snapshotted from that transient gap.
    setImmediate(() => {
      this.refreshQueued = false;
      this.refreshAllBaselines();
    });
  }

  private refreshAllBaselines(): void {
    this.mutating = true;
    try {
      // A `tools/change` refresh is the settled account of what this Host
      // currently offers. Drop the historical observation cache here: unlike
      // `syncBaseline`'s growth-only check, this path may adopt a shrink (a
      // plugin was disabled/unloaded), and keeping its old schemas would leave
      // vanished tools in the settings catalog forever.
      this.observedSchemas.clear();
      for (const state of this.states.values()) {
        state.restriction?.();
        state.restriction = undefined;
        const nextSchemas = this.inheritedSchemas(state.agent);
        const next = nextSchemas.map((schema) => schema.name);
        state.baselineSchemas = nextSchemas;
        if (!sameNames(state.baseline, next)) state.baseline = next;
        this.observe(state);
      }
    } finally {
      this.mutating = false;
    }
    for (const state of this.states.values()) this.reconcile(state);
  }

  /**
   * Adopt names the live inherited surface gained since the snapshot.
   *
   * The baseline is a snapshot, and a snapshot can miss a registration that
   * lands outside a `tools/change` edge: a plugin installed while the runtime
   * was still starting, a standing Preset re-mounting, or a composition reload
   * that re-registers tools without emitting a change. A stale baseline makes a
   * saved on-demand group resolve to zero tools, so the group silently drops
   * out of the catalog and its tools stay visible — the "the group only works
   * after restarting DSH" report. One live `schemas(agent)` read per step is a
   * map walk and keeps the policy, the catalog and the step on one tool set.
   *
   * The visible surface is read first: this Agent's own restriction only ever
   * removes names, so a name it shows that the snapshot lacks is proof of a new
   * registration. Only then is the restriction lifted for a full read — adopting
   * the restricted view would drop every grouped tool from the snapshot and
   * `reconcile()` would then un-hide them. A surface that merely shrank can be
   * the transient gap of a composition swap, which the debounced `tools/change`
   * refresh in `refreshAllBaselines()` settles.
   * @param state - the Agent whose baseline may have drifted.
   * @returns whether the baseline changed.
   */
  private syncBaseline(state: AgentState): boolean {
    // A tool definition's description getter may read the tool surface while
    // schemas() projects it (e.g. dsh-gitbash-shell's bash tool). That read
    // enters the getAll() compatibility wrapper -> beforeRead -> syncBaseline
    // again. Let the outer call finish the projection; a re-entrant call
    // must be a no-op or the two frames recurse without bound (issue #20).
    if (this.syncingBaselines.has(state)) return false;
    this.syncingBaselines.add(state);
    try {
      return this.syncBaselineInner(state);
    } finally {
      this.syncingBaselines.delete(state);
    }
  }

  private syncBaselineInner(state: AgentState): boolean {
    const scopedTools = state.agent.ctx.get<ToolRuntimeLike>("tools");
    // A missing service is a reload window, not an empty tool set.
    if (!scopedTools) return false;
    let nextSchemas: ToolSchemaLike[];
    try {
      const known = new Set(state.baseline);
      if (this.inheritedSchemas(state.agent).every((schema) => known.has(schema.name))) return false;
      this.mutating = true;
      try {
        state.restriction?.();
        state.restriction = undefined;
        nextSchemas = this.inheritedSchemas(state.agent);
      } finally {
        this.mutating = false;
      }
    } catch {
      // A refresh must never break the step; the guard still enforces the policy.
      return false;
    }
    state.baseline = nextSchemas.map((schema) => schema.name);
    state.baselineSchemas = nextSchemas;
    this.observe(state);
    this.reconcile(state);
    return true;
  }

  /** Refresh the baseline of the Agent a `tools.resolve()` call belongs to. */
  private syncStepBaseline(context: unknown): void {
    try {
      const agent = asCreated(context)?.agent;
      if (!agent) return;
      const state = this.states.get(agent);
      if (!state) return;
      this.syncBaseline(state);
    } catch {
      // A refresh must never break the step; the guard still enforces the policy.
    }
  }

  private openGroup(agent: AgentLike, requestedGroup: string | undefined): ToolListResult {
    const state = this.states.get(agent);
    if (!state) throw new Error("tool manager is not attached to this Agent");
    // `tool_list` is the last chance to see a group whose tools appeared after
    // this Agent's snapshot; resolve it against the live surface, not the old one.
    this.syncBaseline(state);
    const groups = resolveOnDemandGroups(this.policy(agent), state.baseline);
    const known = groups.map((item) => item.name).join(", ") || "(none)";
    if (requestedGroup === undefined || requestedGroup.trim() === "") {
      throw new Error(`group is required; known groups: ${known}`);
    }
    const group = findGroup(groups, requestedGroup);
    if (!group) {
      throw new Error(`unknown tool group ${JSON.stringify(requestedGroup)}; known groups: ${known}`);
    }
    state.exposures.add(group.name);
    this.reconcile(state);
    return {
      name: group.name,
      ...(group.description ? { description: group.description } : {}),
      tools: group.tools,
    };
  }

  /**
   * React to one Session event.
   *
   * Only a completed compaction matters here, and only to get ahead of the
   * tool-set resolution that always runs before `agent/pre-step`. The pre-step
   * call still applies the policy (and publishes the reset catalog), so a lost
   * event cannot strand the state; the cursor makes the second call idle.
   * @param session - the Session that appended the event.
   * @param event - the appended event.
   */
  private onSessionEvent(session: unknown, event: unknown): void {
    if (asRecord(event)?.type !== "compaction/end") return;
    if (asRecord(asRecord(event)?.data)?.error !== undefined) return;
    const state = this.stateForSession(session);
    if (state) this.applyCompactionPolicy(state);
  }

  /** The live state whose Agent owns one Session. */
  private stateForSession(session: unknown): AgentState | undefined {
    const record = asRecord(session);
    const id = typeof record?.id === "string" ? record.id : undefined;
    for (const state of this.states.values()) {
      if (state.agent.session === session) return state;
      if (id !== undefined && state.agent.id === id) return state;
    }
    return undefined;
  }

  /**
   * Apply the compaction policy for the Agent a `tools.resolve()` call belongs
   * to, before the host snapshots that step's tool set.
   * @param context - the scope passed to `tools.resolve()`.
   */
  private applyCompactionPolicyFor(context: unknown): void {
    const agent = asCreated(context)?.agent;
    if (!agent) return;
    const state = this.states.get(agent);
    if (state) this.applyCompactionPolicy(state);
  }

  /**
   * Re-derive the opened groups once a compaction has landed.
   *
   * Compaction rewrites the model-visible surface, so the `tool_list` results
   * that justified older openings may no longer be in the transcript the model
   * reads. When the Preset asks for a limit, keeping every group ever opened
   * would spend context on tools the compacted history no longer mentions; the
   * groups touched since the previous compaction stay open and the rest fall
   * back to on-demand, where `tool_list` can reopen them.
   *
   * The new set comes from replaying the whole log, not from patching the live
   * one, so a prune and the restore after a restart always agree. Only events
   * appended since the last scan are walked to find the trigger, and a full
   * replay then runs once per completed compaction.
   * @param state - the Agent whose exposure set may need narrowing.
   */
  private applyCompactionPolicy(state: AgentState): void {
    const session = state.agent.session;
    if (!session) return;
    const policy = this.policy(state.agent);
    if (isMcpMode(policy)) {
      state.exposureScanSeq = session.seq;
      return;
    }
    let compacted = false;
    for (let seq = Math.min(state.exposureScanSeq, session.seq); seq < session.seq; seq += 1) {
      const event = session.eventAt(seq);
      if (event?.type !== "compaction/end") continue;
      // A failed attempt closes its bracket with the failure; the transcript was
      // not replaced, so nothing was forgotten and nothing may be closed.
      if (asRecord(event.data)?.error !== undefined) continue;
      compacted = true;
      break;
    }
    state.exposureScanSeq = session.seq;
    const limit = policy.keepAfterCompaction;
    if (!compacted || limit === undefined) return;
    const groups = resolveOnDemandGroups(policy, state.baseline);
    const folded = restoredExposureNames(session, { groups, keepAfterCompaction: limit });
    const next = new Set<string>();
    for (const name of folded) {
      const group = findGroup(groups, name);
      if (group) next.add(group.name);
    }
    const closed = [...state.exposures].filter((name) => !next.has(name));
    state.exposures.clear();
    for (const name of next) state.exposures.add(name);
    if (closed.length === 0) return;
    // The catalog itself did not change, but the model must know that reopened
    // names were reset rather than remembered as still available.
    state.catalogReset = true;
    this.reconcile(state);
  }

  private async onPreStep(payload: unknown, next: unknown): Promise<unknown> {
    const decision = typeof next === "function"
      ? await (next as () => Promise<unknown>)()
      : payload;
    if (!isEnterDecision(decision)) return decision;
    const agent = asCreated(payload)?.agent;
    if (!agent) return decision;
    if (!this.states.has(agent)) this.install(agent);
    const state = this.states.get(agent);
    if (!state) return decision;
    await this.healBinding(state);
    // Nothing is appended to the step: a lost tool set is the reader's problem
    // to act on, and the reader is reached through the notice banner instead of
    // through the transcript.
    this.reportLostBinding(state);
    // Refresh before the catalog decision: a tool registered after this Agent's
    // snapshot would otherwise leave its on-demand group empty here, and the
    // model would never learn the group exists.
    this.syncBaseline(state);
    // Also before the catalog decision, so a reset can be explained in the very
    // message that republishes the catalog.
    this.applyCompactionPolicy(state);
    const policy = this.policy(agent);
    if (isMcpMode(policy)) {
      return applyMcpNoticeDecision(decision, {
        mode: "mcp",
        groups: mcpGroups(policy, state.baseline).map((group) => ({
          name: group.name,
          ...(group.description ? { description: group.description } : {}),
        })),
      }, mcpNoticeHistory(agent));
    }
    const groups = resolveOnDemandGroups(policy, state.baseline);
    const history = catalogHistory(agent);
    if (state.catalogReset) {
      history.reset = true;
      state.catalogReset = false;
    }
    const withCatalog = applyCatalogDecision(
      decision,
      catalogEntriesFromGroups(groups),
      history,
    );
    // A Session that used to run mcp mode keeps that notice in its history; the
    // group catalog alone would not contradict it.
    return applyMcpNoticeDecision(
      withCatalog,
      { mode: "groups" },
      mcpNoticeHistory(agent),
    );
  }

  /**
   * Re-attach this Session to a registry instance that replaced its own.
   *
   * A registry reload disposes the standing composition the Agent's scope
   * points at, so the Session silently drops to root-bundle tools. Re-linking
   * the Agent's ancestry to the live instance's revision restores them before
   * this step resolves its tool set, which is the only point where it can
   * happen without rebuilding the Agent (and therefore without a restart).
   * @param state - the Agent whose preset binding may have been retired.
   */
  /** What the registry re-attach can see, for the diagnostic endpoint. */
  repairDiagnostics(): RepairDiagnostics & { agents: RepairAgentDiagnostics[] } {
    const presets = resolvePresets(this.presets);
    if (presets !== undefined) this.repairs.observe(presets);
    return { ...this.repairs.diagnostics(), agents: this.diagnoseAgents(presets) };
  }

  /** One row per live Agent: what it resolves now, and what it should resolve. */
  private diagnoseAgents(presets: AgentPresetsLike | undefined): RepairAgentDiagnostics[] {
    const agents = this.ctx.get<{ list(): AgentLike[] }>("agents");
    const rows: RepairAgentDiagnostics[] = [];
    for (const agent of agents?.list() ?? []) {
      const state = this.states.get(agent);
      let composed: string | undefined;
      let declared: string | undefined;
      try {
        composed = presets?.composedPreset(agent.ctx);
      } catch {
        composed = undefined;
      }
      if (presets !== undefined) declared = this.declaredPreset(presets, agent);
      rows.push({
        ...(agent.id === undefined ? {} : { id: agent.id }),
        ...(composed === undefined ? {} : { composed }),
        ...(declared === undefined ? {} : { declared }),
        ...(state?.preset === undefined ? {} : { preset: state.preset }),
        ...(state === undefined ? {} : { baseline: state.baseline.length }),
      });
    }
    return rows;
  }

  private async healBinding(state: AgentState): Promise<void> {
    const presets = resolvePresets(this.presets);
    if (presets === undefined) return;
    this.repairs.observe(presets);
    if (presets.composedPreset(state.agent.ctx) !== undefined) return;
    const presetId = this.declaredPreset(presets, state.agent) ?? state.preset ?? this.repairs.boundPreset(state.agent);
    let repaired = false;
    for (let attempt = 0; attempt < RELINK_ATTEMPTS && !repaired; attempt += 1) {
      try {
        repaired = await withTimeout(this.repairs.relink(state.agent, presetId), RELINK_TIMEOUT_MS);
      } catch (error) {
        // A replacement instance registers its definitions asynchronously, so the
        // first attempt after a reload can miss the preset. Give it a moment and
        // try again in this same step, so the tool set never has to disappear.
        const transient = /not-found|not ready|not registered/i.test(errorMessage(error));
        if (transient && attempt + 1 < RELINK_ATTEMPTS) {
          await sleep(RELINK_RETRY_MS);
          continue;
        }
        // Retry on later steps too, but say so once: a warning per step would
        // bury the log.
        const key = `${state.agent.id ?? "?"}|${presetId}`;
        if (!this.healFailures.has(key)) {
          this.healFailures.add(key);
          this.warn(
            `tool-manager: could not re-attach Session ${state.agent.id ?? "<unknown>"} to preset ${JSON.stringify(presetId)}: ${errorMessage(error)}`,
          );
        }
        return;
      }
    }
    if (!repaired) return;
    const restored = presetId ?? this.repairs.boundPreset(state.agent);
    if (restored !== undefined) state.preset = restored;
    state.bindingNotice = undefined;
    this.healFailures.delete(`${state.agent.id ?? "?"}|${presetId}`);
    this.onBindingHealed?.(state.agent.id, restored);
    this.warn(
      `tool-manager: re-attached Session ${state.agent.id ?? "<unknown>"} to preset ${JSON.stringify(presetId)} after the agent preset registry was reloaded`,
    );
    // The Session's tool set just grew back: re-snapshot it so policy, groups
    // and the on-demand catalog describe the restored composition.
    this.refreshAllBaselines();
  }

  /**
   * Tell the person that a Session lost its tools and cannot get them back.
   *
   * `healBinding` runs first and is the preferred outcome; this is the residual
   * case (the handles died with the replaced instance, or the preset no longer
   * exists). Then only a rebuilt Agent helps, and the reader is the one who has
   * to act, so the notice goes to the banner — never into the transcript: a
   * model-side reminder cannot restore a tool set and is easy to miss.
   */
  private reportLostBinding(state: AgentState): void {
    if (state.bindingNotice === true) return;
    if (!this.lostBinding(state)) return;
    const presets = resolvePresets(this.presets);
    const presetId = (presets === undefined ? undefined : this.declaredPreset(presets, state.agent))
      ?? state.preset
      ?? this.repairs.boundPreset(state.agent);
    state.bindingNotice = true;
    const sessionId = state.agent.id;
    const messageKey = "会话「{session}」在 agent preset 注册表重载后丢失了 preset {preset} 提供的工具，插件没能自动重新挂载（旧注册表的绑定句柄已随实例销毁，或该 preset 已不存在）。需要重启 DSH（托盘图标 →「退出 DeepSeek Harness」→ 重新打开）才能恢复这些工具；切换会话无效。";
    const params = {
      session: sessionId ?? "—",
      preset: presetId ?? "—",
    };
    this.onUserNotice?.({
      kind: "failed",
      ...(sessionId === undefined ? {} : { sessionId }),
      ...(presetId === undefined ? {} : { presetId }),
      message: fillParams(messageKey, params),
      messageKey,
      params,
    });
  }

  /**
   * Register `tool_list` on the host/global tools layer, not per agent.
   *
   * PTC prompt assembly projects inherited (global + preset-standing) tools
   * into the SDK. A scope-local registration on `agent.ctx` is visible to
   * `schemas(agent)` after the fact, but is easy to lose at `agent/created`
   * and is the wrong layer for the generated SDK. `skill` works in PTC
   * because the preset standing scope inherits it; `tool_list` must do the
   * same. Presets without active (non-empty) on-demand groups hide it with `restrict()`.
   */
  private registerDiscovery(): void {
    const tools = this.hostTools();
    if (!tools) return;
    this.mutating = true;
    try {
      this.discoveryDisposer?.();
      this.discoveryDisposer = tools.register(this.discoveryDefinition());
    } catch (error) {
      this.discoveryDisposer = undefined;
      this.warn(`tool-manager failed to register ${DISCOVERY_TOOL_NAME}: ${errorMessage(error)}`);
    } finally {
      this.mutating = false;
    }
  }

  /**
   * Register or drop the MCP-style proxy pair.
   *
   * The pair only exists while at least one preset runs mcp mode: a groups-only
   * install must keep its inherited surface byte-for-byte unchanged. Returns
   * whether the registration state changed, so the caller can re-snapshot every
   * live baseline.
   */
  private syncMcpTools(): boolean {
    const needed = Object.values(this.settings.presets).some((policy) => isMcpMode(policy));
    if (needed === this.mcpRegistered) return false;
    const tools = this.hostTools();
    if (!tools) return false;
    this.mutating = true;
    try {
      if (!needed) {
        for (const dispose of this.mcpDisposers.splice(0)) dispose();
        this.mcpRegistered = false;
        return true;
      }
      const definitions = createMcpToolDefinitions({
        find: (agent, args) => this.mcpFind(agent, args),
      });
      const disposers: Array<() => void> = [];
      try {
        for (const definition of definitions) disposers.push(tools.register(definition));
      } catch (error) {
        for (const dispose of disposers.splice(0)) dispose();
        this.warn(
          `tool-manager failed to register ${MCP_FIND_TOOL_NAME}: ${errorMessage(error)}`,
        );
        return false;
      }
      this.mcpDisposers = disposers;
      this.mcpRegistered = true;
      return true;
    } finally {
      this.mutating = false;
    }
  }

  /**
   * Return every member of one on-demand group.
   *
   * Group-only on purpose: the catalog the model already reads lists each
   * group's name and description, so a second keyword path would only add a
   * slower way to reach the same tools.
   */
  private mcpFind(agent: AgentLike | undefined, args: unknown): McpGroupLookupResult {
    if (!agent) throw new Error(`${MCP_FIND_TOOL_NAME} requires a calling agent`);
    const state = this.states.get(agent);
    if (!state) throw new Error("tool manager is not attached to this Agent");
    // Same reason as tool_list: adopt tools that appeared after the snapshot.
    this.syncBaseline(state);
    const policy = this.policy(agent);
    const groups = mcpGroups(policy, state.baseline);
    const record = asRecord(args) ?? {};
    const requested = typeof record.group === "string" ? record.group.trim() : "";
    const known = groups.map((item) => item.name).join(", ") || "(none)";
    if (!requested) {
      throw new Error(`group is required; known groups: ${known}`);
    }
    const group = groups.find((item) => item.name.toLowerCase() === requested.toLowerCase());
    if (!group) {
      throw new Error(`unknown tool group ${JSON.stringify(requested)}; known groups: ${known}`);
    }
    const members = new Set(group.tools);
    return groupLookup(
      { name: group.name, ...(group.description ? { description: group.description } : {}) },
      state.baselineSchemas.filter((schema) => members.has(schema.name)),
    );
  }

  private discoveryDefinition(): unknown {    return {
      name: DISCOVERY_TOOL_NAME,
      description:
        "Open one on-demand tool group by exact name from this session's tool-group catalog. All tools in that group become available for the rest of this session.",
      parameters: {
        type: "object",
        properties: {
          group: {
            type: "string",
            description: "Exact group name from this session's tool-group catalog.",
          },
        },
        required: ["group"],
      },
      output: {
        schema: { type: "object", additionalProperties: true },
        render: (_args: unknown, value: unknown) => [
          { type: "text", text: JSON.stringify(value, null, 2) },
        ],
      },
      execute: async (
        args: { group?: string },
        exec?: { agent?: AgentLike },
      ) => {
        const agent = exec?.agent;
        if (!agent) throw new Error("tool_list requires a calling agent");
        return this.openGroup(agent, args.group);
      },
    };
  }

  /**
   * Hide the policy's names from every per-step tool set.
   *
   * DSH 0.2.2 builds each step's admitted set from `tools.resolve()`, then
   * derives the model-facing declarations, the PTC bindings, and execution
   * lookup from it. Unlike `restrict()`, that set is NOT exempting the Agent's
   * own registrations, so this is the only seam able to hide a tool another
   * plugin registered into `agent.ctx` — the exact behaviour the prompt
   * waterfall provided before 0.2.2.
   *
   * The seam is a method on the shared `ToolsService` prototype, so one patch
   * covers the host service and every Agent-scoped derivation of it. Every
   * failure path returns the untouched set: a wrong guess here must degrade to
   * "visible but still blocked by the guard", never to a broken step.
   */
  private installStepFilter(): void {
    const tools = this.hostTools();
    if (!tools) return;
    const owner = methodOwner(tools, "resolve");
    if (!owner) return;
    const current = owner.resolve;
    if (typeof current !== "function") return;
    if ((current as PatchedMethod)[STEP_FILTER_MARK]) {
      this.stepFilter = "installed";
      return;
    }
    const runtime = this;
    const patched = (async function (this: unknown, ...args: unknown[]): Promise<unknown> {
      // Before the host resolves the set: a tool registered after this Agent's
      // snapshot must join its on-demand group now, or the group stays empty and
      // the tool stays admitted for this step. A compaction that landed since
      // the last step narrows the opened groups in the same window.
      runtime.applyCompactionPolicyFor(args[0]);
      runtime.syncStepBaseline(args[0]);
      const set = await (current as (...inputs: unknown[]) => Promise<unknown>).apply(this, args);
      return runtime.filterStepToolSet(args[0], set);
    }) as PatchedMethod;
    patched[STEP_FILTER_MARK] = true;
    try {
      owner.resolve = patched;
      this.restoreStepFilter = () => {
        owner.resolve = current;
      };
      this.stepFilter = "installed";
    } catch (error) {
      this.stepFilter = "failed";
      this.warn(
        `tool-manager could not filter the per-step tool set (${errorMessage(error)}); tools registered in the Agent's own scope stay visible to the model`,
      );
    }
  }

  /**
   * Give a PTC program a binding for every reachable tool, not just the declared
   * ones.
   *
   * PTC instantiates each program's `tools` namespace from
   * `tools.schemas(agent, toolSet)`, while the SDK text it shows the model comes
   * from `tools.definitions(agent, toolSet)`. Both walk the same step view, so a
   * grouped tool has no binding and `await tools.name()` dies as a TypeError
   * before the guarded pipeline ever sees it. Answering `schemas()` from the
   * projected set's second face splits the two: the SDK keeps the always-on
   * roster, and every grouped tool keeps a binding validated against its real
   * schema and logged under its real name.
   *
   * Native tool calling does not read `schemas()` for dispatch — it resolves
   * through `tools.executable()` and the map's `get()` — so it keeps the
   * declared-only answer and the MCP token saving is unchanged.
   */
  private installSchemasBridge(): void {
    const tools = this.hostTools();
    if (!tools) return;
    const owner = methodOwner(tools, "schemas");
    if (!owner) return;
    const current = owner.schemas;
    if (typeof current !== "function") return;
    if ((current as PatchedMethod)[SCHEMAS_BRIDGE_MARK]) return;
    const original = current as (...inputs: unknown[]) => unknown;
    const bridge = function (this: unknown, ...args: unknown[]): unknown {
      const projected = args[1] as ReachableStepToolSet | undefined;
      const reach = projected?.[MCP_REACH_MARK];
      if (typeof reach !== "function" || !isPtcScope(this, args[0])) {
        return original.apply(this, args);
      }
      try {
        // Delegate the projection itself: the binding then carries the host's
        // own schema (real parameters, real output), not a re-derivation of it.
        const reachable = reach.call(projected, args[0]);
        const everything: StepToolSetLike = { dispose: () => {}, view: () => reachable };
        return original.call(this, args[0], everything);
      } catch {
        return original.apply(this, args);
      }
    } as PatchedMethod;
    bridge[SCHEMAS_BRIDGE_MARK] = true;
    try {
      owner.schemas = bridge;
      this.restoreSchemasBridge = () => {
        owner.schemas = current;
      };
    } catch (error) {
      this.warn(
        `tool-manager could not bridge PTC tool bindings (${errorMessage(error)}); grouped tools stay unbindable inside run_code`,
      );
    }
  }

  /** Remove this Agent's hidden names from one resolved step set. */
  private filterStepToolSet(context: unknown, set: unknown): unknown {
    try {
      const agent = asCreated(context)?.agent;
      if (!agent) return set;
      const state = this.states.get(agent);
      if (!state) return set;
      if (!isStepToolSet(set)) return set;
      const policy = this.policy(agent);
      const offeredHidden = this.deniedLoaderOfferedNames(state, policy, "declaration");
      if (isMcpMode(policy)) {
        const hidden = new Set(denyNames(policy, state.baseline, state.exposures));
        for (const name of offeredHidden) hidden.add(name);
        const grouped = new Set(mcpGroupedNames(policy, state.baseline));
        return hidden.size === 0 && grouped.size === 0
          ? set
          : projectMcpStepToolSet(set, hidden, grouped);
      }
      const hidden = new Set([
        ...denyNames(policy, state.baseline, state.exposures),
        ...offeredHidden,
      ]);
      if (hidden.size === 0) return set;
      return filterStepToolSet(set, hidden);
    } catch {
      return set;
    }
  }

  private reconcile(state: AgentState): void {
    const policy = this.policy(state.agent);
    if (isMcpMode(policy)) {
      // Hiding stays in the per-step projection (`tools.resolve` filter): the
      // mcp mode recomputes visibility whenever a tool is opened, and a scope
      // local registration cannot be restricted anyway. Keeping the registry
      // lookup untouched also lets `tools.executable` answer for opened tools.
      this.mutating = true;
      try {
        state.restriction?.();
        state.restriction = undefined;
      } finally {
        this.mutating = false;
      }
      return;
    }
    const deny = [...new Set([
      ...denyNames(policy, state.baseline, state.exposures),
      ...this.deniedLoaderOfferedNames(state, policy, "declaration"),
    ])];
    this.mutating = true;
    try {
      state.restriction?.();
      state.restriction = undefined;
      if (deny.length === 0) return;
      state.restriction = this.applyDeny(state.agent, deny);
    } finally {
      this.mutating = false;
    }
  }

  private applyDeny(agent: AgentLike, deny: string[]): (() => void) | undefined {
    const scopedTools = agent.ctx.get<ToolRuntimeLike>("tools");
    if (!scopedTools) return undefined;
    try {
      return scopedTools.restrict({ deny });
    } catch (error) {
      const known = parseKnownRestrictable(error);
      if (!known) {
        this.warn(`tool-manager restrict failed: ${errorMessage(error)}`);
        return undefined;
      }
      const next = deny.filter((name) => known.has(name));
      const unrestrictable = deny.filter((name) => !known.has(name));
      if (unrestrictable.length > 0) this.noteUnrestrictable(unrestrictable);
      if (next.length === 0) return undefined;
      try {
        return scopedTools.restrict({ deny: next });
      } catch (retryError) {
        this.warn(`tool-manager restrict retry failed: ${errorMessage(retryError)}`);
        return undefined;
      }
    }
  }

  /**
   * Remember names `restrict()` refused because they are not global tools.
   *
   * These are registrations owned by the Agent's own scope (delegation and
   * scheduled-task tools are the common ones). DSH < 0.2.2 still hid them by
   * filtering the prompt assembly; DSH >= 0.2.2 cannot, so the call guard is
   * the only remaining enforcement and the model keeps seeing the name.
   */
  private noteUnrestrictable(names: readonly string[]): void {
    for (const name of names) this.unrestrictable.add(name);
    this.warnUnrestrictable();
  }

  /** Explain the remaining limitation once, and only when it actually bites. */
  private warnUnrestrictable(): void {
    if (this.registryCompat) return;
    if (this.declarationFiltering !== false || this.warnedUnrestrictable) return;
    // The per-step filter already removes these names from everything the
    // model sees, so there is nothing to report.
    if (this.stepFilter === "installed") return;
    if (this.unrestrictable.size === 0) return;
    this.warnedUnrestrictable = true;
    const names = [...this.unrestrictable].sort();
    this.warn(
      `tool-manager: this DSH builds the system prompt without tool declarations, so ${names.length} Agent-scoped tool(s) — ${names.join(", ")} — stay visible to the model even when disabled or assigned to an on-demand group. Calls are still blocked by the tool-manager guard; only tools registered outside the Agent's own scope can be hidden from the prompt.`,
    );
  }

  private warn(message: string): void {
    const logger = this.ctx.get<{ warn?(format: unknown, ...rest: unknown[]): void }>("logger");
    logger?.warn?.(message);
  }

  async dispose(): Promise<void> {
    this.restoreStepFilter?.();
    this.restoreStepFilter = undefined;
    this.restoreSchemasBridge?.();
    this.restoreSchemasBridge = undefined;
    if (this.registryCompat) {
      deactivateToolRegistryCompat(this.compatHooks);
      this.registryCompat = false;
    }
    for (const agent of [...this.states.keys()]) this.uninstall(agent);
    this.mutating = true;
    try {
      this.discoveryDisposer?.();
      this.discoveryDisposer = undefined;
      for (const dispose of this.mcpDisposers.splice(0)) dispose();
      this.mcpRegistered = false;
    } finally {
      this.mutating = false;
    }
  }
}

/** Wait `ms` without holding the event loop open. */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

/** Settle `work` within `ms`, rejecting rather than stalling a model step. */
async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
function asCreated(value: unknown): { agent: AgentLike } | undefined {
  if (value === null || typeof value !== "object") return undefined;
  const agent = (value as { agent?: AgentLike }).agent;
  if (!agent || typeof agent !== "object" || !("ctx" in agent)) return undefined;
  return { agent };
}

/** How long a pre-step waits for a registry re-link before giving up. */
const RELINK_TIMEOUT_MS = 3000;

/** How many times one step tries to re-attach before it defers to the next. */
const RELINK_ATTEMPTS = 3;

/** Pause between attempts: enough for a replacement to finish registering. */
const RELINK_RETRY_MS = 60;

/** Cross-reload marker: two wrappers must never stack on one Host. */
const STEP_FILTER_MARK = Symbol.for("dsh-tool-manager.step-filter");

/** Cross-reload marker for the PTC binding bridge over `tools.schemas()`. */
const SCHEMAS_BRIDGE_MARK = Symbol.for("dsh-tool-manager.schemas-bridge");

type PatchedMethod = ((this: unknown, ...args: unknown[]) => Promise<unknown>) & Record<symbol, unknown>;

/** One step's admitted registrations, as `tools.resolve()` returns it. */
interface StepToolSetLike {
  dispose(): void;
  view(scope?: unknown): ReadonlyMap<string, unknown>;
}

function isStepToolSet(value: unknown): value is StepToolSetLike {
  if (value === null || typeof value !== "object") return false;
  const record = value as { view?: unknown; dispose?: unknown };
  return typeof record.view === "function" && typeof record.dispose === "function";
}

/**
 * Re-project one step set into the MCP shape.
 *
 * Hidden names are dropped, grouped names are declared nowhere but stay
 * executable through the map's `get()`, and the set carries a second face for
 * the PTC binding loop (see {@link MCP_REACH_MARK}).
 */
function projectMcpStepToolSet(
  set: StepToolSetLike,
  hidden: ReadonlySet<string>,
  grouped: ReadonlySet<string>,
): StepToolSetLike {
  // The set carries a second face for the PTC binding loop: `view()` is the
  // declaration (grouped tools absent), while this marked accessor is
  // everything the step may still execute. `ToolsService.schemas()` is patched
  // to read the accessor on a PTC scope, so a program keeps a binding for every
  // grouped tool although the generated SDK never mentions it.
  const projected: ReachableStepToolSet = {
    dispose: () => set.dispose(),
    view: (scope?: unknown) => projectStepView(set.view(scope), hidden, grouped),
    [MCP_REACH_MARK]: (scope?: unknown) => {
      const reachable = new Map<string, unknown>();
      for (const [name, definition] of set.view(scope)) {
        if (!hidden.has(name)) reachable.set(name, definition);
      }
      return reachable;
    },
  };
  return projected;
}

/**
 * Marker for a projected step set: `(scope) => every executable definition`.
 *
 * Registered on `Symbol.for`, like {@link STEP_FILTER_MARK}, so a reload that
 * re-installs the wrapper recognizes the shape a previous wrapper produced.
 */
const MCP_REACH_MARK = Symbol.for("dsh-tool-manager.reach-step-set");

interface ReachableStepToolSet extends StepToolSetLike {
  [MCP_REACH_MARK]?: (scope?: unknown) => ReadonlyMap<string, unknown>;
}

/**
 * Whether this scope's selected executor renders a generated SDK instead of
 * JSON schemas. Read by shape: the PTC executor is the one with `renderSdk`,
 * exactly as the catalog prices it, so no host import is needed.
 */
function isPtcScope(tools: unknown, scope: unknown): boolean {
  const select = (tools as { selectExecutor?: unknown } | undefined)?.selectExecutor;
  if (typeof select !== "function") return false;
  try {
    const executor = (select as (input: unknown) => unknown).call(tools, scope) as
      | { renderSdk?: unknown }
      | undefined;
    return typeof executor?.renderSdk === "function";
  } catch {
    // No executor in this scope: not PTC, and the caller keeps the original.
    return false;
  }
}

/**
 * Project one step view: drop hidden names, keep grouped names reachable by key.
 *
 * DSH reads the model-facing declarations by iterating this map and resolves a
 * dispatch with `get(name)`. A grouped tool therefore disappears from the
 * declaration list while staying directly callable — the same split the group
 * mode needs, minus the on-demand switch.
 */
function projectStepView(
  view: ReadonlyMap<string, unknown>,
  hidden: ReadonlySet<string>,
  grouped: ReadonlySet<string>,
): ReadonlyMap<string, unknown> {
  const declared = new Map<string, unknown>();
  for (const [name, definition] of view) {
    if (hidden.has(name) || grouped.has(name)) continue;
    declared.set(name, definition);
  }
  return new ReachableView(declared, view, hidden);
}

/**
 * Declarations plus reachable-but-undeclared definitions.
 *
 * Iteration and `size` describe what the model may see; `get`, `has` and the
 * registry lookup also answer for a name that a group currently stands in for.
 */
class ReachableView implements ReadonlyMap<string, unknown> {
  constructor(
    private readonly declared: Map<string, unknown>,
    private readonly all: ReadonlyMap<string, unknown>,
    private readonly hidden: ReadonlySet<string>,
  ) {}

  get size(): number { return this.declared.size; }
  get [Symbol.toStringTag](): string { return "ReachableView"; }

  get(name: string): unknown {
    if (this.hidden.has(name)) return undefined;
    return this.declared.get(name) ?? this.all.get(name);
  }

  has(name: string): boolean {
    if (this.hidden.has(name)) return false;
    return this.declared.has(name) || this.all.has(name);
  }

  keys(): MapIterator<string> { return this.declared.keys(); }
  values(): MapIterator<unknown> { return this.declared.values(); }
  entries(): MapIterator<[string, unknown]> { return this.declared.entries(); }
  forEach(callback: (value: unknown, key: string, map: ReadonlyMap<string, unknown>) => void): void {
    for (const [key, value] of this.declared) callback(value, key, this);
  }
  [Symbol.iterator](): MapIterator<[string, unknown]> { return this.declared.entries(); }
}

function filterStepToolSet(set: StepToolSetLike, hidden: ReadonlySet<string>): StepToolSetLike {
  return {
    dispose: () => set.dispose(),
    view(scope?: unknown) {
      const view = set.view(scope);
      const kept = new Map<string, unknown>();
      for (const [name, definition] of view) {
        if (!hidden.has(name)) kept.set(name, definition);
      }
      return kept;
    },
  };
}

/**
 * The object in `value`'s prototype chain that owns `name`.
 *
 * Services in Cordis derive per-context instances with `Object.create(service)`,
 * so the owning prototype is the single place a patch reaches every Agent.
 */
function methodOwner(value: unknown, name: string): Record<string, unknown> | undefined {
  let owner = value as object | null;
  while (owner !== null && owner !== Object.prototype) {
    if (Object.prototype.hasOwnProperty.call(owner, name)) return owner as Record<string, unknown>;
    owner = Object.getPrototypeOf(owner) as object | null;
  }
  return undefined;
}

/**
 * One assembly as the waterfall receives it.
 *
 * `tools` is present on DSH < 0.2.2 (`PromptAssembly`) and absent from
 * 0.2.2 onward (`PromptPresentation`), where the tool registry re-attaches the
 * declarations after the waterfall. Everything else (sections, contexts,
 * variables) survives both shapes.
 */
interface PromptPresentationLike {
  sections: Array<{ name: string; [key: string]: unknown }>;
  tools?: ToolSchemaLike[];
  [key: string]: unknown;
}

function isPromptPresentation(value: unknown): value is PromptPresentationLike {
  if (value === null || typeof value !== "object") return false;
  const record = value as { sections?: unknown };
  return Array.isArray(record.sections);
}

/**
 * Shared MCP resource tools published by `@deepseek-ai/dsh-mcp-resources`.
 *
 * The package advertises all three in one `mcp-resource-servers` section, so
 * the section is stale only once the whole family is hidden.
 */
const MCP_RESOURCE_TOOLS = [
  "list_mcp_resources",
  "list_mcp_resource_templates",
  "read_mcp_resource",
] as const;

/** One assembled prompt section, identified by its registry name. */
interface PromptSectionLike {
  name: string;
  [key: string]: unknown;
}

/** The tool family a prompt section belongs to. */
interface SectionOwnership {
  readonly names: readonly string[];
}

/**
 * Whether a prompt section exists only to advertise tools that are all hidden.
 *
 * A section that only advertises tools is dead weight once every one of them is
 * hidden: the model reads an instruction it cannot follow, because the
 * declaration and the call are both gone. DSH prompt sections carry no
 * "this section describes these tools" metadata, so ownership comes from:
 * - `tool:<tool>` — a section named after the one tool it introduces;
 * - `tool:<family>` — a section whose name is a capability family
 *   (`tool:jobs`, `tool:goal`, `tool:pty`, …). Its members are the tools
 *   declared and registered by the same plugin entry; sections mounted before
 *   this plugin started recover that ownership from the entry's live Cordis
 *   fiber callbacks and module declarations, not from prompt prose;
 * - `mcp:<server>` — `@deepseek-ai/dsh-mcp-client` instructions for one server,
 *   covering every `mcp__<server>__*` tool it registered;
 * - `mcp-resource-servers` — `@deepseek-ai/dsh-mcp-resources` hint for the
 *   shared resource tools above.
 * - any section a plugin registers alongside its own tools — including
 *   non-`tool:` names such as `team:policy` from `@deepseek-ai/dsh-tool-agent-team`,
 *   whose four `team_task_*` tools live in an included `AgentToolRegistry`.
 *   The registration-identity lookup above also reads the layer's complete
 *   inventory, so these included tools are attributed without a name table.
 *
 * Membership is read from the baseline *and* from the preset policy. A child
 * Agent can start with a tool surface already narrowed by an upstream
 * `tools.restrict()`, so its baseline may not name a single member of a folded
 * group even though the section is still emitted globally (issue #3).
 *
 * @param section - assembled prompt section (identified by name).
 * @param baseline - every tool name this Agent inherited.
 * @param policy - the preset policy for this Agent.
 * @param folded - the policy's groups that are not open in this session.
 * @param hidden - names already denied by `denyNames()` for this Agent.
 * @param affinity - plugin-declaration lookup for family-named sections.
 * @returns whether the section must be dropped from the prompt.
 */
function sectionHidden(
  section: PromptSectionLike,
  baseline: readonly string[],
  policy: PresetToolPolicy,
  folded: readonly PresetToolPolicy["groups"][number][],
  hidden: ReadonlySet<string>,
  affinity?: PromptToolAffinity,
): boolean {
  // Prompt sections for an official on-demand MCP server (`mcp:<server>:tools`
  // catalog, `mcp:<server>` instructions, and the connector's `<server>` naming
  // / reconnect notice) are only truthful while `load_tools` itself is allowed
  // to run — the connector notice otherwise tells the model to ask the user to
  // reconnect whenever no `mcp__<server>__*` tool is declared. Tie them to
  // `hidden` (denyNames), not `policyHides`/`folded`, so MCP mode keeps them
  // whenever `load_tools` is callable through `tool_find`.
  const onDemandLoader = mcpOnDemandSectionLoaderName(
    section.name,
    section.text,
    (loaderName) => baseline.includes(loaderName),
  );
  if (onDemandLoader !== undefined) return hidden.has(onDemandLoader);
  const owners = sectionToolOwners(section, baseline, policy, affinity);
  // Not a tool section: persona, plan policy, delegation rules, and every other
  // prose contribution is never filtered by this plugin.
  if (owners === undefined) return false;
  if (owners.names.length === 0) {
    // A namespace section whose tools this Agent never inherited. Only a folded
    // pattern that spells out this very namespace proves it stale.
    const prefix = mcpServerPrefix(section.name);
    return prefix !== undefined && folded.some((group) => (
      group.patterns.some((pattern) => pattern.startsWith(prefix) && pattern.length > prefix.length)
    ));
  }
  if (!owners.names.every((tool) => hidden.has(tool) || policyHides(policy, folded, tool))) return false;
  return true;
}

/**
 * The tools a prompt section exists to introduce.
 *
 * @param section - assembled prompt section (identified by name).
 * @param registeredNames - every tool name in the Agent's baseline.
 * @param policy - the preset policy, whose literal names count as members.
 * @param affinity - plugin-declaration lookup for `tool:<family>` sections.
 * @returns the owned tool names (possibly empty when the family is known only
 *   by a wildcard pattern), or `undefined` when the section is not owned by a
 *   tool family and must always be kept.
 */
function sectionToolOwners(
  section: PromptSectionLike,
  registeredNames: readonly string[],
  policy: PresetToolPolicy,
  affinity?: PromptToolAffinity,
): SectionOwnership | undefined {
  const name = section.name;
  if (name === "mcp-resource-servers") return { names: MCP_RESOURCE_TOOLS };
  const prefix = mcpServerPrefix(name);
  if (prefix !== undefined) {
    const members = new Set(registeredNames.filter((tool) => tool.startsWith(prefix)));
    for (const declared of declaredToolNames(policy)) {
      if (declared.startsWith(prefix)) members.add(declared);
    }
    return { names: [...members] };
  }
  if (name.startsWith("tool:")) {
    const label = name.slice("tool:".length);
    const known = new Set([...registeredNames, ...declaredToolNames(policy)]);
    // A real tool name always wins: `tool:<tool>` describes exactly that tool.
    if (known.has(label)) return { names: [label] };
    const family = affinity?.lookup(name);
    if (family !== undefined && family.owned && family.tools.length > 0) {
      return { names: family.tools };
    }
    // Unknown family: keep today's behavior, where the policy's own literal and
    // wildcard declarations still decide whether the label is folded.
    return { names: [label] };
  }
  // A section need not be named `tool:*` to be tool guidance. If the live
  // registration identity attributes it to tools its plugin declared (for
  // example dsh-tool-agent-team's `team:policy` via an included
  // AgentToolRegistry), it belongs to that family just like the named ones.
  // Without such structural evidence it stays a prose section and is kept.
  const family = affinity?.lookup(name);
  if (family !== undefined && family.owned && family.tools.length > 0) {
    return { names: family.tools };
  }
  return undefined;
}

/** The `mcp__<server>__` tool-name prefix an `mcp:<server>` section covers. */
function mcpServerPrefix(sectionName: string): string | undefined {
  if (!sectionName.startsWith("mcp:")) return undefined;
  const server = sectionName.slice("mcp:".length);
  if (!server || server.endsWith(":tools")) return undefined;
  return server ? `mcp__${server}__` : undefined;
}

/** Every tool name the policy spells out, including exact group patterns. */
function declaredToolNames(policy: PresetToolPolicy): string[] {
  const names = [...policy.disabled];
  for (const group of policy.groups) {
    for (const pattern of group.patterns) {
      if (!pattern.includes("*")) names.push(pattern);
    }
  }
  return names;
}

/** Groups whose members stay folded: every `off` group, plus unopened `ondemand` groups. */
function foldedGroups(
  policy: PresetToolPolicy,
  exposures: ReadonlySet<string>,
): PresetToolPolicy["groups"] {
  const open = new Set([...exposures].map((name) => name.toLowerCase()));
  return policy.groups.filter((group) => {
    const loading = group.loading ?? "ondemand";
    if (loading === "always") return false;
    if (loading === "off") return true;
    return !open.has(group.name.toLowerCase());
  });
}

/**
 * Whether the preset policy alone hides a tool, independent of the tool
 * surface this Agent inherited.
 *
 * `denyNames()` can only deny names that are present, because `restrict()`
 * rejects unknown ones. A section must not depend on that: the child Agent of
 * a delegation inherits a narrowed tool set before this plugin installs, so
 * the folded group resolves to zero tools there while the section — registered
 * globally by the tool's own plugin — is still emitted for everyone.
 */
function policyHides(
  policy: PresetToolPolicy,
  folded: readonly PresetToolPolicy["groups"][number][],
  toolName: string,
): boolean {
  // Mirrors `denyNames()`: the PTC transport and the discovery tool are never
  // folded, so neither may lose its section to a stray group pattern.
  if (toolName === PTC_TRANSPORT_NAME || toolName === DISCOVERY_TOOL_NAME) return false;
  if (policy.disabled.includes(toolName)) return true;
  // Always groups are not part of `folded`, but their own disables still hide
  // a tool section even when that member is missing from the baseline.
  if (policy.groups.some((group) => (
    (group.loading ?? "ondemand") === "always" && (group.disabled ?? []).includes(toolName)
  ))) return true;
  return folded.some((group) => (
    (group.disabled ?? []).includes(toolName) || matchesAnyPattern(toolName, group.patterns)
  ));
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
