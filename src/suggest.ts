import type {
  AgentDefaultModelLike,
  LlmRuntimeLike,
  ModelSelectionLike,
  StreamChunkLike,
  ToolSchemaLike,
} from "./dsh.js";
import type { GenerationSettings } from "./types.js";
import { LocalizedError, translate, type LocaleId } from "./i18n.js";

export const DEFAULT_SUGGESTION_TIMEOUT_MS = 60_000;
export const DEFAULT_AUTO_GROUP_TIMEOUT_MS = 120_000;
export const MIN_GENERATION_TIMEOUT_MS = 5_000;
export const MAX_GENERATION_TIMEOUT_MS = 600_000;
/**
 * Stable routing key for auxiliary generation requests.
 *
 * Auto-naming and auto-grouping run outside any DSH Session, but some provider
 * routes reject a request that carries no conversation key (OpenCode Go answers
 * `400 MissingSessionID`) and others use the key for prompt-cache affinity.
 * The value is opaque and deliberately constant, so retries, repeated
 * generation and Host restarts all keep the same provider-side route.
 */
export const GENERATION_SESSION_ID = "tool-manager-generation-v1";

export interface GroupSuggestion {
  name: string;
  description: string;
}

export interface GroupSuggestionRequest {
  tools: ToolSchemaLike[];
  otherGroupNames: string[];
  prompt?: string;
  /** UI locale used for the system prompt and Host notices. */
  locale?: LocaleId;
  /**
   * Already resolved provider/model for this request. Absent follows the
   * deployment default model, which is the historical behaviour.
   */
  selection?: ModelSelectionLike;
}

export interface AutoGroupSuggestion extends GroupSuggestion {
  tools: string[];
}

export interface AutoGroupResult {
  groups: AutoGroupSuggestion[];
  ungrouped: string[];
}

export interface AutoGroupRequest {
  tools: ToolSchemaLike[];
  otherGroupNames: string[];
  prompt?: string;
  /** UI locale used for the system prompt and Host notices. */
  locale?: LocaleId;
  /** Already resolved provider/model; absent follows the default model. */
  selection?: ModelSelectionLike;
}

/**
 * The catalog facts needed to tell whether a chosen generation model still
 * exists. Every member is optional in practice: an older Host publishes fewer
 * of them, and a check that cannot run must not fail the request.
 */
export interface GenerationModelCatalogLike {
  listProviders?(): readonly { id: string }[];
  listModels?(provider: string): Promise<readonly { id: string }[]>;
  resolveModelInfo?(provider: string, model: string): Promise<{
    reasoning?: { efforts: readonly { id: string }[]; defaultEffort?: string };
  } | undefined>;
}

export interface ResolvedGenerationSelection {
  /** The provider/model the request must run. */
  selection: ModelSelectionLike;
  /** Why the chosen model could not be used, when it could not. */
  notice?: string;
}

/**
 * Turn the stored generation override into the selection one request runs.
 *
 * The override is a speed optimization, so an override this Host can no longer
 * serve must never turn into a failed request: the deployment default model is
 * used instead and `notice` says why, which the page shows. A catalog that
 * cannot answer (no service, unreadable provider) leaves the override alone —
 * failing back there would silently ignore a perfectly good choice.
 * @param catalog - the live `llm` service, when it publishes a catalog.
 * @param defaultModel - the deployment default, read only when it is needed.
 * @param choice - the stored override, or `undefined` to follow the default.
 * @returns the selection to run, plus a notice when the override was dropped.
 */
