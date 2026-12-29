# DSH Tool Manager 可行性研究与架构设计

## 1. 结论

**可以实现，而且 DSH 现有工具 registry 已提供关键基础能力。**

需求应拆为两个层次：

1. **能力治理 / 上下文治理（本插件可完成）**
   - 某工具是否出现在模型请求的 tool schemas 中；
   - 某工具是否能被该 Agent dispatch；
   - 一组工具是否只通过 `tool_list` 被发现，打开后在当前会话一直可用。
2. **资源生命周期治理（不能仅靠 registry filter 完成）**
   - MCP server 子进程/HTTP connection 是否启动；
   - 某个 Cordis 插件 row 是否装载；
   - 插件提供的非 Tool service 是否常驻。

`tools.restrict()` 解决第一层，且会统一作用于 schema、lookup 和 execution。第二层若也需要，需要新增可写 Preset composition authoring API，或把 MCP 客户端升级为 lazy connection/provider；不应通过绕过 Loader 的方式硬停插件。

## 2. 已验证的 DSH 事实

### 2.1 工具统一汇入 `ctx.tools`

原生插件、第三方插件和 MCP bridge 都调用 `ctx.tools.register()`。MCP 的公开名稳定为：

```text
mcp__<serverName>__<rawToolName>
```

因此策略层无需关心来源类型，只需按工具名与 schema 工作。

### 2.2 Agent scope 支持可逆限制

`ToolRuntime.restrict({ allow?, deny? })`：

- 只能在 scoped context（如 `agent.ctx`）调用；
- 限制 inherited tools；
- 多个 restriction 求交；
- 被隐藏工具从 `schemas()`、`get()` 和 dispatch 同时消失；
- disposer 被调用后完整恢复；
- restriction 改变会发出 `tools/change`。

本次研究用动态 Cordis probe 实测：选择一个当前可见工具，施加 `deny` 后 `schemas(agent)` 中立刻消失，dispose 后立刻恢复。

`restrict()` 只作用于 inherited（global + 祖先 scope）注册，Agent 自身作用域的注册按设计始终可见。DSH 0.2.2 之前，这一块由 `system-prompt/assemble` 的 `assembly.tools` 过滤兜住；0.2.2 把该 waterfall 改成只含 `sections` / `contexts` / `variables` 的 `PromptPresentation`，并在 waterfall 之后挂回工具声明，提示词层已无法删除声明。

### 2.2.1 0.2.2–0.2.x 起改为过滤每一步的准入集合

0.2.2 的 agent loop 在 `preStep()` 中先 `tools.resolve({ agent, modelSelection, signal })` 得到该步准入集合，随后提示词声明（`definitions()` → `toolSet.view()`）、PTC 绑定与 `executable()` 查找全部从这份集合派生。

`resolve()` 不在 scope 链上做「own 层豁免」，因此它是隐藏 Agent 自身作用域注册的唯一受支持落点。插件包装 `ToolsService.prototype.resolve`：等 Host 解析完成后，按当前 Agent 的策略把隐藏名从 `view()` 投影中剔除；`dispose()` 原样转发。包装只替换 `view`，失败一律返回 Host 原对象，卸载时还原；旧版 DSH 没有 `resolve()`，自动跳过并沿用提示词过滤。这样 `subagent`、`schedule_*` 等 scope-local 工具与全局工具表现一致。

包装在调用 Host `resolve()` **之前**先用 `schemas(agent)` 核对一次 baseline（见 4.3）：热装插件、组合重载或 standing Preset 重新挂载都可能把注册落在 `install()` 与 `tools/change` 之间，过期快照会让按需组解析为空，组内工具反而照常出现在这一步的集合里。核对只在 live 面出现快照没有的名字时重算并 `reconcile()`，因此新工具在当步就归组并被剔除，`agent/pre-step` 的目录也在同一步更新；工具面收缩可能是组合切换的空窗，不在这里采用。

### 2.2.2 提示词段落随工具族一起隐藏

提示词里不只有工具声明：`@deepseek-ai/dsh-mcp-resources` 会注册 `mcp-resource-servers` 段（列出资源服务器名，并让模型用三个共享资源工具），`@deepseek-ai/dsh-mcp-client` 会为每个服务器注册 `mcp:<server>` 段（服务器自带 instructions）。这些段落只在对应工具可用时才有意义；工具全部收进未打开的按需组或被关闭后，段落会诱导模型调用已经不存在的工具。

DSH 的 section 注册只有 `name` / `order` / `text` / `interpolate`，没有“本段介绍哪些工具”的元数据；`ToolDefinition` 也没有 owner/source 字段。因此归属从**注册身份**读取（`src/prompt-affinity.ts`）：Cordis 的服务方法按调用方 context 绑定（`this.ctx` 就是调用方），包装 `SystemPrompt.prototype.section()` 与 `ToolsService.prototype.register()` 就能记下「这个段落由哪个插件 fiber 注册」「这个工具由哪个插件 fiber 注册」。官方工具包（`dsh-tool-jobs`、`dsh-tool-goal`、`dsh-tool-session-query`、`dsh-tool-terminal`、`dsh-terminal-panel`、`dsh-tool-schedule`）都在同一个 plugin entry（含它委托的模块函数）里注册 section 和工具，因此「同一 entry 声明并注册的工具」就是该段落的精确工具族，**不维护任何包名→工具名表**。

