/**
 * Coexistence with official MCP on-demand loading (`toolLoading: 'on-demand'`).
 *
 * An on-demand MCP server registers ONLY a loader tool
 * (`mcp__<server>__load_tools`) into the shared registry, lists the raw tool
 * names in a `guidance` prompt section (`mcp:<server>:tools`), and registers the
 * chosen tools into the calling Agent's own scope only after that Agent calls
 * `load_tools` itself.
 *
 * The division of labour this plugin follows:
 * - `load_tools` itself is an ordinary tool here: it stays in baselines and
 *   presets, so users may keep it resident, disable it, or put it in an
 *   on-demand group opened through `tool_list` / `tool_find`.
 * - The tools `load_tools` offers are never listed in the settings catalog,
 *   never placed in `baseline`, and never matched by group patterns, disables,
 *   `tool_list`, or `tool_find` (whether loaded or not). Once loaded for an
 *   Agent they pass straight through **as long as their `load_tools` loader
 *   itself is allowed by policy**; when policy hides `load_tools` (its group
 *   closed — including a `keepAfterCompaction` reset — group `off`, or loader
 *   disabled), the loaded tools it manages are hidden alongside it and become
 *   visible again when `load_tools` is made available again.
 * - While `load_tools` is denied by this plugin's policy, every prompt section
 *   that advertises this on-demand server is hidden alongside it:
 *   `mcp:<server>:tools` (loader catalog), `mcp:<server>` (server instructions),
 *   and the connector plugin's fixed `<server>` naming/connection notice (e.g.
 *   `tencent-docs`, which otherwise tells the model "if no `mcp__<server>__*`
 *   tool appears in your tool list, ask the user to reconnect" — false once
 *   `load_tools` is merely grouped). Opening the group restores them together.
 */

import { createHash } from "node:crypto";
import type { ToolDefinitionLike, ToolRuntimeLike } from "./dsh.js";
import { asRecord } from "./policy.js";
import { readUnfilteredGetAll } from "./registry-compat.js";

const LOADER_RAW_NAME = "load_tools";
const ON_DEMAND_SECTION_RE = /^mcp:([A-Za-z0-9_-]{1,64}):tools$/;
const MAX_PUBLIC_NAME_LENGTH = 64;
const INVALID_NAME_CHARS = /[^A-Za-z0-9_-]/g;
const HASH_LENGTH = 12;

export interface OfficialOnDemandCatalog {
  /** Public names of loader tools (`mcp__<server>__load_tools`), which stay groupable here. */
  readonly loaderNames: ReadonlySet<string>;
  /** Public names of tools offered behind `load_tools`; never managed by this plugin. */
  readonly offeredToolNames: ReadonlySet<string>;
  /** Loader public name -> public tool names offered by that specific loader. */
  readonly offeredByLoader: ReadonlyMap<string, ReadonlySet<string>>;
  /** Loader prompt section name (`mcp:<server>:tools`) -> loader public tool name. */
  readonly guidanceSections: ReadonlyMap<string, string>;
  isOfferedTool(name: string): boolean;
}

/**
 * Exact port of `@deepseek-ai/dsh-mcp-client` `publicToolName`.
 *
 * Loaded tools register under this public name (`mcp__<server>__<rawName>` with
 * `_` + 12-hex SHA-256 suffix when sanitized or longer than 64 chars), while the
 * loader's prompt catalog lists raw names. Computing the public name from the
 * raw name identifies loaded on-demand tools without needing any probe or
 * network call.
 */
export function publicMcpToolName(serverName: string, rawName: string): string {
  const joined = `mcp__${serverName}__${rawName}`;
  const normalized = joined.replace(INVALID_NAME_CHARS, "_");
  if (normalized === joined && normalized.length <= MAX_PUBLIC_NAME_LENGTH) return normalized;
  const hash = createHash("sha256")
    .update(`${serverName}\0${rawName}`)
    .digest("hex")
    .slice(0, HASH_LENGTH);
  return `${normalized.slice(0, MAX_PUBLIC_NAME_LENGTH - HASH_LENGTH - 1)}_${hash}`;
}