export async function resolveGenerationSelection(
  catalog: GenerationModelCatalogLike | undefined,
  defaultModel: AgentDefaultModelLike,
  choice: GenerationSettings | undefined,
  locale: LocaleId = "zh",
): Promise<ResolvedGenerationSelection> {
  const provider = typeof choice?.provider === "string" ? choice.provider.trim() : "";
  const model = typeof choice?.model === "string" ? choice.model.trim() : "";
  const effort = typeof choice?.reasoningEffort === "string" ? choice.reasoningEffort.trim() : "";

  if (!provider || !model) {
    // No pinned route: the plugin runs the deployment default and may only
    // override its effort, so the route checks below do not apply.
    const base = validateSelection(defaultModel.currentSelection());
    if (!effort) return { selection: base };
    const selection: ModelSelectionLike = { ...base, reasoningEffort: effort };
    if (!catalog || typeof catalog.listModels !== "function") return { selection };
    return resolveEffort(catalog, selection);
  }

  const chosen: ModelSelectionLike = {
    provider,
    model,
    ...(effort ? { reasoningEffort: effort } : {}),
  };
  const fallback = (reason: "provider" | "model"): ResolvedGenerationSelection => {
    const selection = defaultModel.currentSelection();
    const key = reason === "provider"
      ? "所选生成模型「{model}」的 Provider 当前不可用（可能已被删除或未配置），已回退到默认模型「{fallback}」。"
      : "所选生成模型「{model}」当前不可用（可能已被删除或未配置），已回退到默认模型「{fallback}」。";
    return {
      selection,
      notice: translate(locale, key, {
        model: `${chosen.provider}/${chosen.model}`,
        fallback: `${selection.provider}/${selection.model}`,
      }),
    };
  };

  if (!catalog || typeof catalog.listModels !== "function") return { selection: chosen };

  const providers = readProviders(catalog);
  if (providers && !providers.some((provider) => provider.id === chosen.provider)) {
    return fallback("provider");
  }
  let models: readonly { id: string }[];
  try {
    models = await catalog.listModels(chosen.provider);
  } catch {
    // The provider is registered but its catalog is unreadable right now; that
    // is not evidence the model is gone.
    return { selection: chosen };
  }
  if (!models.some((model) => model.id === chosen.model)) {
    return fallback("model");
  }

  return resolveEffort(catalog, chosen, locale);
}

function readProviders(catalog: GenerationModelCatalogLike): readonly { id: string }[] | undefined {
  if (typeof catalog.listProviders !== "function") return undefined;
  try {
    return catalog.listProviders();
  } catch {
    return undefined;
  }
}

/**
 * Keep only a reasoning effort the route actually accepts.
 *
 * The LLM service rejects a request that names an effort its model does not
 * declare, so a stale stored effort would fail the whole request. Dropping the
 * effort (or using the route's own default) keeps the chosen fast model useful.
 */
async function resolveEffort(
  catalog: GenerationModelCatalogLike,
  chosen: ModelSelectionLike,
  locale: LocaleId = "zh",
): Promise<ResolvedGenerationSelection> {
  const requested = chosen.reasoningEffort;
  if (!requested || typeof catalog.resolveModelInfo !== "function") return { selection: chosen };

  let reasoning: { efforts: readonly { id: string }[]; defaultEffort?: string } | undefined;
  try {
    reasoning = (await catalog.resolveModelInfo(chosen.provider, chosen.model))?.reasoning;
  } catch {
    return { selection: chosen };
  }
  if (reasoning && reasoning.efforts.some((effort) => effort.id === requested)) {
    return { selection: chosen };
  }

  const supported = reasoning ? reasoning.efforts : [];
  const alternate = reasoning?.defaultEffort;
  const replacement = alternate !== undefined && supported.some((effort) => effort.id === alternate)
    ? alternate
    : undefined;
  // "生成模型", not "所选生成模型": the same replacement happens when the page
  // only overrode the level of the deployment default model.
  const model = `${chosen.provider}/${chosen.model}`;
  return {
    selection: {
      provider: chosen.provider,
      model: chosen.model,
      ...(replacement ? { reasoningEffort: replacement } : {}),
    },
    notice: translate(locale, replacement
      ? "生成模型「{model}」不支持推理强度「{requested}」，已改用该模型的默认强度「{replacement}」。"
      : "生成模型「{model}」不支持推理强度「{requested}」，已改为不指定推理强度。", {
      model,
      requested,
      ...(replacement ? { replacement } : {}),
    }),
  };
}

export async function generateGroupSuggestion(
  llm: LlmRuntimeLike,
  defaultModel: AgentDefaultModelLike,
  request: GroupSuggestionRequest,
  timeoutMs = DEFAULT_SUGGESTION_TIMEOUT_MS,
): Promise<GroupSuggestion> {
  if (request.tools.length === 0) throw new LocalizedError("请至少选择一个工具后再生成");

  const customPrompt = normalizeCustomPrompt(request.prompt);
  const prompt = customPrompt ?? buildSuggestionPrompt(request);
  const selection = validateSelection(request.selection ?? defaultModel.currentSelection());
  const effectiveTimeoutMs = validateGenerationTimeout(timeoutMs);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort("tool-manager group suggestion timed out"), effectiveTimeoutMs);
  try {
    const text = await collectModelText(llm, selection, prompt, controller.signal, request.locale);
    const suggestion = parseGroupSuggestion(text);
    const conflicts = new Set(request.otherGroupNames.map(normalizeComparableName));
    if (conflicts.has(normalizeComparableName(suggestion.name))) {
      throw new LocalizedError("模型生成的名称“{name}”与现有分组重复，请重试或手动修改", { name: suggestion.name });
    }
    return suggestion;
  } catch (error) {
    throw generationError(
      error,
      controller.signal,
      translate(request.locale ?? "zh", "自动生成名称和描述"),
      effectiveTimeoutMs,
    );
  } finally {
    clearTimeout(timeout);
  }
}