但 DSH 的默认 `preset-standard`（以及 web-app 层的其他 preset 定义）属于 web-app bundle：它可能在 profile bundle 里的 `dsh-tool-manager` 应用之前就已经把 section 和工具注册完，也可能由 `DefaultPresetMount` 在插件启动之后才组合出来，启动时 `systemPrompt.layers` / `tools.layers` 还可能是空的。此时不能把「层里暂时没有」当成「段落不存在」。因此 `src/prompt-affinity.ts` 从**仍然存活的 Cordis fiber registry** 恢复注册：每个 fiber 保留 plugin callback，`fiber.getEffects()` 记录该 fiber 调用 `systemPrompt.section()` / `tools.register()` 的精确顺序；解析 callback（以及 callback 委托的模块函数）里的 `name: "tool:..."` 声明和 `defineTool({ name: "..." })` 声明，按相同顺序配对，就得到每个 section 的真实工具集合。启动时先恢复一次；之后每次提示词组装调用 `lookup()` 时若发现 `systemPrompt` / `tools` 层的名字集合变化（例如默认 Preset 刚挂载），会按当前层再懒恢复一次。整个过程不读 section 的 `text`，不做词干、前后缀或标签猜测；找不到声明时保持旧行为，绝不猜测。

归属按以下顺序解析：

- `tool:<工具名>`：`<工具名>` 本身是真实工具（baseline 或策略字面名）时，只覆盖该工具；
- `tool:<族名>`：`<工具名>` 不是真实工具时，取「注册该 section 的 plugin entry 所声明并注册的全部工具」；该 entry 在观察器安装前或安装后才挂载时，都从 fiber 的 callback/effect 顺序和模块函数声明恢复，不读取 section 文字；
- `mcp:<server>`：该服务器注册的全部 `mcp__<server>__*` 工具（命名约定不变）；
- `mcp-resource-servers`：`list_mcp_resources` / `list_mcp_resource_templates` / `read_mcp_resource` 三个共享工具（`dsh-mcp-resources` 的 section 和工具分属不同 child fiber，注册归属不适用，保留常量）。

只有「该族全部工具都被隐藏」时才删除段落；族内还有任一工具可见就保留（例如只关闭一个 MCP 工具时，服务器说明仍然有效）。不属于任何工具族的段落一律保留，避免误删 persona、计划策略这类正文。

族名家族的成员不按 baseline 过滤（issue #3）：`denyNames()` 只能拒绝**已存在**的名字，因为 `restrict()` 会拒绝未知工具；而子代理在 tool-manager install 之前就被 `childCtx.tools.restrict(toolFilter)` 裁过一次工具面，baseline 里可能一个成员都没有。因此段落判定额外读 **Preset 策略本身**——`disabled` 命中，或命中某个**未 open** 的组 patterns，就视为折叠，即使该工具不在 baseline。这样「折叠工具 = 折叠其说明段」按声明生效，与委派层裁了多少工具无关。

归属只认该 section 所属 plugin entry 自己声明并注册的工具，不把正文里提到的其他插件工具算进来。例如 `tool:pty-panel` 的正文可能提到 `terminal_open`/`terminal_close`，但它们属于 `dsh-tool-terminal`，不会改变 `tool:pty-panel` 归 `dsh-terminal-panel` 的 `user_terminal_*` 工具这一事实；`user_terminal_*` 全隐藏时段落照常删除，避免用正文猜测把失效说明留下。

若某 `tool:<族名>` 的 callback/模块声明无法恢复（例如插件动态拼接 section 名或工具名），该段回退到旧行为（按 label 自身判定），不会误删。恢复只会记录同一 plugin entry 的显式声明；任何成员可见都会保留，因此最坏情况是多留一段，不会删掉仍有效的说明。包装器只观察、不改写调用语义，且按原型各装一次；观察结果放在 `globalThis`（与 §2.6 的跨重载内存同一原则），插件重载不丢。

### 2.2.3 0.3.0 起改接 root tool registry

0.3.0 删除了 `ToolsService.resolve()`、`schemas()`、`definitions()`、`executable()` 与 `selectExecutor()`。每个模型步骤由 `ToolStep.capture()` 直接读 `ToolsService.getAll(agent)`：这份列表同时是模型声明、`ToolStep.declares()` 的执行边界和原生派发查找的输入。PTC 则把根注册表换成 `PtcToolRegistry`：程序绑定由 `PtcToolRegistry.bindings(scope, toolStep)` 提供，SDK 文本由 `PtcToolRegistry.renderSdk(toolStep)` 生成，两者不再经过 `ToolsService.schemas()`。

插件因此新增 `src/registry-compat.ts`，按特性探测安装一层兼容：

- 在 `ToolsService.prototype` 上补回 0.2.x 的 `schemas()`、`definitions()`、`selectExecutor()` 投影；原生根走原始 `getAll()`，PTC 根走 `bindings()`，页面目录、baseline 和 token 估算继续使用同一套代码。
- 包装 `ToolsService.getAll()`：按当前 Agent 的策略从返回列表中过滤声明。组模式下等同 `denyNames()`；MCP 模式下再把 `mcpGroupedNames()` 一并从声明中移除，但保留其派发能力。
- 包装 `ToolsService.execute()`：只给 `ToolStep.declares()` 的检查加一个 MCP 专用的 fallback，让 `tool_find` 返回的组内工具可以按名直接派发；普通组模式不会得到这个 fallback。真正的 guard、审批、参数校验和日志仍走宿主原生 pipeline。
- 包装 `PtcToolRegistry` 根的 `bindings()` 与 `renderSdk()`：`bindings()` 过滤关闭/禁用名称但保留 MCP 组内绑定，`renderSdk()` 再按声明集过滤 SDK 文本。这样 PTC 程序能调用组内工具，模型读到的 SDK 却没有它们。
- `system-prompt/assemble` 在 0.3.x 收到 `PromptPresentation`，省略 section 不会撤回已 commit 的段落；兼容路径把隐藏段落写成空 `text`，由 admission fold 生成 retirement 更新。
- `ToolsService.getAll()` 每次读取前调用一次轻量 baseline 刷新，补上 0.2.x `resolve()` 包装里的热装工具核对；0.3.x 的 root 读取失败会安全回退为“守卫仍拦截，声明可能多留一个步骤”。

