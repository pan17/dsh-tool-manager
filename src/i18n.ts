/**
 * Host-side user-facing text.
 *
 * The Web UI translates its own strings through `@deepseek-ai/dsh-client-locale`.
 * Host messages (generation failures, notices) are assembled here so a request
 * carrying `Accept-Language: en` or `ru` answers in that language instead of
 * falling back to Chinese. Chinese stays the source key: callers keep writing
 * the message they mean, and `translate()` looks up the other languages.
 */

export type LocaleId = "zh" | "en" | "ru";

const SUPPORTED: readonly LocaleId[] = ["zh", "en", "ru"];

/** Normalize a BCP 47 tag (`ru-RU`, `en_US`) to one of the UI locales. */
export function normalizeLocale(value: unknown): LocaleId {
  const tag = typeof value === "string" ? value.trim().toLowerCase() : "";
  for (const locale of SUPPORTED) {
    if (tag === locale || tag.startsWith(`${locale}-`) || tag.startsWith(`${locale}_`)) return locale;
  }
  return "zh";
}

/**
 * The locale a Web request asked for.
 *
 * The client sends its active UI locale in `Accept-Language`; a browser or a
 * direct API caller may send a full tag with quality values, so only the first
 * language range is used.
 */
export function requestLocale(req: { headers?: Record<string, string | string[] | undefined> }): LocaleId {
  const raw = req.headers?.["accept-language"];
  const first = Array.isArray(raw) ? raw[0] : raw;
  return normalizeLocale(typeof first === "string" ? first.split(",")[0] : first);
}

type Params = Record<string, string | number>;

/** Replace `{name}` placeholders without treating a missing value as empty. */
export function fillParams(text: string, params?: Params): string {
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (match, name) => (
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match
  ));
}