export function selectSuggestionTools(
  schemas: ToolSchemaLike[],
  requestedNames: unknown,
): ToolSchemaLike[] {
  if (!Array.isArray(requestedNames)) throw new Error("toolNames must be an array");
  const names = [...new Set(requestedNames.map((value) => {
    if (typeof value !== "string" || !value.trim()) throw new Error("toolNames must contain non-empty strings");
    return value.trim();
  }))];
  if (names.length === 0) throw new LocalizedError("请至少选择一个工具后再生成");
  const byName = new Map(schemas.map((schema) => [schema.name, schema]));
  const unknown = names.filter((name) => !byName.has(name));
  if (unknown.length > 0) {
    throw new LocalizedError("所选工具不存在或已变化：{tools}", { tools: unknown.join(", ") });
  }
  return names.map((name) => byName.get(name) as ToolSchemaLike);
}

export function normalizeGroupNames(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error("otherGroupNames must be an array");
  return [...new Set(value.map((item) => {
    if (typeof item !== "string") throw new Error("otherGroupNames must contain strings");
    return normalizeWhitespace(item);
  }).filter(Boolean))];
}

export function normalizeCustomPrompt(prompt: unknown): string | undefined {
  if (prompt === undefined || prompt === null) return undefined;
  if (typeof prompt !== "string") throw new Error("prompt must be a string");
  const trimmed = prompt.trim();
  return trimmed || undefined;
}

export async function generateAutoGroups(
  llm: LlmRuntimeLike,
  defaultModel: AgentDefaultModelLike,
  request: AutoGroupRequest,
  timeoutMs = DEFAULT_AUTO_GROUP_TIMEOUT_MS,
): Promise<AutoGroupResult> {
  if (request.tools.length === 0) throw new LocalizedError("当前没有可自动分组的工具");
  const customPrompt = normalizeCustomPrompt(request.prompt);
  const prompt = customPrompt ?? buildAutoGroupPrompt(request);
  const selection = validateSelection(request.selection ?? defaultModel.currentSelection());
  const effectiveTimeoutMs = validateGenerationTimeout(timeoutMs);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort("tool-manager auto grouping timed out"), effectiveTimeoutMs);
  try {
    const text = await collectModelText(llm, selection, prompt, controller.signal, request.locale);
    return parseAutoGroupResult(text, request.tools.map((tool) => tool.name), request.otherGroupNames);
  } catch (error) {
    throw generationError(error, controller.signal, translate(request.locale ?? "zh", "自动分组"), effectiveTimeoutMs);
  } finally {
    clearTimeout(timeout);
  }
}

export function buildSuggestionPrompt(request: GroupSuggestionRequest): string {
  const tools = request.tools.map((tool) => ({
    name: tool.name,
    description: normalizeWhitespace(tool.description),
  }));
  const forbidden = request.otherGroupNames.length > 0 ? request.otherGroupNames : ["（无）"];
  return [
    "请根据以下已选择的工具，为一个按需工具组生成名称和描述。",
    "要求：",
    "1. 名称使用简洁自然的中文，概括共同用途，建议 2 到 10 个汉字。",
    "2. 描述使用一句简洁中文，说明该组适合完成什么任务，不要逐个罗列工具。",
    `3. 名称不得与这些其他分组重名：${forbidden.join("、")}。`,
    "4. 只输出一个 JSON 对象，不要输出 Markdown、解释或额外字段。格式：{\"name\":\"...\",\"description\":\"...\"}",
    "已选择工具：",
    JSON.stringify(tools, null, 2),
  ].join("\n");
}

export function buildAutoGroupPrompt(request: AutoGroupRequest): string {
  const tools = request.tools.map((tool) => ({
    name: tool.name,
    description: normalizeWhitespace(tool.description),
  }));
  const forbidden = request.otherGroupNames.length > 0 ? request.otherGroupNames : ["（无）"];
  return [
    "请把以下尚未分组的工具按共同能力和使用场景聚类成多个按需工具组，并为每组生成中文名称和描述。",
    "要求：",
    "1. 每个工具最多出现在一个组；tools 必须使用输入中的精确工具名。",
    "2. 不要为了覆盖全部工具而制造不合理分组；不适合归组的工具放入 ungrouped。",
    "3. 避免只有一个工具的碎片组，也避免含义模糊、规模过大的杂项组；组数由工具语义决定。",
    "4. 每组名称使用简洁自然的中文，建议 2 到 10 个汉字；描述用一句简洁中文概括用途。",
    `5. 新组名称互不重复，且不得与这些现有分组重名：${forbidden.join("、")}。`,
    "6. 只输出一个 JSON 对象，不要输出 Markdown、解释或额外字段。",
    "格式：{\"groups\":[{\"name\":\"...\",\"description\":\"...\",\"tools\":[\"exact_name\"]}],\"ungrouped\":[\"exact_name\"]}",
    "候选工具：",
    JSON.stringify(tools, null, 2),
  ].join("\n");
}