旧宿主仍走原来的 `resolve()` / `schemas()` 包装；0.3 路径只在检测到新 surface 时启用。两套路径共享同一份 `ToolPolicyRuntime`、`denyNames()`、MCP 分组和 PTC 定价逻辑。

### 2.2.4 0.4.0 的兼容面

0.4.0 没有改掉 0.3 的 root tool registry 结构：`ToolStep.capture()` / `declares()`、`ToolsService.getAll()` / `execute()` / `guard()` / `restrict()`、`PtcToolRegistry.bindings(scope, toolStep)` / `renderSdk(toolStep)`、`agent/pre-step` 的载荷和 `system-prompt/assemble` 的 `PromptPresentation` 都与 0.3.5 相同，所以 §2.2.3 的兼容层不需要新分支。0.4.0 的 PTC 变化在文本层：`tools:sdk` 段落改为每个工具一个小节（说明、入参和 `tools.<name>` 签名），`tools:ptc-only` 仍是单独一段。`renderSdk(toolStep)` 仍从 `this.bindings(agent, toolStep)` 读绑定，兼容层照旧用声明集过滤后经代理重新渲染，因此按需组、禁用和隐藏 `run_code` 时 SDK 文本与 0.3 一致；`ptcSections()` 读 `tools:ptc-only` 的函数式 `text` 也照旧拿到指令文本。0.4.0 移除的 `agentCarrier`、`agent/request-error` 以及 workflow / ralph 工具插件都没有使用。

### 2.3 每个模型 step 都重新组装工具目录

Agent loop 在 `preStep()` 中**先** `systemPrompt.assemble()`，**再**跑 `agent/pre-step` waterfall。因此：

- `tool_list` 在 step N 执行并修改 restriction 后，step N+1 的 assemble 可以看到新 schema；
- 组一旦打开就保持到当前 Agent 结束或策略把该组删掉，不再按模型步数收回。

### 2.4 Preset 是 standing scope，不是每 Session 一套插件实例

一个 Preset composition 被 standing mount 一次，多个 Agent 通过 scope parent 加入。因此：

- **静态 preset 规则**可以放在 standing scope；
- **按会话临时曝光状态**必须应用在 Agent 自己的 scope；
- `tool_list` 注册在 host 全局层（否则 PTC 生成 SDK 看不到），每个 live Agent 只维护该会话的打开状态，避免同 Preset 会话互相解锁；
- Agent 安装时从该 Session 的持久事件日志恢复成功的 `tool_list` 调用，因此重启 DSH 并恢复同一 Session 后仍保持开放。原生调用通过成功配对的 `tool/call` + `tool/result` 恢复，PTC 调用通过成功的 `tool/ptc-dispatch` 恢复。
- fork 子会话的日志包含被重放的父 Session 前缀（`inheritedEventCount` 之前），恢复时整份日志都读：子会话继承的是同一段对话，前缀里的 `tool_list` 结果已经告诉模型这些工具「在本会话内可用」，再隐藏就与模型读到的历史矛盾。fork 点之后父 Session 新打开的组不在子会话日志里，因此不会带入；全新会话没有前缀，仍从默认隐藏开始。

### 2.5 Preset inventory 已有只读基础，但没有写 API

`agentPresets.compositionInventory()` 可给出每个 Preset 的插件 rows；内置 WebUI 的插件清单也明确只读。`agentPresets.copy()` 是唯一官方 authoring write，当前没有任意写回 composition 的公开 API。

工具开关保存在 `$DSH_HOME/tool-manager.json`（可由 `DSH_TOOL_MANAGER_CONFIG` 覆盖）的独立配置文件中，而不是修改 shipped preset、DSH Settings 或直接操作 Loader entry。

设置页为了列出每个 Preset 的实际 schema，会对未 broken 的 Preset 调用 `acquireScope()`。这会租用 standing mount（与开一个该 Preset 的会话相同）并在读完 schema 后释放租约，但不会改写 composition 文件。

### 2.6 `agentPresets` 的实例会在热重载时被替换

修改 `agent-preset-registry` 的配置（设置页写 patch，或 Loader 热重载同一节点）会让该节点在同一个 Fiber 上重新 `apply`，并构造 **新的** `AgentPresets` 实例：

- `definitions` / `generations` / `bindings` 全在实例上。旧实例的 `definitions` 会被各 preset 的 unregister disposer 清空，新实例则靠 `preset-*` 节点重新注册填充；
- 已存在 Agent 的 scope parent 指向旧实例的 generation key，新实例的 `generations` 里没有这个 key，因此 `composedPreset(agent.ctx)` 对这些 Agent 返回 `undefined`（DSH 没有重新绑定的公开路径，只能重建 Agent）；
- 在 Cordis 4 上，声明了 `inject` 的依赖方会随实例替换重新 `apply`；但这属于框架行为，且重载顺序不保证 `preset-*` 已注册完成，所以插件不能依赖它，也不能缓存实例引用。

因此本插件的规则是：**只缓存 resolver，不缓存实例**；所有按 Preset id 建立的缓存（probe 目录、live 观测、default composition 是否已挂载）都以"当前实例身份"为失效条件；对拿不到实例的请求返回 503，页面重试；对拿不到 preset id 的 Agent 保留最后一次观测到的 id，避免静默放开已关闭的工具。