/** Loader public name owning an official on-demand prompt section (`mcp:<server>:tools`). */
export function mcpOnDemandGuidanceLoaderName(sectionName: string): string | undefined {
  const match = ON_DEMAND_SECTION_RE.exec(sectionName);
  if (!match || match[1] === undefined) return undefined;
  return publicMcpToolName(match[1], LOADER_RAW_NAME);
}

const ON_DEMAND_SERVER_SECTION_RE = /^mcp:([A-Za-z0-9_-]{1,64})$/;
const CONNECTOR_SECTION_NAME_RE = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Loader public name whose policy visibility should also govern `sectionName`,
 * or `undefined` to leave the section to tool-manager's normal section rules.
 *
 * `baselineHasLoader` checks whether `mcp__<server>__load_tools` is actually an
 * inherited tool of this Agent, so eager MCP servers (`mcp:<server>` sections)
 * and ordinary sections that merely share a server's name are never affected.
 */
export function mcpOnDemandSectionLoaderName(
  sectionName: string,
  text: unknown,
  baselineHasLoader: (loaderName: string) => boolean,
): string | undefined {
  const catalogLoader = mcpOnDemandGuidanceLoaderName(sectionName);
  if (catalogLoader !== undefined) return catalogLoader;

  const serverMatch = ON_DEMAND_SERVER_SECTION_RE.exec(sectionName);
  if (serverMatch?.[1] !== undefined) {
    const loaderName = publicMcpToolName(serverMatch[1], LOADER_RAW_NAME);
    return baselineHasLoader(loaderName) ? loaderName : undefined;
  }

  if (!CONNECTOR_SECTION_NAME_RE.test(sectionName)) return undefined;
  const loaderName = publicMcpToolName(sectionName, LOADER_RAW_NAME);
  if (!baselineHasLoader(loaderName)) return undefined;
  // Official connectors (dsh-tencent-docs, and its twins dsh-notion / dsh-linear)
  // mount `ctx.systemPrompt.section({ name: SERVER_NAME, text: GUIDANCE })` where
  // GUIDANCE names `mcp__<server>__*`. Match that namespace (or an already-empty
  // text block), never unrelated user prose that happens to be named the same.
  if (typeof text === "string" && (text.length === 0 || text.includes(`mcp__${sectionName}__`))) {
    return loaderName;
  }
  return undefined;
}

/** Extract raw MCP tool names from `McpToolLoader.catalog()`'s bullet lines. */
export function parseOnDemandCatalogNames(text: string): string[] {
  const names = new Set<string>();
  for (const rawLine of text.split(/\r?\n/)) {
    if (!rawLine.startsWith("- ")) continue;
    const rest = rawLine.slice(2).trim();
    if (!rest) continue;
    const separator = rest.indexOf(": ");
    const candidate = (separator === -1 ? rest.replace(/:$/, "") : rest.slice(0, separator)).trim();
    // Raw MCP names have no whitespace; the `: summary` suffix does.
    if (!candidate || /\s/.test(candidate)) continue;
    names.add(candidate);
  }
  return [...names];
}

/**
 * Identify official on-demand loaders and their offered public tool names.
 *
 * Detection requires BOTH the `mcp:<server>:tools` guidance section and a
 * matching `publicMcpToolName(server, 'load_tools')` name, so an ordinary eager
 * tool that merely happens to be named `load_tools` is never mistaken for a
 * loader and never has its server's tools filtered out.
 */