const EN: Record<string, string> = {
  "请至少选择一个工具后再生成": "Select at least one tool before generating",
  "模型生成的名称“{name}”与现有分组重复，请重试或手动修改":
    "The generated name \"{name}\" duplicates an existing group. Try again or edit it manually.",
  "所选工具不存在或已变化：{tools}": "The selected tools no longer exist or have changed: {tools}",
  "当前没有可自动分组的工具": "There are no tools to auto-group",
  "模型返回的自动分组结果缺少 groups 数组": "The auto-group result is missing the groups array",
  "模型返回了格式无效的分组": "The model returned an invalid group",
  "模型返回了名称或描述为空的分组": "The model returned a group with an empty name or description",
  "模型生成的名称“{name}”与现有分组重复": "The generated name \"{name}\" duplicates an existing group",
  "模型生成了重复的分组名称“{name}”": "The model generated a duplicate group name \"{name}\"",
  "分组“{name}”没有工具": "Group \"{name}\" has no tools",
  "分组“{name}”包含无效工具名": "Group \"{name}\" contains an invalid tool name",
  "分组“{name}”包含重复工具": "Group \"{name}\" contains duplicate tools",
  "模型返回了未知工具“{tool}”": "The model returned an unknown tool \"{tool}\"",
  "工具“{tool}”被分到多个组": "Tool \"{tool}\" appears in more than one group",
  "模型没有生成任何有效分组，请手工分组或重试":
    "The model did not generate any valid groups. Group manually or try again.",
  "模型返回的 ungrouped 不是数组": "The model's ungrouped value is not an array",
  "模型返回了无效的未分组工具名": "The model returned an invalid ungrouped tool name",
  "工具“{tool}”同时出现在分组和 ungrouped 中": "Tool \"{tool}\" appears in both a group and ungrouped",
  "ungrouped 中包含重复工具": "ungrouped contains duplicate tools",
  "模型没有返回名称和描述": "The model returned no name or description",
  "模型返回的名称或描述为空，请重试": "The model returned an empty name or description. Try again.",
  "模型返回了工具调用而不是分组建议，请重试":
    "The model returned a tool call instead of a group suggestion. Try again.",
  "模型响应未正常结束，请重试": "The model response did not finish normally. Try again.",
  "模型生成失败，请重试": "Model generation failed. Try again.",
  "{operation}等待模型响应超过 {seconds} 秒，请重试或增加超时时间。":
    "{operation} timed out after {seconds} seconds waiting for the model. Try again or increase the timeout.",
  "{operation}被模型服务中止，请重试。": "{operation} was aborted by the model service. Try again.",
  "当前没有配置默认模型，无法自动生成": "No default model is configured, so generation is unavailable",
  "模型返回的自动分组结果不是有效 JSON，请重试":
    "The auto-group result returned by the model is not valid JSON. Try again.",
  "模型返回的自动分组结果格式无效": "The auto-group result returned by the model has an invalid format",
  "模型返回的分组建议不是有效 JSON，请重试":
    "The group suggestion returned by the model is not valid JSON. Try again.",
  "模型返回的分组建议格式无效": "The group suggestion returned by the model has an invalid format",
  "所选生成模型「{model}」的 Provider 当前不可用（可能已被删除或未配置），已回退到默认模型「{fallback}」。":
    "The provider for the selected generation model \"{model}\" is currently unavailable (it may have been removed or is not configured); fell back to the default model \"{fallback}\".",
  "所选生成模型「{model}」当前不可用（可能已被删除或未配置），已回退到默认模型「{fallback}」。":
    "The selected generation model \"{model}\" is currently unavailable (it may have been removed or is not configured); fell back to the default model \"{fallback}\".",
  "生成模型「{model}」不支持推理强度「{requested}」，已改用该模型的默认强度「{replacement}」。":
    "Generation model \"{model}\" does not support reasoning effort \"{requested}\"; using the model's default effort \"{replacement}\" instead.",
  "生成模型「{model}」不支持推理强度「{requested}」，已改为不指定推理强度。":
    "Generation model \"{model}\" does not support reasoning effort \"{requested}\"; no reasoning effort will be sent.",
  "你是工具目录编辑助手。严格按用户要求只返回 JSON。":
    "You are a tool catalog editing assistant. Return only JSON exactly as the user requests.",
  "当前 DSH 不提供模型目录，无法列出可选模型。":
    "The current DSH does not provide a model catalog, so models cannot be listed.",
  "当前 DSH 没有可用的默认模型服务，无法自动生成":
    "The current DSH has no default model service available, so automatic generation is unavailable",
  "当前 DSH 没有可用的默认模型服务，无法自动分组":
    "The current DSH has no default model service available, so automatic grouping is unavailable",
  "提示词不能为空": "The prompt cannot be empty",
  "自动生成名称和描述": "Auto-generating the name and description",
  "自动分组": "Auto-grouping",
  "会话「{session}」在 agent preset 注册表重载后丢失了 preset {preset} 提供的工具，插件没能自动重新挂载（旧注册表的绑定句柄已随实例销毁，或该 preset 已不存在）。需要重启 DSH（托盘图标 →「退出 DeepSeek Harness」→ 重新打开）才能恢复这些工具；切换会话无效。":
    "Session \"{session}\" lost the tools provided by preset {preset} after the agent preset registry reloaded. The plugin could not re-attach them automatically (the old registry's binding handles were destroyed with the instance, or the preset no longer exists). Restart DSH (tray icon → \"Quit DeepSeek Harness\" → reopen) to restore these tools; switching sessions will not help.",
  "agent preset 注册表刚被重载：会话「{session}」的 preset {preset} 绑定失效，插件会在该会话下一次对话前自动重新挂载（不需要重启）。如果下一步工具仍然缺失，这里会出现一条需要重启 DSH 的提示。":
    "The agent preset registry was just reloaded: the preset {preset} binding for session \"{session}\" is no longer valid. The plugin will re-attach automatically before the session's next turn (no restart needed). If the tools are still missing on the next step, a notice asking you to restart DSH will appear here.",
  "Preset {preset} has disabled tool {tool} inside the patterns of group {group}. Preset-level disabled tools cannot overlap group patterns; remove the tool from the group or enable it globally.":
    "Preset {preset} has disabled tool {tool} inside the patterns of group {group}. Preset-level disabled tools cannot overlap group patterns; remove the tool from the group or enable it globally.",
  "Preset {preset} assigns tool {tool} to multiple groups: {groups}. Each tool may belong to only one group.":
    "Preset {preset} assigns tool {tool} to multiple groups: {groups}. Each tool may belong to only one group.",
  "Preset {preset} has empty tool groups: {groups}. Each group must contain at least one available tool.":
    "Preset {preset} has empty tool groups: {groups}. Each group must contain at least one available tool.",
};