**重载对在线会话是可修复的，但必须由插件代劳**：`dsh-scope` 的 `bindScopeParent()` 只允许绑定一次，重链必须走当初拿到的那份 `ScopeParentBinding.rebind()`；这份句柄存在旧实例的 `bindings` WeakMap 里，而新的注册表实例既没有它、也没有公开的"重新绑定"入口（`mount()`/`bind()` 会对已绑定的 key 直接抛错）。所以 DSH 自己没有恢复路径，`agents.resume` 还会因为会话已有 live Agent 而失败（Agent 注册在创建它的 fiber 上，`agents.list()` 在进程存活期间不会丢，GUI 也没有 close/dispose 入口）——这就是"只能重启"的表象。

插件侧的做法（`src/preset-repair.ts`）是**复用旧句柄**：只要本插件没随注册表一起重载，旧实例对象就还活着，它的 `bindings` 里仍握着每个在线 Agent 的句柄。

1. 每次解析服务时记录实例身份，替换发生时把旧实例留作 `retired`；
2. 在 `agent/pre-step` 里，若 `composedPreset(agent.ctx)` 为 `undefined`（说明 scope 指向已退役的 generation），就按 `Reflect.ownKeys(agent.ctx)` 找 `Symbol("dsh.scope")` 那个自带属性（`createScope()` 写上去的 scope key，值就是 Agent 的 loop 对象），再用 `retired.bindings.get(key)` 命中绑定，从而拿到 `parent.rebind`；
3. 用 `retain(id)` 租到新实例上同 id 的 generation，`parent.rebind(generation.key)` 把 Agent 的祖先链改指过去，并按 `join()` 的语义补上 `users++`、写入新实例的 `bindings`、释放旧 generation；
4. `refreshAllBaselines()` 重新快照工具集，策略、按需组、catalog 一起恢复。

全部按结构探测实现（`retain`/`collect`/`bindings`/`rebind` 缺一不可），失败时只告警一次并退回"策略兜底 + 用户横幅"，不会抛错。

**三个必须跨越重启的坑**（1.2.16/1.2.17 修）：其一，本插件在 `inject` 里声明了 `agentPresets`，注册表被替换时 DSH 会连带重启本插件，内存态（旧实例引用、通知箱）必须放在 `globalThis`（`Symbol.for` 键）上才不会被丢；其二，`Context.extend()` 在有 use-site shadow 时返回的对象把 scope 标记放在**原型**上，探测 scope key 必须沿原型链走，否则一律 `no-key`；其三，**"挂回哪个 preset"不能只问 Session 投影**——投影属于被替换的实例、按需重建，重载后第一次 pre-step 里往往还是空的，必须回落到丢失的那个 binding（`binding.generation.mount.presetId`）。`GET /tool-manager/api/repair` 暴露 `live`/`retired`/`liveCapable`/`retiredCapable`/`refusals`/`attempts` 以及每个 Agent 的 `composed`/`declared`，用于在真实 Host 上定位重挂失败原因。

仍无法修复的残余情况只有两种：**本插件与注册表同时被重载且旧实例从未被记录**（历史为空），或**新实例里已经没有被选 preset 的同名定义**——这两种才需要重启 DSH。

插件的应对分三层：

1. **策略不失效**：`composedPreset()` 拿不到时，用 `agentPresets.presetForSession(session)`（Session 日志里的 preset，跨实例有效）兜底，再退回内存里最后一次观测值。这样在线会话即使丢了工具，也不会把用户关掉的工具静默放回来。
2. **诊断说清楚**：`CompositionWatch` 把"上一轮有 preset、这一轮没有"识别为注册表重载而不是模式切换，只告警一次，并且不再尝试注定失败的 re-calibration。
3. **让用户知道**：`agent/pre-step` **不往会话里写任何东西**——工具丢失是用户要处理的事，模型既修不了也不该被提示去重试。用户侧走 `src/notices.ts` + `GET/POST /tool-manager/api/notices`，Web 端在 `shell.overlay`（全窗口浮层）渲染可关闭的横幅，不依赖用户打开工具管理设置页。注册表刚被替换时先给一条 transient 提示（"将在下次对话前自动重挂"），重挂成功由 `notices.settle()` 撤掉；只有失败才留下"需要重启 DSH"的正式提示。`UserNotice.kind`（`reloading`/`failed`）区分两级，同一会话+preset 去重。

无法自动修复的部分属于 DSH 侧：`agent-preset-registry` 若能在配置热更新时复用实例/`definitions`，或提供"重新绑定 Agent"的公开路径，就不会有这一段。

## 3. 推荐架构

```text
                        ┌──────────────────────────┐
Web Settings page ─────▶│ tool-manager.json        │
                        │ presets[presetId] policy │
                        └────────────┬─────────────┘
                                     │ save/update
                                     ▼
┌──────────────────┐       ┌────────────────────────┐
│ Agent Preset      │──────▶│ Host Policy Runtime    │
│ standing scope    │       │ one state per Agent    │
└────────┬─────────┘       └───────┬───────────────┘
         │ inherited tools          │ agent.ctx.tools.restrict()
         ▼                          │ + global tool_list
┌──────────────────┐                ▼
│ ToolRuntime       │◀──────── per-step visibility
│ native/plugin/MCP │
└──────────────────┘
```

### 3.1 数据模型

```ts
interface ToolManagerSettings {
  presets: Record<string, {
    disabled: string[]
    groups: Array<{
      name: string
      description?: string
      patterns: string[] // exact names from the settings UI; older `*` wildcards still match
      loading?: "always" | "ondemand" | "off" // omitted means "ondemand"
      disabled?: string[] // members disabled only inside this group
    }>
  }>
}
```

### 3.2 优先级

从高到低：

1. DSH 其他安全 restriction / guard；
2. 本插件 `disabled`（Preset 级）与组级 `disabled`；
3. `off` 组整组隐藏；
4. `ondemand` 组默认隐藏；
5. `tool_list(group)` 打开该按需组（当前会话一直可用）；
6. 原始 Preset 工具目录。

