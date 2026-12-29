import type { AgentPresetsLike, ToolRuntimeLike } from "./dsh.js";
import { compositionDeclaresNativeRoot, readPresetScope } from "./dsh.js";
import { officialOnDemandOfferedNames } from "./on-demand.js";
import { policyFor, policyOrphans, resolveActiveGroups, resolveGroups } from "./policy.js";
import { estimateGroupTokens, estimateToolTokens, presetTokenStats } from "./stats.js";
import { measurePresetTokens, type TokenModel } from "./transport.js";
import type { ObservedSchemaOptions } from "./runtime.js";
import {
  DISCOVERY_TOOL_NAME,
  MCP_FIND_TOOL_NAME,
  PTC_TRANSPORT_NAME,
  type PresetCatalogView,
  type ToolManagerSettings,
  type ToolManagerSnapshot,
  type ToolSchemaView,
} from "./types.js";

export async function buildSnapshot(
  presets: AgentPresetsLike,
  tools: ToolRuntimeLike,
  settings: ToolManagerSettings,
  revision: number,
  configPath: string,
  observedSchemas?: (presetId: string, options?: ObservedSchemaOptions) => readonly ToolSchemaView[],
): Promise<ToolManagerSnapshot> {
  const compositions = await presets.compositionInventory();
  const views: PresetCatalogView[] = [];
  // Tools behind an official on-demand `load_tools` are managed by `load_tools`
  // itself and never listed here — neither before nor after they are loaded.
  // The loader tool itself is not in this set and stays fully groupable.
  const onDemandOffered = officialOnDemandOfferedNames(tools);

  for (const composition of compositions) {
    let schemas: ToolSchemaView[] = [];
    let broken = composition.broken;
    let model: TokenModel | undefined;
    if (!broken) {
      try {
        const read = await readPresetScope(presets, composition.id, (scope) => ({
          schemas: tools.schemas(scope),
          model: measurePresetTokens(tools, scope),
        }));
        model = read.model;
        const observed = observedSchemas?.(composition.id, {
          // A Preset with its own native root answers from that root only: the
          // built-in chat Preset's allow list excludes every other tool, so the
          // deployment-wide unscoped inventory must not leak into its page.
          hostInventory: !compositionDeclaresNativeRoot(composition),
        }) ?? [];
        const standingNames = new Set(read.schemas.map((schema) => schema.name));
        const pluginOnDemandNames = new Set(
          observed.filter((schema) => schema.pluginOnDemand === true).map((schema) => schema.name),
        );
        schemas = mergeSchemas(read.schemas, observed)
          .filter((schema) => (
            schema.name !== DISCOVERY_TOOL_NAME
            && schema.name !== PTC_TRANSPORT_NAME
            && schema.name !== MCP_FIND_TOOL_NAME
            && !onDemandOffered.has(schema.name)
          ))
          .map((schema) => projectSchema(
            schema,
            pluginOnDemandNames.has(schema.name) && !standingNames.has(schema.name),
          ));
      } catch (error) {
        broken = error instanceof Error ? error.message : String(error);
      }
    }
    const policy = policyFor(settings, composition.id);
    const names = schemas.map((item) => item.name);
    const toolViews: ToolSchemaView[] = schemas.map((schema) => ({
      ...schema,
      tokens: model?.marginal(schema.name) ?? estimateToolTokens(schema),
    }));
    // What the listed tools cannot account for: the transport call and the tools
    // the editor hides, priced once so the rows and the total still reconcile.
    const constantTokens = model === undefined
      ? 0
      : Math.max(0, model.totalTokens - toolViews.reduce((sum, tool) => sum + (tool.tokens ?? 0), 0));
    const pricing = model === undefined ? undefined : { constantTokens };
    const activeGroups = resolveActiveGroups(policy, names);
    const activeTools = new Map(activeGroups.map((group) => [group.name, group.tools]));
    const tokenByGroup = new Map(
      activeGroups.map((group) => [group.name, estimateGroupTokens(group, toolViews)]),
    );
    const groupViews = resolveGroups(policy, names).map((group) => ({
      ...group,
      tools: activeTools.get(group.name) ?? [],
      tokens: tokenByGroup.get(group.name) ?? { schema: 0, catalog: 0, net: 0 },
    }));
    views.push({
      id: composition.id,
      ...(composition.name ? { name: composition.name } : {}),
      isDefault: composition.isDefault,
      ...(broken ? { broken } : {}),
      tools: toolViews,
      policy,
      groups: groupViews,
      orphans: policyOrphans(policy, names),
      ...(broken
        ? {}
        : {
            tokenStats: presetTokenStats(toolViews, policy, pricing),
            // Always named, so the page can say which ruler priced the numbers.
            transport: model?.transport ?? "native",
            ...(model === undefined ? {} : { constantTokens }),
          }),
    });
  }

  return {
    writable: true,
    revision,
    configPath,
    presets: views,
  };
}

export function mergeSchemas<T extends { name: string }>(
  standing: readonly T[],
  observed: readonly T[],
): T[] {
  const merged = new Map<string, T>();
  for (const schema of standing) merged.set(schema.name, schema);
  for (const schema of observed) merged.set(schema.name, schema);
  return [...merged.values()];
}

function projectSchema(schema: {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}, pluginOnDemand = false): ToolSchemaView {
  return {
    name: schema.name,
    description: schema.description,
    parameters: schema.parameters,
    ...(pluginOnDemand ? { pluginOnDemand: true } : {}),
  };
}