const RU: Record<string, string> = {
  "请至少选择一个工具后再生成": "Выберите хотя бы один инструмент перед генерацией",
  "模型生成的名称“{name}”与现有分组重复，请重试或手动修改":
    "Сгенерированное название «{name}» совпадает с существующей группой. Повторите попытку или измените его вручную.",
  "所选工具不存在或已变化：{tools}": "Выбранные инструменты больше не существуют или изменились: {tools}",
  "当前没有可自动分组的工具": "Нет инструментов для автоматической группировки",
  "模型返回的自动分组结果缺少 groups 数组": "В результате автоматической группировки отсутствует массив groups",
  "模型返回了格式无效的分组": "Модель вернула недопустимую группу",
  "模型返回了名称或描述为空的分组": "Модель вернула группу с пустым названием или описанием",
  "模型生成的名称“{name}”与现有分组重复": "Сгенерированное название «{name}» совпадает с существующей группой",
  "模型生成了重复的分组名称“{name}”": "Модель создала повторяющееся название группы «{name}»",
  "分组“{name}”没有工具": "В группе «{name}» нет инструментов",
  "分组“{name}”包含无效工具名": "Группа «{name}» содержит недопустимое имя инструмента",
  "分组“{name}”包含重复工具": "Группа «{name}» содержит повторяющиеся инструменты",
  "模型返回了未知工具“{tool}”": "Модель вернула неизвестный инструмент «{tool}»",
  "工具“{tool}”被分到多个组": "Инструмент «{tool}» входит в несколько групп",
  "模型没有生成任何有效分组，请手工分组或重试":
    "Модель не создала ни одной допустимой группы. Сгруппируйте вручную или повторите попытку.",
  "模型返回的 ungrouped 不是数组": "Значение ungrouped, возвращённое моделью, не является массивом",
  "模型返回了无效的未分组工具名": "Модель вернула недопустимое имя несгруппированного инструмента",
  "工具“{tool}”同时出现在分组和 ungrouped 中": "Инструмент «{tool}» одновременно входит в группу и в ungrouped",
  "ungrouped 中包含重复工具": "ungrouped содержит повторяющиеся инструменты",
  "模型没有返回名称和描述": "Модель не вернула название и описание",
  "模型返回的名称或描述为空，请重试": "Модель вернула пустое название или описание. Повторите попытку.",
  "模型返回了工具调用而不是分组建议，请重试":
    "Модель вернула вызов инструмента вместо предложения группы. Повторите попытку.",
  "模型响应未正常结束，请重试": "Ответ модели завершился некорректно. Повторите попытку.",
  "模型生成失败，请重试": "Не удалось выполнить генерацию. Повторите попытку.",
  "{operation}等待模型响应超过 {seconds} 秒，请重试或增加超时时间。":
    "{operation}: превышено время ожидания ответа модели ({seconds} с). Повторите попытку или увеличьте тайм-аут.",
  "{operation}被模型服务中止，请重试。": "{operation} прервана сервисом модели. Повторите попытку.",
  "当前没有配置默认模型，无法自动生成": "Модель по умолчанию не настроена, поэтому генерация недоступна",
  "模型返回的自动分组结果不是有效 JSON，请重试":
    "Результат автоматической группировки, возвращённый моделью, не является допустимым JSON. Повторите попытку.",
  "模型返回的自动分组结果格式无效":
    "Результат автоматической группировки, возвращённый моделью, имеет недопустимый формат",
  "模型返回的分组建议不是有效 JSON，请重试":
    "Предложение группы, возвращённое моделью, не является допустимым JSON. Повторите попытку.",
  "模型返回的分组建议格式无效":
    "Предложение группы, возвращённое моделью, имеет недопустимый формат",
  "所选生成模型「{model}」的 Provider 当前不可用（可能已被删除或未配置），已回退到默认模型「{fallback}」。":
    "Provider выбранной модели генерации «{model}» сейчас недоступен (возможно, он удалён или не настроен); выполнен откат к модели по умолчанию «{fallback}».",
  "所选生成模型「{model}」当前不可用（可能已被删除或未配置），已回退到默认模型「{fallback}」。":
    "Выбранная модель генерации «{model}» сейчас недоступна (возможно, она удалена или не настроена); выполнен откат к модели по умолчанию «{fallback}».",
  "生成模型「{model}」不支持推理强度「{requested}」，已改用该模型的默认强度「{replacement}」。":
    "Модель генерации «{model}» не поддерживает уровень рассуждений «{requested}»; используется уровень по умолчанию «{replacement}».",
  "生成模型「{model}」不支持推理强度「{requested}」，已改为不指定推理强度。":
    "Модель генерации «{model}» не поддерживает уровень рассуждений «{requested}»; уровень рассуждений не будет указан.",
  "你是工具目录编辑助手。严格按用户要求只返回 JSON。":
    "Вы — помощник по редактированию каталога инструментов. Возвращайте только JSON, строго следуя запросу пользователя.",
  "当前 DSH 不提供模型目录，无法列出可选模型。":
    "Текущая версия DSH не предоставляет каталог моделей, поэтому список моделей недоступен.",
  "当前 DSH 没有可用的默认模型服务，无法自动生成":
    "В текущей версии DSH нет доступного сервиса модели по умолчанию, поэтому автоматическая генерация недоступна",
  "当前 DSH 没有可用的默认模型服务，无法自动分组":
    "В текущей версии DSH нет доступного сервиса модели по умолчанию, поэтому автоматическая группировка недоступна",
  "提示词不能为空": "Промпт не может быть пустым",
  "自动生成名称和描述": "Автоматическое создание названия и описания",
  "自动分组": "Автоматическая группировка",
  "会话「{session}」在 agent preset 注册表重载后丢失了 preset {preset} 提供的工具，插件没能自动重新挂载（旧注册表的绑定句柄已随实例销毁，或该 preset 已不存在）。需要重启 DSH（托盘图标 →「退出 DeepSeek Harness」→ 重新打开）才能恢复这些工具；切换会话无效。":
    "Сеанс «{session}» потерял инструменты, предоставленные preset {preset}, после перезагрузки реестра agent preset. Плагину не удалось автоматически подключить их заново (привязки старого реестра уничтожены вместе с экземпляром, или preset больше не существует). Перезапустите DSH (значок в трее → «Выход из DeepSeek Harness» → открыть снова), чтобы восстановить эти инструменты; переключение сеансов не поможет.",
  "agent preset 注册表刚被重载：会话「{session}」的 preset {preset} 绑定失效，插件会在该会话下一次对话前自动重新挂载（不需要重启）。如果下一步工具仍然缺失，这里会出现一条需要重启 DSH 的提示。":
    "Реестр agent preset только что был перезагружен: привязка preset {preset} для сеанса «{session}» недействительна. Плагин автоматически подключит её заново перед следующим ходом сеанса (перезапуск не требуется). Если на следующем шаге инструменты всё ещё отсутствуют, здесь появится уведомление с просьбой перезапустить DSH.",
  "Preset {preset} has disabled tool {tool} inside the patterns of group {group}. Preset-level disabled tools cannot overlap group patterns; remove the tool from the group or enable it globally.":
    "В Preset {preset} отключённый инструмент {tool} попадает в область совпадения группы {group}. Отключённые на уровне Preset инструменты не могут пересекаться с группами: удалите инструмент из группы или включите его глобально.",
  "Preset {preset} assigns tool {tool} to multiple groups: {groups}. Each tool may belong to only one group.":
    "Preset {preset} относит инструмент {tool} сразу к нескольким группам: {groups}. Каждый инструмент может входить только в одну группу.",
  "Preset {preset} has empty tool groups: {groups}. Each group must contain at least one available tool.":
    "В Preset {preset} есть пустые группы инструментов: {groups}. Каждая группа должна содержать хотя бы один доступный инструмент.",
};

/** Translate one Host message; missing translations fall back to English, then Chinese. */
export function translate(locale: LocaleId, key: string, params?: Params): string {
  const table = locale === "ru" ? RU : locale === "en" ? EN : undefined;
  const text = table?.[key] ?? (locale === "ru" ? EN[key] : undefined) ?? key;
  return fillParams(text, params);
}

/**
 * An error whose message can be translated when the response is sent.
 *
 * Generation errors are raised deep inside parsing/validation where the request
 * locale is not available; storing the source key keeps the Chinese message
 * (and therefore existing logs/tests) while letting the HTTP layer localize it.
 */
export class LocalizedError extends Error {
  readonly key: string;
  readonly params?: Params;

  constructor(key: string, params?: Params) {
    super(translate("zh", key, params));
    this.name = "LocalizedError";
    this.key = key;
    if (params !== undefined) this.params = params;
  }
}

/** The message to show for a thrown value in the request's locale. */
export function localizeError(error: unknown, locale: LocaleId): string {
  if (error instanceof LocalizedError) return translate(locale, error.key, error.params);
  if (error instanceof Error) return error.message;
  return String(error);
}