显式 disabled 永远不能被临时曝光反向开启；`always` 组的普通成员直接声明，只有它的 `disabled` 成员被拒绝。PTC 的 `run_code` 永远不会进入 deny 集合。`tool_list` 注册在 host 全局层；没有任何有效按需组的 Preset 会把它 deny 掉。

### 3.3 `tool_list` 语义

- `tool_list({ group: "GitHub MCP" })`：按名称打开该组，该组全部工具立刻可用，直到当前 Agent 结束或该组被删掉；
- 每个 Agent 独立应用打开状态，不跨会话共享；成功调用由 Session 事件日志持久记录，同一 Session 重启恢复时重建状态；
- 默认模式下可配置 `keepAfterCompaction`：每个成功结束的 `compaction/end`（无 `error`）把打开集合收窄到最近使用的 N 个，其余重新收起。最近使用按组内工具最后一次成功调用排序（原生 `tool/call`+`tool/result`，PTC `tool/ptc-dispatch`），从未调用过的组按最后一次成功 `tool_list` 的时间排序；**排序只在当前压缩区间内进行**：只有在上一次压缩之后被打开/重新打开或使用过的组才是候选，跨区间闲置的组会被关闭，`0` 即每次全部关闭。省略＝不裁剪。折叠在整段日志上一次完成（而非增量修补），因此重启恢复、fork 前缀与在线裁剪得到同一结果；裁剪后下一条目录消息会说明「压缩后早先打开的组已被重置」。收窄必须在 `session/event` 收到 `compaction/end` 时立即执行：DSH 的 `agent-loop` 在 `agent/pre-step` **之前**调用 `tools.resolve()`，若只挂在 pre-step，压缩后的第一个请求仍会按旧集合声明工具（首版实测即为此现象）；`tools.resolve()` 的包装器也再调用一次作为兜底，游标保证不重复计算。MCP 模式没有打开状态，不应用该策略；
- `tool_list` 注册在 host 全局层，这样 PTC 生成 SDK 能绑定它；没有任何有效按需组的 Preset 用 restriction 隐藏；
- PTC 模式应在 `run_code` 内调用 `await tools.tool_list({ group })`；
- 按需组说明不走 `systemPrompt.section`。所有 Preset（含极简模式的 `complete: true` persona）都在 `agent/pre-step` 写入一条 skill 式的持久 user 角色 `<system-reminder>` 目录；目录为每个 `ondemand` 组列出实际工具数量和完整工具名；
- 只有至少匹配一个当前真实且未被任何层级禁用的成员的 `ondemand` 组才是有效组。空组或仅含关闭工具的组不进入目录、不能通过 `tool_list` 打开，且当某 Preset 没有有效按需组时会隐藏 `tool_list`；
- 工具状态互斥：一个工具只能是常驻（未分组、常驻组成员）、按需（按需组成员），或关闭（Preset 级关闭、关闭组成员、组内禁用）。组内 `disabled` 只影响本组，Preset 级 `disabled` 不得与任何组 `patterns` 重叠；WebUI 不提供已关闭或被其他组占用的工具；Host 保存接口拒绝关闭工具入组和跨组重复；
- 每个组有 `loading: "always" | "ondemand" | "off"`（缺省 `ondemand`）。`always` 成员按未分组工具规则直接声明（组内 `disabled` 除外）；`ondemand` 走 `tool_list`；`off` 整组不声明但保留成员与 `disabled`，切回后恢复。MCP 模式下 `always` 声明、`ondemand` 只出现在 `tool_find` 目录、`off` 从可调用集合移除；
- 旧 wildcard 配置在编辑时投影为当前实际成员的精确工具名。运行时对尚未修复的重叠配置按组顺序 first-match，确保目录中一个工具最多出现一次；
- WebUI 和 Host 保存接口都禁止保存空组（按未禁用成员计算）。旧配置中的空组或冲突组仍会在设置页中标为无效，供用户修复或删除；
- 保存校验与设置页必须读**同一份**工具目录：standing composition 与 Agent 作用域注册（探针 + 运行中 Agent 观测）的并集。只读 standing 会把 `@deepseek-ai/dsh-schedule` 注入每个 root Agent 的 `schedule_*`、以及 `modelSelectionSettings` 注入的 `subagent` 判成不存在，从而拒绝一个页面能列出、运行时也能正常打开的组。只有真正读不到 standing composition 时才跳过该校验。
- 但这份并集不包括**部署级未限定库存**：它是为 dsh-browser-cdp 这类 Agent 级懒注入注册补的全量名单。Preset 的 composition rows 里启用了自己的 `@deepseek-ai/dsh-tool-registry-native` 根时（内置 `chat` 用它的 `allow` 只留 `web_search` / `web_fetch`），该根替换了部署根，未限定库存里的名字被 `allow` 过滤、Agent 永远拿不到，页面也不得把它们算进目录。`buildSnapshot` 按 rows 传入 `hostInventory: false`，`visiblePresetToolNames` 与自动分组 / 建议分组读同一份过滤结果；没有自有根的 Preset 照旧并入库存。
- **插件按需**（`ToolSchemaView.pluginOnDemand`）：只在部署级未限定库存里出现、任何 scope 读（standing composition、探针、live baseline）都没返回过的工具，不再计入常驻。它们由插件自己按 Agent 状态注入（`AgentToolRegistry` 的 per-Agent `added` 名单，或 `tools.include()` 的闭包可见性），DSH 没有「按需披露」的正式元数据，只能从「未限定库存 − 任何 scope 可见」的差集推断。`observedSchemasFor` 在并入库存时给这类新名字打标；`createPresetCatalog.schemasFor` 对探针/实时已见的名字清掉标记，`buildSnapshot` 对 standing 已见的名字清掉。页面以「插件按需」徽标、筛选与统计卡展示，`presetTokenStats` 的 `pluginOnDemandTools` / `pluginOnDemandTokens` 单独入桶，不再计入 `alwaysOn*`。全局 `tools.register` 的 `remote_list_hosts` 仍是常驻。插件按需工具仍可照常分组或关闭：`eligibleGroupTools` 不排除它们，`policy.disabled` 与各组的 `loading` / `disabled` 照常生效。