export function parseAutoGroupResult(
  output: string,
  candidateNames: string[],
  otherGroupNames: string[],
): AutoGroupResult {
  const parsed = parseJsonRecord(output, "auto-group");
  if (!Array.isArray(parsed.groups)) throw new LocalizedError("模型返回的自动分组结果缺少 groups 数组");
  const candidates = new Set(candidateNames);
  const forbidden = new Set(otherGroupNames.map(normalizeComparableName));
  const groupNames = new Set<string>();
  const assigned = new Set<string>();
  const groups: AutoGroupSuggestion[] = [];
  for (const raw of parsed.groups) {
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
      throw new LocalizedError("模型返回了格式无效的分组");
    }
    const record = raw as Record<string, unknown>;
    const name = typeof record.name === "string" ? normalizeWhitespace(record.name) : "";
    const description = typeof record.description === "string" ? normalizeWhitespace(record.description) : "";
    if (!name || !description) throw new LocalizedError("模型返回了名称或描述为空的分组");
    const comparable = normalizeComparableName(name);
    if (forbidden.has(comparable)) throw new LocalizedError("模型生成的名称“{name}”与现有分组重复", { name });
    if (groupNames.has(comparable)) throw new LocalizedError("模型生成了重复的分组名称“{name}”", { name });
    groupNames.add(comparable);
    if (!Array.isArray(record.tools) || record.tools.length === 0) {
      throw new LocalizedError("分组“{name}”没有工具", { name });
    }
    const names = record.tools.map((value) => {
      if (typeof value !== "string" || !value.trim()) {
        throw new LocalizedError("分组“{name}”包含无效工具名", { name });
      }
      return value.trim();
    });
    if (new Set(names).size !== names.length) throw new LocalizedError("分组“{name}”包含重复工具", { name });
    for (const toolName of names) {
      if (!candidates.has(toolName)) throw new LocalizedError("模型返回了未知工具“{tool}”", { tool: toolName });
      if (assigned.has(toolName)) throw new LocalizedError("工具“{tool}”被分到多个组", { tool: toolName });
      assigned.add(toolName);
    }
    groups.push({ name, description, tools: names });
  }
  if (groups.length === 0) throw new LocalizedError("模型没有生成任何有效分组，请手工分组或重试");
  const declaredUngrouped = parsed.ungrouped === undefined ? [] : parsed.ungrouped;
  if (!Array.isArray(declaredUngrouped)) throw new LocalizedError("模型返回的 ungrouped 不是数组");
  const ungrouped = declaredUngrouped.map((value) => {
    if (typeof value !== "string" || !value.trim()) {
      throw new LocalizedError("模型返回了无效的未分组工具名");
    }
    const name = value.trim();
    if (!candidates.has(name)) throw new LocalizedError("模型返回了未知工具“{tool}”", { tool: name });
    if (assigned.has(name)) throw new LocalizedError("工具“{tool}”同时出现在分组和 ungrouped 中", { tool: name });
    return name;
  });
  if (new Set(ungrouped).size !== ungrouped.length) throw new LocalizedError("ungrouped 中包含重复工具");
  const seenUngrouped = new Set(ungrouped);
  for (const name of candidateNames) {
    if (!assigned.has(name) && !seenUngrouped.has(name)) ungrouped.push(name);
  }
  return { groups, ungrouped };
}

export function parseGroupSuggestion(output: string): GroupSuggestion {
  const trimmed = output.trim();
  if (!trimmed) throw new LocalizedError("模型没有返回名称和描述");
  const record = parseJsonRecord(trimmed, "suggestion");
  const name = typeof record.name === "string" ? normalizeWhitespace(record.name) : "";
  const description = typeof record.description === "string" ? normalizeWhitespace(record.description) : "";
  if (!name || !description) throw new LocalizedError("模型返回的名称或描述为空，请重试");
  return { name, description };
}