export function inspectOfficialOnDemand(
  sources: Iterable<Iterable<ToolDefinitionLike>>,
): OfficialOnDemandCatalog {
  const loaderNames = new Set<string>();
  const offeredToolNames = new Set<string>();
  const offeredByLoader = new Map<string, ReadonlySet<string>>();
  const guidanceSections = new Map<string, string>();
  const seenLoaders = new Set<string>();

  for (const source of sources) {
    try {
      for (const item of source) {
        const definition = asRecord(item);
        if (!definition || typeof definition.name !== "string") continue;
        const guidance = asRecord(definition.guidance);
        if (!guidance || typeof guidance.section !== "string") continue;
        const match = ON_DEMAND_SECTION_RE.exec(guidance.section);
        if (!match || match[1] === undefined) continue;
        const serverName = match[1];
        const loaderName = publicMcpToolName(serverName, LOADER_RAW_NAME);
        if (definition.name !== loaderName) continue;

        loaderNames.add(loaderName);
        guidanceSections.set(guidance.section, loaderName);
        if (seenLoaders.has(loaderName)) continue;
        seenLoaders.add(loaderName);
        const ownOffered = new Set<string>();
        offeredByLoader.set(loaderName, ownOffered);

        let text = "";
        try {
          const rawText = typeof guidance.text === "function"
            ? (guidance.text as (context?: unknown) => unknown).call(undefined, [])
            : guidance.text;
          if (typeof rawText === "string") text = rawText;
        } catch {
          // A catalog getter failure must never break snapshots or model steps.
        }
        for (const rawName of parseOnDemandCatalogNames(text)) {
          if (rawName === LOADER_RAW_NAME) continue;
          const publicName = publicMcpToolName(serverName, rawName);
          if (publicName !== loaderName) {
            offeredToolNames.add(publicName);
            ownOffered.add(publicName);
          }
        }
      }
    } catch {
      // One broken definition source must not stop the remaining sources.
    }
  }

  return {
    loaderNames,
    offeredToolNames,
    offeredByLoader,
    guidanceSections,
    isOfferedTool: (name) => offeredToolNames.has(name),
  };
}

/**
 * Candidate definitions carrying `guidance` for on-demand detection.
 *
 * `schemas()` strips `guidance`, and the 0.3 `getAll()` wrapper runs `beforeRead`
 * (and filters declarations by `denyNames`, which could hide a grouped
 * `load_tools`). Prefer the unpatched `getAll` and `definitions()`; only call
 * `getAll` when neither already supplied definitions with `guidance`.
 */
export function collectDefinitionSources(
  tools: ToolRuntimeLike | undefined,
  scope?: unknown,
): Array<readonly ToolDefinitionLike[]> {
  const sources: Array<readonly ToolDefinitionLike[]> = [];
  if (!tools) return sources;

  try {
    const unfiltered = readUnfilteredGetAll(tools, scope);
    if (unfiltered !== undefined) sources.push(unfiltered);
  } catch {
    // Fall through to the other readers.
  }
  try {
    if (typeof tools.definitions === "function") {
      sources.push(tools.definitions(scope) as readonly ToolDefinitionLike[]);
    }
  } catch {
    // Optional method on older Hosts or minimal mocks.
  }

  const hasGuidance = sources.some((list) => list.some((definition) => (
    asRecord(asRecord(definition)?.guidance) !== undefined
  )));
  if (!hasGuidance) {
    try {
      if (typeof tools.getAll === "function") {
        sources.push(tools.getAll(scope) as readonly ToolDefinitionLike[]);
      }
    } catch {
      // Policy-wrapped getAll may be restricted in some scopes; ignore.
    }
  }
  if (sources.length === 0) {
    try {
      sources.push(tools.schemas(scope) as unknown as readonly ToolDefinitionLike[]);
    } catch {
      // Nothing readable; detection simply yields an empty set.
    }
  }
  return sources;
}

/** Public names offered by on-demand loaders visible from the unscoped host registry. */
export function officialOnDemandOfferedNames(tools: ToolRuntimeLike | undefined): ReadonlySet<string> {
  if (!tools) return new Set<string>();
  return inspectOfficialOnDemand(collectDefinitionSources(tools, undefined)).offeredToolNames;
}