### 3.4 MCP 模式

`mode: "mcp"` 不是“按组/按工具启用”，而是**把“声明”和“调用”拆开**：

- **声明集合**（模型每步读到的工具表）：常驻工具 + `always` 组成员 + `tool_find`；`ondemand` 组内工具与 `off` 组都不出现。
- **调用集合**（宿主按名派发能解析到的工具）：常驻工具 + `always` 组成员 + `ondemand` 组内工具（未 `disabled`）；`off` 组与组内 `disabled` 被移除。

组名与描述由一条 notice 注入，`tool_find({ group })` 只读地返回整组每个工具的完整 JSON Schema，读取本身不改变任何会话状态。

实现落点（以下 1–4 是 DSH 0.2.x 的路径；DSH 0.3.x / 0.4.x 的等价路径见 §2.2.3）：

1. `tools.resolve()` 的包装返回自定义 `ResolvedToolSet`，其 `view()` 给出 `ReachableView`：`Symbol.iterator` / `size` / `keys` / `values` / `entries` 只列声明集合，`get` / `has` 额外命中组内工具。DSH 读声明时靠迭代，原生派发靠 `tools.executable()` → `get()`，两条路自然分开。
2. 不调用 `restrict()`：组内工具必须留在注册表里才能被 `get()` 命中；`disabled` 由步骤集合与 guard 双重拦截。
3. `tool_find` 只在至少一个 Preset 处于 mcp 模式时注册，全部切回按需组后即注销；`tool_list` 在 mcp 模式下移出步骤集合（注册不删）。
4. 组为空 → 不进目录；组内有已关闭工具 → 该工具仍被 guard 拒绝；组名重复 → 归第一个命中的组。

### 3.4.1 PTC 传输下的同一条路（0.2.x）

PTC 不给模型看 JSON 工具表，而是按 `tools.schemas(agent, toolSet)` 为每个名字生成一份**程序内绑定**：`await tools.<name>(...)` 里名字不存在就是 `TypeError`。宿主里这两次读取（渲染 SDK 文本的 `definitions()` 与生成绑定的 `schemas()`）原本共用一次 `view().values()` 遍历，所以 `ReachableView` 把组内工具排除出 `values()` 之后，它们在 `run_code` 程序里就没有绑定——1.5.0 在 PTC Preset 上不可用的根因就在这里。

1.5.1 把宿主这两个方法拆开：

- `definitions()` 原样不动，继续只读声明集合 → 生成的 SDK 文本里没有组内工具，模型看不到，靠 `tool_find` 取 schema；
- 包装 `ToolsService.prototype.schemas()`：调用带 `toolSet`、且该 scope 选中的执行器有 `renderSdk`（即 PTC）时，改用步骤集合的第二面——所有可执行工具的完整 definition（复用宿主自己的 `projectToolSchema`，参数与返回值 schema 都真实，不降级成空壳）。

全宿主只有 PTC 的绑定循环带 `toolSet` 调 `schemas()`，原生派发走 `executable()` → `get()`，所以这条桥只影响 PTC，MCP 模式在两种传输下的节省都不变。

## 4. 关键实现陷阱

### 4.1 不要只过滤 prompt schema

只在 `system-prompt/assemble` 删除 `assembly.tools` 并不等于权限控制：历史/恶意模型仍可能猜工具名直接调用。必须使用 `tools.restrict()` 或 guard，让 lookup 和 dispatch 同步拒绝。

### 4.2 不要用一个代理工具执行所有隐藏工具

可以设计 `tool_call({name,args})` 代理，但它会：

- 绕过原工具 schema 的模型侧参数约束；
- 让权限、审批、调用卡片和 telemetry 都聚合到代理名；
- 使历史中的工具身份不稳定；
- 增加手工 dispatch 复杂度。

“先发现，再让原工具 schema 在下一 step 出现”更符合 DSH 的原生 registry 设计。

### 4.3 `restrict()` 只接受已知 inherited tool 名

它会拒绝 unknown、scope-local 和 reserved transport 名。实现必须：

- 在 host/global 层注册 `tool_list`（与 `skill` 一样进入 PTC SDK 的继承面），再 snapshot inherited baseline，并排除 `tool_list` / `run_code`；
- 没有按需组的 Preset 用 `restrict({ deny: ['tool_list'] })` 隐藏它，避免无关会话看到空的 discovery 工具；
- 只对 baseline 中真实存在的名字构造 deny；
- 监听 `tools/change`：先暂时卸下 restriction 再重读 baseline，避免把已隐藏的工具当成“已消失”；刷新期间抑制重入，防止自己的 restrict/register 再次触发刷新；
- 每一步 `tools.resolve()` 之前、`agent/pre-step` 里以及 `tool_list` 打开组时，再用 live `schemas(agent)` 核对一次 baseline（一次 map 遍历）：快照只靠事件刷新会漏掉落在 `install()` 与 `tools/change` 之间的注册，过期快照会让按需组解析为 0 个工具、从目录消失，组内工具却一直可见，直到重启重建快照；只在出现新名字时采用，收缩交给 `tools/change` 的防抖刷新；
- 若仍撞上 unknown-name 错误，从诊断文本解析 `known global tools` 后重试交集；
- scope-local 名无法用 `restrict()` 隐藏：0.2.2 之前由提示词过滤兜底，0.2.2 起改由 `tools.resolve()` 的 per-step 过滤兜底（见 2.2.1）；两者都失效时保留 guard 拦截并告警一次。