async function collectModelText(
  llm: LlmRuntimeLike,
  selection: ModelSelectionLike,
  prompt: string,
  signal: AbortSignal,
  locale: LocaleId = "zh",
): Promise<string> {
  const deltas = new Map<number, string>();
  const blocks = new Map<number, string>();
  let sawToolCall = false;
  let terminal: Extract<StreamChunkLike, { type: "finish" }> | undefined;
  const messageId = `tool-manager-suggestion-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  for await (const chunk of llm.stream({
    provider: selection.provider,
    model: selection.model,
    // No DSH Session exists for utility generation, but a request without a
    // routing key is rejected by some routes and misses prompt-cache affinity
    // on others. The key is stable so every attempt lands on the same route.
    sessionId: GENERATION_SESSION_ID,
    ...(selection.reasoningEffort ? { reasoningEffort: selection.reasoningEffort } : {}),
    messages: [{
      id: messageId,
      role: "user",
      content: [{ type: "text", text: prompt }],
      source: { kind: "plugin", plugin: "dsh-tool-manager" },
    }],
    system: translate(locale, "你是工具目录编辑助手。严格按用户要求只返回 JSON。"),
    temperature: 0.2,
    signal,
  })) {
    if (chunk.type === "text-delta") {
      deltas.set(chunk.index, (deltas.get(chunk.index) ?? "") + chunk.text);
    } else if (chunk.type === "block-start" && chunk.blockType === "tool-call") {
      sawToolCall = true;
    } else if (chunk.type === "block-end") {
      if (chunk.block?.type === "tool-call") sawToolCall = true;
      if (chunk.block?.type === "text" && typeof chunk.block.text === "string") {
        blocks.set(chunk.index, chunk.block.text);
      }
    } else if (chunk.type === "finish") {
      terminal = chunk;
    }
  }
  if (sawToolCall) throw new LocalizedError("模型返回了工具调用而不是分组建议，请重试");
  if (!terminal) throw new LocalizedError("模型响应未正常结束，请重试");
  if (terminal.reason?.kind === "error" || terminal.reason?.kind === "aborted") {
    throw terminal.reason.failure?.message
      ? new Error(terminal.reason.failure.message)
      : new LocalizedError("模型生成失败，请重试");
  }
  const source = blocks.size > 0 ? blocks : deltas;
  return [...source.entries()].sort(([a], [b]) => a - b).map(([, text]) => text).join("");
}

export function validateGenerationTimeout(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value)) {
    throw new Error("timeoutMs must be an integer number of milliseconds");
  }
  if (value < MIN_GENERATION_TIMEOUT_MS || value > MAX_GENERATION_TIMEOUT_MS) {
    throw new Error(
      `timeoutMs must be between ${MIN_GENERATION_TIMEOUT_MS} and ${MAX_GENERATION_TIMEOUT_MS} milliseconds`,
    );
  }
  return value;
}

function generationError(
  error: unknown,
  signal: AbortSignal,
  operation: string,
  timeoutMs: number,
): Error {
  if (signal.aborted) {
    return new LocalizedError("{operation}等待模型响应超过 {seconds} 秒，请重试或增加超时时间。", {
      operation,
      seconds: Math.round(timeoutMs / 1_000),
    });
  }
  if (error instanceof Error && (error.name === "AbortError" || /operation was aborted/i.test(error.message))) {
    return new LocalizedError("{operation}被模型服务中止，请重试。", { operation });
  }
  return error instanceof Error ? error : new Error(String(error));
}

function validateSelection(selection: ModelSelectionLike | undefined): ModelSelectionLike {
  if (!selection || typeof selection.provider !== "string" || !selection.provider.trim()
    || typeof selection.model !== "string" || !selection.model.trim()) {
    throw new LocalizedError("当前没有配置默认模型，无法自动生成");
  }
  return selection;
}

function parseJsonRecord(output: string, kind: "auto-group" | "suggestion"): Record<string, unknown> {
  const candidate = unwrapJson(output.trim());
  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    throw new LocalizedError(kind === "auto-group"
      ? "模型返回的自动分组结果不是有效 JSON，请重试"
      : "模型返回的分组建议不是有效 JSON，请重试");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new LocalizedError(kind === "auto-group"
      ? "模型返回的自动分组结果格式无效"
      : "模型返回的分组建议格式无效");
  }
  return parsed as Record<string, unknown>;
}

function unwrapJson(value: string): string {
  const fence = value.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fence ? (fence[1] ?? "").trim() : value;
}

function normalizeWhitespace(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function normalizeComparableName(value: string): string {
  return normalizeWhitespace(value).toLocaleLowerCase();
}