### 4.4 PTC 模式需单独定义产品语义

PTC 模式模型表面只见 `run_code`，但生成 SDK 仍包含所有可见 end-capability tools。restriction 仍有效，也会缩小 SDK。`tool_list` 必须注册在 host/global 层，才能进入 PTC 的继承面并成为 SDK binding；按 Agent 的 scope-local 注册对 `schemas(agent)` 可见，但不会稳定出现在 PTC 系统提示的 SDK 里。模型应在 `run_code` 内调用 `await tools.tool_list({ group })`。若希望 PTC 模式也把 `tool_list` 作为原生 discovery tool 与 `run_code` 并列，需要 DSH 为 mixed presentation 提供更细粒度机制。

### 4.5 Prompt guidance 可能残留

DSH 内置文件/Web 等工具 guidance 会通过 `ctx.tools.get(name, scope)` 判断可见性，所以 restriction 后说明会消失。第三方插件若无条件注册 guidance，schema 虽隐藏但文字可能仍占上下文；平台层可未来引入“tool-owned guidance metadata”，或要求第三方遵循条件渲染约定。

极简模式 persona 配了 `complete: true`：`assemble()` 的 waterfall 仍会跑，但随后把 complete 段恢复成唯一系统提示，其它 `systemPrompt.section` 全部丢掉。本插件因此不往系统提示里写组名单，而是对齐 `dsh-tool-skill`：在 `agent/pre-step` 追加一条 `source.kind = tool-manager-catalog` 的持久 user 消息。每条 entry 保存组名、描述和实际工具名；digest 也覆盖这三项，因此成员变化会触发替换目录。可见目录未变则不重发；有效组被删光或变空且曾经发过则追加清空目录。`tool_list` 是全局一份 schema，description 不带组名；当前会话可用的组名和成员只出现在这条 catalog 里。旧消息缺少工具名字段时按空列表读取，以兼容升级前会话历史。

## 5. WebUI 与持久化选择

当前实现：

- `settings.section` 新增「工具管理」页面；
- Host 使用独立的 `$DSH_HOME/tool-manager.json`，也可由 `DSH_TOOL_MANAGER_CONFIG` 指定路径；
- 同源 HTTP endpoint 提供 snapshot/save；
- 保存携带文件存储 revision，拒绝 stale write，并以临时文件原子替换；
- WebUI 不直接编辑 `agent.cordis.yml`，因此绝不会损坏 shipped preset；
- 设置页支持搜索、常驻/按需/插件按需/关闭筛选、组内筛选勾选、以及 orphan disable 清理；
- 设置页按 DSH 的 4 字符/token 口径显示工具与分组的常驻 token 估算：工具行显示单工具 schema 价格（已关闭工具显示开启后的潜在值），组标题显示「组内 schema − 关闭态目录行」的收起净省，`off` 组改为「已关闭 N 个工具」而不显示 token，五个统计卡片各自附带 token 小字（总量合计、分组收起可省、常驻每轮、按需 schema 合计、已关闭关闭可省），悬停说明写出「按需工具 schema 毛额 − 关闭态目录行 = 分组净省」的完整算式；
- 设置页支持把当前 Preset 的整份策略（全部组，含每组 `loading` 与 `disabled` + 关闭清单 + `keepAfterCompaction`）复制到多个其他 Preset：目标配置整份覆盖，按目标实际工具裁剪组员、跳过空组，只修改页面草稿，保存时仍走同一份 `/save` 校验；加载模式（`mode`）属于目标 Preset 自身，复制既不继承源、也不重置目标，页面在复制对话框里写明并逐行标出目标保留的模式；`keepAfterCompaction` 属于策略而非加载方式，随源一起复制（源未设置时清空目标旧值），确认时草稿由 `copiedDraftPolicy` 从 `policyPayload` 统一投影生成；不引入全局策略桶，也不改变 `tool-manager.json` 的 `presets` 结构；
- 设置页支持一键重置当前 Preset 的整份策略：清空全部组和关闭清单，恢复为所有工具常驻、未分组，加载模式与 `keepAfterCompaction` 保持不变；同样只修改页面草稿，保存后生效；
- 生成模型的入口放在两个会发起模型请求的对话框里（「自动分组」确认框、「手动分组」对话框的「自动生成名称和描述」上方），两者改同一个设置：`tool-manager.json` 里的全局 `generation` 字段，不属于任何 Preset。选择器不提供“跟随默认”这一类占位项，而是永远显示一个具体模型：没配置时显示 `agentDefaultModel` 当前的模型，与旧版本行为一致。推理强度下拉显示的是**当前生效的档位**：跟随默认模型时，`agentDefaultModel.currentSelection()` 带着它自己的 `reasoningEffort`（本机是 Max），插件就照着它跑，所以下拉里选中的也是 Max——显示“默认”而实际发 Max 会立刻对不上。下拉里仍保留「默认」这一档，表示不额外指定、交还给模型自己；在默认模型上它等价于该模型当前的档位。`generation` 有两种形态：完整的 `{provider, model}` 固定一个路由，只带 `reasoningEffort` 则表示继续自动跟随默认模型、仅覆盖它的推理强度；选「默认」就把这个字段清掉。对话框里的模型名与档位名都取自目录（查不到才退回 id），并与选择器读同一个“生效值”，所以句子和下拉永远写同一个档位。换模型时档位不会丢：新路由也声明这一档就原地保留，否则先看它的 `defaultEffort`，再按“两个列表都按由低到高排列”做相对位置映射（Off → 最低档、Max → Max）——早先“新模型没声明就丢掉”的做法会让档位掉回默认模型的 Max，正好是最慢的一档。候选列表来自 Host 的 `llm.listProviders()` / `llm.listModels()` / `llm.resolveModelInfo()`，只列出当前可用的路由——某个 Provider 的目录读不出来时单独报错而不清空选项；生成时 Host 重新校验一次，模型或 Provider 已失效就回退到默认模型并在页面与结果里写明原因，推理强度不在该模型声明的档位时改用它的默认档或不发送该参数（LLM 服务会拒绝未声明的 effort）。选择随页面草稿即时写入配置文件：改完立刻走 `POST /tool-manager/api/generation`（不带页面 revision，只改 `generation`，由 config store 的写队列与下一次「保存」串行化），响应带回新的 revision，页面用它更新快照，之后的「保存」不会因这次写而判成 stale。老的页面不带 `generation` 键时仍视为“没改”，只有显式 `null` 才表示清空。
- 界面文案跟随 DSH「设置 → 通用 → Language」，支持中文 / English / Русский。客户端在 `src/client.js` 内注册 `tool-manager` 命名空间的 `zh` / `en` / `ru` 三份字典，中文原文作为 key，`tr()` 先走 `ctx.locale.bind()`，没有 locale 服务时回退中文；slot 注册声明 `locale` 并使用 thunk label，切换语言后无需重载插件。所有文案都在渲染时求值：帮助气泡这类长文本改为函数返回，避免模块级常量把加载时的语言冻结下来（`tests/i18n.test.mjs` 用 TypeScript AST 守住这条）。locale 绑定与字典注册各走一个 `ctx.effect`，卸载时清掉绑定、重复注册同一命名空间只记日志而不阻断挂载。自动命名 / 自动分组的默认提示词按当前语言生成英文 / 俄文名称与描述。Host 侧 `src/i18n.ts` 用同一套中文 key 翻译生成错误、超时 / 中止提示和两条注册表通知，请求语言取自客户端发送的 `Accept-Language`；通知对象额外带 `messageKey` / `params`，WebUI 用当前语言渲染，因此已存在的横幅也会跟随切换。

生产版仍可：

- 给包生成 Typert Host/Remote artifacts，并让 client contribution 通过 `ctx.remote.toolManager` 调用；
- 增加 settings change / tools change 的事件订阅，替代手动刷新；
- 显示来源（插件 row、MCP server）需要 registry 增加 registration metadata，因为当前 `ToolDefinition` 没有标准 owner/source 字段。

## 6. “关闭插件/MCP 进程”扩展路线

若用户真正目标还包括减少资源常驻，建议分阶段：

### A. Preset row authoring（静态，推荐）

新增受保护的 Host API：

1. 只允许修改 `trust: user` 的 Preset；
2. shipped preset 必须先 `agentPresets.copy()`；
3. 用 Loader YAML AST/官方 authoring helper 修改 row 的 `disabled`；
4. 原子写入、mount validate；
5. 修改只影响之后建立/加入新 standing generation 的 Session；已有会话不热切换 composition。

这适合永久关闭某类 tool plugin 或整个 MCP client row。

### B. Lazy MCP（资源级按需）

让 MCP bridge 分成：

- 轻量目录：缓存/声明服务器与工具元数据；
- 第一次曝光或调用时建立 transport；
- idle timeout 后断开；
- schema identity 保持稳定。

这需要修改 MCP client 本身；仅在上层过滤 schema 无法停止其连接 supervisor。

## 7. MVP 验收标准

- WebUI 能列出所有 Preset 及各自实际工具 schema；
- 关闭工具后，live Agent 下一 step 不再看到也不能调用它；
- 按需组工具默认不进入模型 schema；常驻组成员直接进入；关闭组和组内禁用成员不进入；
- `tool_list` 能列组并打开目标组；
- 打开仅影响当前 Agent，该会话内一直可用；
- MCP 工具可用 `mcp__server__*` 分组；
- settings 在重启后保留；
- shipped preset 文件从不被修改。

## 8. 当前实现已补强 / 仍待生产化

已补强：

1. 监听 `tools/change`，MCP 动态 tools/list 或插件 HMR 后刷新每个 Agent baseline；
2. 设置页提示并一键清除 orphan disable；旧配置中的空组在草稿中标记为无效，必须补选工具或删除后才能保存；
3. `tool_list` 支持 `query`，大组只返回 preview + 截断列表；
4. 打开后的组在当前会话一直可用，重启恢复同一 Session 时从成功的原生/PTC 工具事件重建；fork 沿用 fork 点之前的开放状态，fork 点之后父 Session 新打开的组不带入；策略更新不取消正在执行的工具；
5. 自动命名和自动分组在执行前显示确认框，并允许配置 5–600 秒请求超时（默认 60/120 秒）；Host 校验范围，超时及供应商中止会返回明确错误；
6. 自动命名和自动分组可单独指定 Provider + 模型 + 推理强度（不指定就用 DSH 当前的默认模型，推理强度也能单独调）；所选模型失效时回退到默认模型并明确提示，而不是静默使用或直接失败；
7. 自动命名和自动分组没有真实 DSH 会话，但 `llm.stream()` 会带一个固定、不透明的 `sessionId` 作为 Provider 路由键：OpenCode Go 这类网关缺少会话键会直接 400，OpenAI 系也会用它做 `prompt_cache_key`；固定值让重试、重复生成和 Host 重启保持同一后端与同一段提示缓存。

仍待：

1. Typert Remote 替换 HTTP API，并订阅 settings/tools 变化；
2. E2E：真实 Agent 两个连续 step、两个并行 Session、PTC preset、MCP 重连；
3. WebUI 国际化、可访问性和大目录虚拟列表；
4. 工具来源（插件 row / MCP server）元数据，需 registry 先提供 owner 字段。
