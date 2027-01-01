---
topic: DSH 0.4 扩展点变化与本仓「循环滚动迭代」的新抓手
intent: 回答 0.4 如何让后续定制/扩张更简单、哪些新机制可承接滚动迭代，以及应用层哪些自研协调可以借力减薄
---

# DSH 0.4 扩展点变化与本仓「循环滚动迭代」的新抓手

> 基线：`vendor/dsh` 钉在 `dsh-v0.4.0-rc.2`（`docs/architecture.md:70`）；本仓 0.6.0 的 0.4 迁移明确「只恢复可运行，不接新能力」（`notes/implemented/architecture/2027-01-01-dsh-040-migration-and-boundaries.md:9`）。
> 结论先行：0.4 对扩展作者的主要变化，不是多出一大批新槽位，而是把若干**已有能力拆成可独立组合的服务/包**，并在宿主侧补了几个可借力的任务级原语。对「滚动迭代」，0.4 提供的是**零件**（辅助模型槽、会话搜索、fork 历史、progress 提示、AgentHandle/Job 生命周期），不是**协调器**。最接近原生循环的 `goal` + `goal-round-driver` 是 0.3 就有的，且被本仓默认预设刻意收起；dream/growth/routine/dispatch 的策略与状态机仍需保留。

## 一、口径：什么算 0.4 新增，什么只是迁移

- 只读比较 `dsh-v0.3.0-rc.4` 与 `dsh-v0.4.0-rc.2` 的文件增删和 `packages/*/package.json`；只有 0.4 才出现的包/文件才算新增语义。未改 `vendor/dsh` 状态，未实施任何接入。
- 与本题相关的新增包：`dsh-client-commands`、`dsh-client-input-trigger`、`dsh-client-ui-code-viewer`、`dsh-auxiliary-model`、`dsh-session-search`（含 sqlite provider）、`dsh-progress-updates`、`dsh-exec-host-policy`、`dsh-util-text-detection`、`dsh-util-text-secrets`、`dsh-typert-api-extractor`、`dsh-client-ui-worktree` 等。
- 但 `client-commands`/`input-trigger` 的**语义**在 0.3 的 `ui-commands`/`ui-input-trigger` 已存在；0.4 主要是拆包。`ui-session-panel`/`ui-sidebar-right`/`ui-plugin-manager`/`ui-workspace` 也不是新包，只是重构或加座。
- 仅破坏性/行为迁移：Cordis 关联键冒号、event options、`std:timer`、`agentCarrier`→`scopeTarget`、`workspaceFiles` 显式 `hostId`、team 默认、compaction 压力、fork 继承、文本文件 0644、`newFilePreview` 移除。这些不提供新扩展点，但改变默认行为或类型面。

## 二、0.4 的扩展接口面

### 2.1 客户端

- **`dsh-client-commands`（拆包，不是新语义）**：0.3 的 `ui-commands` 已提供 `ctx.commandUi.register/decorate` 与 `popupSelect/action`；0.4 把服务定义抽到独立包，`ui-commands` 只做 provider，自定义组合必须先挂 `client-commands` 再挂 `ui-commands`（`vendor/dsh/packages/client/commands/README.md:26-39`；`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.2/client-commands/guide.md:12`）。`popupFor` 现在只暴露 `dismiss()`（同上 `guide.md:17`）。生命周期仍随插件 `ctx.effect`；本仓已通过 `CommandUiContract` 镜像使用 `register`（`/ask`）与 `decorate`（`/routine`）（`packages/dsh-smart-assistant/src/client/conversation/composer-controls.tsx:323-327,360-410`），无需迁移。0.4 对命令 API 的增量只是服务定义拆包；input-trigger 侧另加 `refreshAfter` 类小 API。这不是新的命令能力（命令 API 见 `vendor/dsh/packages/client/commands/src/types.ts:91-123`）。非实验。
- **`dsh-client-input-trigger`（拆包，不是新语义）**：0.3 的 `ui-input-trigger` 已有 `InputTriggerService`、每 Session controller、`ClientSessionContext` 与 `onPick/matchEnter`；0.4 只是把服务移到独立包，菜单包不再提供 `inputTriggers`（`vendor/dsh/packages/client/input-trigger/README.md:28,40`；`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.2/input-trigger/guide.md:12`；`vendor/dsh/packages/client/input-trigger/src/types.ts:138,272`）。候选源注册仍全局、菜单状态按 Session；回调每次收到 `ClientSessionContext`。0.4 新增 `CandidateRequest.refreshAfter` 供候选源安排下一次查询（`vendor/dsh/packages/client/input-trigger/src/types.ts:233`）。本仓目前没有用 `inputTriggers`，`/routine` 走的是 Host 命令 + client decoration；`@` 引用可另开一条源。非实验。
- **`ui-code-viewer`（新包，工厂是新的）**：0.4 把只读 CodeMirror 抽成根作用域 `code.viewer` 工厂，任何 UI 插件可用 `renderFactorySlot('code.viewer', props, { fallback })`，支持行号、文件内搜索、复制、diff、增量追加、滚动定位（`vendor/dsh/packages/client/ui-code-viewer/README.md:12,28-30`）。`newFilePreview` 开关被移除，代码预览总是 CodeMirror（`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.1/new-file-preview-removal/guide.md:12`）。杠杆是不用自己打包 CodeMirror；但本仓 `SourceLinkedReader` 现在用 `<pre>` 并带自定义逐行高亮、行号、双栏（`packages/dsh-smart-assistant/src/client/reader/source-linked-reader.tsx:10-30`），`code.viewer` 没有逐行注解 API，替换会丢核验语义，只能用于「原始代码文件预览」这一类场景（推断）。非实验。
- **`ui-session-panel`（既有，0.4 只加环境行）**：扩展座 `conversation.session.panel.section`、`sessionPanelActivities` 在 0.3 已有；0.4 增加 Environment/主文件夹行与 Workspace 编辑联动（`vendor/dsh/packages/client/ui-session-panel/README.md:53-55,64`）。本仓默认在 `packages/dsh-smart-assistant/patches/executive-shell.patch.yml:81` 关掉 `ui-session-panel`，所以这些活动座在默认组合不可达；不能把 routine/dream 的可见性押在它上面。非实验。
- **`ui-sidebar-right`（既有，0.4 改 Workspace/环境）**：扩展座 `ctx.sidebarRightTabs.register`、`sidebar.right.pane.tab`、`sidebar.right.tab.guide` 在 0.3 已有；0.4 把 Workspace 环境带进 `workspace/follow`，增加 `workspace.edit`/Edit workspace 对话框（`vendor/dsh/packages/client/ui-sidebar-right/README.md:83-92`；`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.1/workspace-client-environments/guide.md:12`）。本仓阅读器已用这些座（`packages/dsh-smart-assistant/src/client/reader/reader-tab.tsx:532-537`），无需迁移；0.4 没有给本仓新增可用的右栏座。非实验。
- **`ui-worktree`（新客户端包；服务 0.3 已有；实验性）**：新包给新 Session 提供 New worktree、创建卡、清理/恢复，依赖 `ctx.worktrees`，由 forge bundle 挂载（`vendor/dsh/packages/experimental/client-ui-worktree/README.md:12,28`）；worktree 服务只对 Git checkout 有效，创建/进入/退出受现有 sandbox 约束（`vendor/dsh/packages/experimental/worktree/README.md:12,35`）。本仓默认不挂 forge/worktree，个人 desk 通常也不是 Git 仓（推断），直接用途很小。实验性：是。
- **`ui-plugin-manager`（既有，0.4 改目录/列出规则并新增两个 root slot）**：配置页座 `plugins.item`、`plugins.bundle.config`、`plugins.row.config`、`plugins.detail.*`、`plugins.tab` 在 0.3 已有；0.4 增加 `listedInPlugins` 统一规则与推荐目录（`vendor/dsh/packages/boot/plugin-manager/README.md:48`；`vendor/dsh/packages/client/ui-plugin-manager/README.md:100-138`）。0.4 还新增两个 root slot：`plugins.bundle.settings` 与 `plugins.section.detail`（`vendor/dsh/packages/client/ui-plugin-manager/src/client/slot-contract.ts:304,339`；`vendor/dsh/packages/client/ui-plugin-manager/src/client/PluginManagerPage.tsx:70,870`；`vendor/dsh/packages/client/ui-plugin-manager/src/client/PluginDetailShell.tsx:3,125`）。本仓默认禁用 `ui-plugin-manager`（`packages/dsh-smart-assistant/patches/executive-shell.patch.yml:13`），这些座只在 power-user 组合可用；`plugin_manager` 工具每个 action 需 danger-full-access（`docs/architecture.md:74`），不能作为无人值守自我迭代的安装通道。非实验。
- **`ui-workspace` 环境（既有，0.4 加文件夹/对话框座）**：0.4 增加 `workspace.dialogs.directoryFlow` 洞、`workspace.edit`、`ctx.uiWorkspace.editProject`、`sidebar.workspaces.header.action` 等（`vendor/dsh/packages/client/ui-workspace/README.md:45,143-149`）；但默认 Cabinet 用 Action Board 替换原生 WorkspaceBrowser，且 `session-environment` 关闭（`notes/implemented/architecture/2027-01-01-dsh-040-migration-and-boundaries.md:31-33`；`notes/implemented/architecture/2027-01-01-cabinet-040-default-boundaries.md:18`）。这些座在默认组合不可达；要启用先解决 Workspace ID 固化与多文件夹写根授权（`notes/implemented/architecture/2027-01-01-cabinet-040-default-boundaries.md:18,34`）。非实验。

**客户端扩展面一览**

| 接口面 | 0.4 性质 | 默认组合可用性 | 对本仓的判断 |
|---|---|---|---|
| `dsh-client-commands` | 拆包重构，命令 API 未变 | 活跃 | `register`（/ask）与 `decorate`（/routine）都已用；不是新语义 |
| `dsh-client-input-trigger` | 拆包重构，触发器语义未变 | 活跃 | 未用；可作为 `@` 引用入口，不是协调器 |
| `ui-code-viewer` | 新包 + 新工厂 | 活跃 | 只适合原始代码预览；逐行高亮/双栏不能直接替代 |
| `ui-session-panel` | 既有 + 环境行 | 默认禁用 | 活动座不可依赖；不要押可见性 |
| `ui-sidebar-right` | 既有 + Workspace 环境 | 活跃 | 本仓阅读器已用；无新增可用座 |
| `ui-worktree` | 新客户端包，实验性 | 未挂载 | 需 forge/Git checkout；个人 desk 不适合 |
| `ui-plugin-manager` | 既有 + 新增 `plugins.bundle.settings`/`plugins.section.detail` root slot | 默认禁用 | 仅 power-user；不是无人值守安装通道 |
| `ui-workspace` 新座 | 既有 + 文件夹/对话框座 | 原生 UI 被替换 | 新座不可达；启用先做身份/写根授权 |

### 2.2 宿主/服务

- **`dsh-api-workspace-files`（既有，0.4 改签名）**：六个 RPC 现在都取 `(sessionId, WorkspaceLocation{path,hostId?}, ...)`；`WorkspaceFileScope.roots` 取代 `workspaceRoot`；Host 侧 `workspaceFiles.scopeOf(sessionId)` 给其他服务复用授权范围（`vendor/dsh/packages/api/workspace-files/README.md:28,43`；`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.2/explicit-hostid-workspace-files/guide.md:14-16`）。它只按 Session 的授权根做文件读取，没有 Cabinet 的 IFC/密级/回执分类；对本仓阅读器的交付物/核验路径不是替代品（推断；同 `notes/implemented/architecture/2027-01-01-dsh-040-migration-and-boundaries.md:23` 对 `sessionSearch` 的取舍）。非实验。
- **`dsh-session-search`（新，流式命中 + highlight）**：新服务 `ctx.sessionSearch`：`stream(query)` 增量发 `matches`/`done`，命中带 `snippet` 与精确 UTF-16 `highlights`；`search()` 是收集器；`searchSession()` 查单会话（`vendor/dsh/packages/session-search/session-search/README.md:12,38`；`vendor/dsh/packages/session-search/session-search/src/types.ts:59-93,158-168`）。Web Remote 用 `session/searchStream` 取代 unary `session/search`（`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.2/session-search-remote-stream/guide.md:12`）。但它是 trusted Host capability，没有内建调用者授权，调用方必须自己做 principal/workspace/archive 过滤（`vendor/dsh/packages/session-search/session-search/README.md:85`）。本仓 `session_recall` 继续走 `sessionQuery`，因为新结果缺少 `header`/`bestMatch` 与污点/密级/归档分类（`notes/implemented/architecture/2027-01-01-dsh-040-migration-and-boundaries.md:23,45`）；`session-search-sqlite` 默认关闭（`packages/dsh-smart-assistant/patches/cabinet-core.patch.yml:304`），且默认索引 thinking（`vendor/dsh/packages/session-search/session-search-sqlite/README.md:40-45`）。服务本身非实验；可选的模型搜索工具包是 experimental 且默认关闭。
- **`dsh-auxiliary-model`（新，任务槽）**：新服务 `ctx.auxiliaryModel`；第三方 bundle 用 `AuxiliaryModel.bindSlot(ctx, {id,label,defaultModel,defaultEffort})` 声明任务，调用 `slot.resolve(primary, signal)` 后把 route/configure 交给 `ctx.llm.prepareCall`；任务可设 `primary`/`auxiliary`/固定 provider+model，无服务时回退 primary（`vendor/dsh/packages/llm/auxiliary-model/README.md:32,62-66`）。第三方 bundle 需要自己的 `auxiliary-model-<task>` 偏好行；缺行会警告并用声明默认值（同上 `:64`）。杠杆是把「任务级模型选择 + 共享候选 + 设置页」从应用层拿走；对本仓 DREAM 的三级路由（livePrimaryAgent → modelProfile → agentDefaultModel，`packages/dsh-smart-assistant/src/host/dream-coordinator.ts:4,1189-1210`）是最直接的减薄点。但无服务时仍要调用方提供 primary；任务 UI 受 `ui-plugin-manager` 隐藏影响，默认用户看不到（推断）。非实验。
- **`dsh-progress-updates`（新，但只是提示词段）**：新包只注册 `behavior:progress-updates` system prompt 段，要求模型在开始/检查点发 1–2 句进度；不注册工具/服务/状态（`vendor/dsh/packages/context/progress-updates/README.md:26-36`）。它不在 Cabinet 三个预设里（`packages/dsh-smart-assistant/patches/cabinet-core.patch.yml:28-116` 的 preset 插件列表无此行），且默认边界把 `progress-updates` 列入「第二波不自动落地」（`notes/implemented/architecture/2027-01-01-cabinet-040-default-boundaries.md:35`）。杠杆仅是「让长任务可读」，不是可观测性/状态机；没有结构化进度，也没有 UI 卡片。非实验。
- **`dsh-exec-host-policy`（新，实验性）**：新实验包让 Session 的工具调用在注册的 execution host 上运行，`ctx.execHostPolicy` 记录 allowed hosts/current host；`style` 支持 switch/parameter/prefix；没有 shipped surface 给一个 Session 多台机器（`vendor/dsh/packages/experimental/exec-host-policy/README.md:12,28,53,73,227`）。对本仓的本地文件/密级/席位授权模型是新增维度，不是减薄；要接必须先重做 remote 路径的授权与 IFC（推断）。实验性：是，需显式组合。
- **`dsh-util-text-detection` / `text-secrets`（新工具库）**：`isBinary`/`decodeText` 按 Git 规则（前 8000 字节 NUL）判文本；`CredentialScanner` 按格式找凭据并给范围；两者都不注册服务、不保持全局状态（`vendor/dsh/packages/util/text-detection/README.md:12`；`vendor/dsh/packages/util/text-secrets/README.md:12`）。本仓 `src/core` 零 `@deepseek-ai/*`（`docs/architecture.md:20,35`），现有二进制判定是扩展名表（`packages/dsh-smart-assistant/src/core/verify/document-reader.ts:53`），密钥正则在 `packages/dsh-smart-assistant/src/core/roster/integrations.ts:20` 与 `packages/dsh-smart-assistant/src/core/growth/sleep.ts:475`；若要复用只能放宿主适配层并做语义对齐（Git NUL 规则 vs 扩展名表），收益低（推断）。非实验。
- **`typert-generator` / `api-extractor`（构建期工具，不是运行时扩展）**：`dsh-typert-generator` 在构建期把公开 TypeScript 类型变成 Typert schema/声明，包通过 `./typert`/`./client/typert` 选择加入，生成不在 live session 运行（`vendor/dsh/packages/typert/generator/README.md:12`）。`dsh-typert-api-extractor` 是 0.4 新增的私有 API map 证据工具，读取 Typert 的 Host/Client 分析，不创建 TS Program、不执行被分析代码、不注册 Cordis 插件（`vendor/dsh/packages/typert/api-extractor/README.md:12,28`）。给谁用：DSH 包/仓库维护者，以及要发布 Typert Remote 元数据的包作者；不是给应用插件在运行时扩展用的。对本仓：client 侧是手写 type-only 镜像且无 DSH 依赖（`notes/implemented/architecture/2026-12-08-client-contract-mirror-boundary.md:13-18`），换 Typert 生成要先改依赖面/构建链，和现有边界冲突（推断）。非实验（工具链）。
- **plugin-manager 与插件推荐（既有，0.4 小改）**：`listedInPlugins` 统一哪些 bundle 出现在 Plugins 与推荐目录（`vendor/dsh/packages/boot/plugin-manager/README.md:48`）；推荐目录只收官方可选插件/官方 connector，**第三方 registry 被排除**（`vendor/dsh/packages/extensions/plugin-recommendations/README.md:96`）。0.4 新增的 `plugins.bundle.settings` 与 `plugins.section.detail` 两个 root slot 也只在 `ui-plugin-manager` 可用时可达；本仓默认禁用，只有 power-user 能接触。对本仓：既不能把自己的伴生插件塞进官方推荐，也不能把插件管理当无人值守自迭代的安装器；默认组合还把 `action-cards`/`client-ui-action-cards` 关了（`packages/dsh-smart-assistant/patches/cabinet-core.patch.yml:391-394`）。非实验。

**宿主/服务扩展面一览**

| 接口面 | 0.4 性质 | 默认组合可用性 | 对本仓的判断 |
|---|---|---|---|
| `workspaceFiles` Remote | 既有，改显式 `hostId`/`roots` | 活跃 | 只按 Session 根授权；替不了带 IFC/回执的 reader |
| `session-search` | 新服务，流式命中 + highlight | 定义在，sqlite provider 默认关闭（无索引） | 可做人类复盘的第二消费者；替不了 `session_recall` |
| `auxiliary-model` | 新任务槽 | 服务在，任务页默认不可见 | DREAM 模型路由可减薄；需显式默认模型 |
| `progress-updates` | 新包，仅提示词段 | 未挂入 Cabinet 预设 | 只能让长例程「说进度」；不是状态/UI |
| `exec-host-policy` | 新实验包 | 未挂载 | 新授权维度，不是减薄；需重做 remote 安全模型 |
| `text-detection`/`text-secrets` | 新工具库 | 未使用 | core 不能直接引；只能宿主层复用，收益低 |
| `typert-generator`/`api-extractor` | 构建期工具 | N/A | 给 DSH 包维护者；不适合当前 client 镜像 |
| plugin-manager/推荐 | 既有 + 小改 | 隐藏/禁用 | 第三方不进推荐；不能当自迭代安装器 |

### 2.3 API 造型变化（多为迁移，少数给新所有权）

| 变化 | 性质 | 对本仓的意义 |
|---|---|---|
| `agentCarrier(agent)` → `scopeTarget(agent, agent)` | 破坏迁移；`agentEvents(ctx, agent)` 目标不变 | 本仓未用 `agentCarrier`；只在直接 Cordis dispatch 时改用 `scopeTarget`（`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.1/agent-carrier/guide.md:12-17`） |
| Cordis `ctx.on/once` 第三参 | 布尔 `prepend` 简写取消，改 `EventOptions` | 纯类型/行为迁移，无新能力（`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.1/cordis-event-options/guide.md:12-26`） |
| `timer` → `std:timer` | 服务键迁移；`ctx.timeout/interval` 仍混入 ctx | `ctx.timeout` 用 `ctx.effect` 自动清理（`vendor/dsh/vendor/timer/src/index.ts:35-42`）；本仓多处裸 `setTimeout` 可借此少写清理（推断） |
| 关联服务键 `:` | 破坏迁移；`.` 兼容层临时 | 本仓已迁到 `remote:userQuestions`；只是迁移，不是杠杆（`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.1/cordis-associate-colon/guide.md:12-22`） |
| `ctx.agents.create` → `AgentHandle` | 新所有权 API；`handle.dispose()` 拆掉这个精确 Agent | 适合新宿主插件创建短命维护代理；本仓席位生命周期/污点仍自管（`vendor/dsh/packages/core/agent/README.md:32-34,142`；`vendor/dsh/packages/core/agent/src/index.ts:123-138`） |
| `JobRegistry.detach` + `'detached'` | 新方法/事件；前台 job 先隐藏，detach 后进后台名册 | 本仓未用 jobs；只有未来新增长任务生产者才相关（`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.1/job-registry-detach/guide.md:12-17`；`vendor/dsh/packages/jobs/jobs/README.md:90`） |
| subagent fork step | 行为变化：继承到 `startActivation` 时的事件，可能含排队输入；预设锁定 | fork 不能另选 `agentPreset`，要独立预设必须 `spawn`；本仓 dispatch 用 spawn 是对的（`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.2/subagent-fork-step/guide.md:12-19`；`vendor/dsh/packages/subagent/subagent/README.md:63,76`） |
| `team-menu-default` | 行为变化：菜单选择保存为 `agent-team.defaultEnabled`，影响新根会话 | 本仓未在预设中挂 team 工具且隐藏 `ui-agent-team`；不是现成杠杆（`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.2/team-menu-default/guide.md:12-21`；`packages/dsh-smart-assistant/patches/executive-shell.patch.yml:75`） |
| `compaction-pressure` | 行为变化：阈值 0.9/headroom 32768，不再扣输出上限；有 `minSummaryTokens` 校验 | 本仓 `compaction-basic` 未写 config（`packages/dsh-smart-assistant/patches/cabinet-core.patch.yml:106-108`），继承新默认；长会话更晚压缩、单请求上下文更大（成本/时延可能上升），且某些小窗模型可能跳过自动压缩（推断）（`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.1/compaction-pressure-trigger/guide.md:12-19`） |
| 新文本文件默认 0644 | 行为变化；影响 `ctx.fs.writeText` 等 | 本仓受控写入若依赖 0600 需复核；不是扩展点（`vendor/dsh/docs/upgrade-guide/v0.4.0-rc.2/new-text-file-permissions/guide.md:12-18`） |

## 三、映射回本仓的扩展点与适配层

### 3.1 可以借 0.4 收薄的胶水

- **DREAM 的模型路由**：用 `AuxiliaryModel.bindSlot` 声明一个维护任务，替换 `dream-coordinator` 里的 `modelProfile`/`agentDefaultModel` 两级后备查找与低推理选择（`packages/dsh-smart-assistant/src/host/dream-coordinator.ts:4,1189-1210`）。保留：无 `auxiliaryModel` 服务时的 primary 回退、提示词、输出校验、staging/lease/确认。先验证：Web 与 Headless 组合里服务是否存在、无服务回退是否走 primary、任务默认值是否显式设 `primary` 以免内容被路由到另一提供方、新增 peerDependency 是否过 Gate 6、任务页是否因 `ui-plugin-manager` 隐藏而不可达（推断）。
- **协调器里的定时器**：用 `ctx.timeout`/`ctx.interval` 替换 `dream-coordinator` 的 idle timer、`dispatch-coordinator` 的 coalesce timer、`inbox-watcher`/`brain-consolidation` 的裸 `setTimeout`（`packages/dsh-smart-assistant/src/host/dream-coordinator.ts:190-208`；`packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts:759`；`packages/dsh-smart-assistant/src/host/inbox-watcher.ts:404-428`；`packages/dsh-smart-assistant/src/host/brain-consolidation.ts:148`）。这只能减少手动 `clearTimeout` 与 HMR 清理，不改变状态机。先验证：注入 `std:timer`、重排定时器时 disposer 仍可用、卸载时无泄漏。
- **客户端人工触发**：本仓已用 `commandUi.register` 做 `/ask`、用 `decorate` 做 `/routine` 的 popupSelect（`packages/dsh-smart-assistant/src/client/conversation/composer-controls.tsx:323-327,360-410`）；0.4 新增的只是包边界与 `refreshAfter` 类小 API。应用层仍可新增更多命令（例如 `/retro` 打开最近会话选择）或 `inputTriggers.registerSource` 做 `@` 引用（`vendor/dsh/packages/client/commands/src/types.ts:91-123`；`vendor/dsh/packages/client/input-trigger/src/types.ts:233,272`），但这不是 0.4 新能力。先验证：命令/源名称唯一、原生 `/` 菜单共存、按 Session 路由、草稿 span 的 CAS、locale 变化、自定义组合里 `client-commands` 在 `ui-commands` 之前。
- **阅读器代码展示**：`code.viewer` 可替代 `SourceLinkedReader` 里纯展示的 `<pre>` 部分，但逐行高亮、行号与双栏核验需要保留自定义（`packages/dsh-smart-assistant/src/client/reader/source-linked-reader.tsx:10-30`；`vendor/dsh/packages/client/ui-code-viewer/README.md:28-30`）。先验证：默认组合 `code.viewer` 工厂存在、加载失败时 `onLoadFailure` 回退、主题/快捷键、自定义行高亮无法表达。
- **`session-search` 作为第二消费者**：只有当默认 Cabinet 决定重新启用索引并引入真实 UI 消费者时，才值得把它用于复盘面板；它不是 `session_recall` 的替代（`notes/implemented/architecture/2027-01-01-dsh-040-migration-and-boundaries.md:23,45`；`notes/implemented/architecture/2027-01-01-cabinet-040-default-boundaries.md:15`）。先验证：`capabilities().enabled`、索引 thinking/tool-result 的默认值、归档/污点/密级过滤、磁盘与隐私成本。
- **`AgentHandle` 用于短命维护代理**：若新增一个非席位的「复盘代理」宿主插件，用 `ctx.agents.create` 拿 handle 并 `dispose()`，比自管 Agent 生命周期干净（`vendor/dsh/packages/core/agent/README.md:32-34`；`vendor/dsh/packages/core/agent/src/index.ts:123-138`）。但本仓的席位绑定、轮转、污点、审计都挂在 `agent/created` 与 session 映射上，裸 Agent 会绕过它们；要先决定它算不算席位（推断）。
- **`JobRegistry.detach` 暂不借**：本仓例程是提示词会话，不是 job 生产者；没有 controller 的 owner 无法启动后台 job（`vendor/dsh/packages/jobs/jobs/README.md:44,90`）。除非未来把长 shell/长综合注册为 job，否则它不减少现有协调器。
- **`workspaceId` 与例程**：0.4 的 schedule `workspaceId` 只影响 `new`/`new_once` target；本仓例程绑定既有席位 session（`packages/dsh-smart-assistant/src/host/schedule-helpers.ts:99-115`），所以没有可换的 `cwd` 胶水。

### 3.2 必须保留的适配与边界

- **`host-extension-registry.ts` 的四个扩展面**：`registerToolPolicy`（Sentinel 规则）、`registerPackSource`（蓝图包）、`registerDeliverableVerifier`（交付物核验）、`onVerificationOutcome`（核验结果总线）（`packages/dsh-smart-assistant/src/host/host-extension-registry.ts:20-32,89-114,203-249,279-299,316-333`）。这些是 Cabinet 的应用层语义，DSH 0.4 没有对应服务；必须保留。
- **`service.ts` 的扩展位**：`registerToolPolicy`/`registerPackSource`/`registerDeliverableVerifier`/`onVerificationOutcome` 只是转发到 registry；另有 `registerSkillInvalidator` 等热更新钩子（`packages/dsh-smart-assistant/src/host/service.ts:1144-1263,1410-1420`）。没有可删的 DSH 重复实现。
- **`skill-provider.ts` 已经是原生接法**：用 `@deepseek-ai/dsh-skill` 的 `ScopedLayers` 在 `agent.ctx.skills.registerProvider` 上按席位注册（`packages/dsh-smart-assistant/src/host/skill-provider.ts:1-15,212-235`）。0.4 没有替代它的新技能服务；保留。
- **`growth-coordinator.ts` 的提案状态机**：`propose_skill`/`ingest_knowledge` 工具生命周期、pending 提案、lint、遥测、确认/撤回、失败回滚都在应用层（`packages/dsh-smart-assistant/src/host/growth-coordinator.ts:1-25,147-166`）。`auxiliary-model` 只能换模型路由；客户端命令/`userQuestions` 只能换确认 UI，不能删状态机。
- **`routine-coordinator.ts` 的声明式同步**：它已经投影到原生 `ctx.schedule`，自己负责 routines.json、cron 规范化、单飞、回滚、收件箱触发与 per-session run 跟踪（`packages/dsh-smart-assistant/src/host/routine-coordinator.ts:1-11`）。0.4 的 `workspaceId` 对既有 session target 无影响；保留。
- **`dispatch-coordinator.ts` 的派单账本**：它已经用原生 `subagents.startActivation`/`sendMessage`，自己负责 dispatches.json、审批/提问、防抖合并、防自激、污点传播、归档中断与结算（`packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts:1-10,1027-1083,1237`）。0.4 fork 不能换 `agentPreset`，所以不能替代它按席位 preset 的 spawn；保留。
- **`client/contract/` 手写镜像**：这是 client 的契约边界，不是未完成的移植；障碍是依赖面（`dsh-client-ui-sidebar-right`/`dsh-client-ui-commands` 不在 peerDependencies，client 叶 `paths: {}`），不是上游缺类型（`notes/implemented/architecture/2026-12-08-client-contract-mirror-boundary.md:13-18,31`）。0.4 的拆包没有改变这个依赖面；Typert 生成也不适用于当前零 DSH 依赖的 client（推断）。
- **client 自定义槽位与阅读器**：`input.dock`、右栏 reader、routines/memory 面板都是现有扩展点（`packages/dsh-smart-assistant/src/client/conversation/ambient-dock.tsx:356-357`；`packages/dsh-smart-assistant/src/client/reader/reader-tab.tsx:532-537`；`packages/dsh-smart-assistant/src/client/panels/routines-panel.tsx:520-521`）。原生 `ui-session-panel`/`ui-plugin-manager`/`ui-agent-team` 被默认关闭（`packages/dsh-smart-assistant/patches/executive-shell.patch.yml:13,75,81`），不能拿它们的座替换；阅读器需要交付物回执、污点、密级与 golden 标记，`workspaceFiles` 的 Session 根授权不够（推断）。
- **`/routine` 的 Host 命令**：它按 Agent 注册原生 `commands`，再在 client 用 `commandUi.decorate` 加 picker（`packages/dsh-smart-assistant/src/roster.ts:47-154`；`packages/dsh-smart-assistant/src/client/conversation/composer-controls.tsx:360-410`）。0.4 拆包不改变这个结构；保留。
- **自定义 `/api/cabinet.*` 路由**：`cabinet-roster` 通过 `connection` 注册认证路由（`packages/dsh-smart-assistant/src/roster.ts:44-46`）。0.4 没有给第三方一个更轻的通用路由扩展；Typert Remote 生成要求宿主/客户端构建链与依赖面，当前不适合（推断）。
- **`session_recall` 继续走 `sessionQuery`**：新 `sessionSearch` 缺少本仓需要的 `header`/`bestMatch` 与分类（`notes/implemented/architecture/2027-01-01-dsh-040-migration-and-boundaries.md:23,45`）。保留。

### 3.3 若做，先验证什么（最小动作，不实施）

- **auxiliary-model**：先查目标 Web/Headless 组合是否提供 `auxiliaryModel`；用 stub 验证无服务时 `bindSlot.resolve` 回退 primary；确认任务默认模型显式设 `primary`；确认新增 peerDependency 过 Gate 6；确认任务页在 `ui-plugin-manager` 隐藏时是否真的不可达。
- **std:timer**：确认 `cabinet-host`/`cabinet-roster` 可注入 `std:timer`；在一个协调器的定时器上验证重排、卸载、HMR 后无悬挂回调。
- **client commands / input triggers**：在浏览器里验证 `/retro` 或 `@matter` 与原生 `/`、`@` 菜单共存；验证重复名称抛错、按 Session 的 controller、locale 刷新、草稿 CAS；确认自定义组合里两行顺序。
- **code.viewer**：确认默认组合有 `code.viewer` 工厂；在 reader 里验证加载失败回退、主题/快捷键；确认逐行高亮/双栏不能由它表达。
- **session-search**：先确认 `session-search-sqlite` 仍是关闭状态；若试点，验证 `capabilities().enabled`、索引 thinking/tool-result 的默认、归档/污点/密级过滤、磁盘占用与“无真实消费者就不建索引”的默认边界。
- **goal/team/session-panel/plugin-manager/workspace**：先用组合检查确认这些行在默认 Cabinet 是否关闭/未挂载；若要把它们作为迭代抓手，先做产品边界评审，而不是直接接 UI。
- **worktree/session-environment**：确认 forge/worktree 是否挂载、desk 是否为 Git 仓；确认 `session-environment` 关闭的多文件夹写根理由仍成立；确认 Workspace ID 固化是否已做。
- **AgentHandle/JobRegistry**：若新增维护代理/长任务，先验证 owner 生命周期、`dispose()`、`agent/created`/`agent/disposed` 与席位绑定/污点如何共存；确认 jobs controller 是否存在。否则不引入。

## 四、滚动迭代：DSH 提供机制，应用层仍要定义策略

先把两层分开：DSH 提供**会话、事件、调度、子代理、模型路由、UI 触发、持久化日志**；应用层仍要定义**何时迭代、什么算改进、谁批准、状态存哪、失败如何回滚、如何验证**。0.4 没有提供跨会话的应用状态存储：`appendPluginRecord` 只允许 `packages/experimental/` 的包使用，外部插件不应调用（`vendor/dsh/packages/core/session-store/README.md:138-144`）。因此 dream/growth/routine/dispatch 的自有 JSON 状态与状态机不能整体搬进 DSH 日志。

**机制与策略分工**

| 机制 | DSH 提供 | 应用层仍需自己定义 |
|---|---|---|
| `progress-updates` | 模型进度叙述的提示词段 | 结构化状态、重试、超时、用户可见性 |
| `auxiliary-model` | 任务级模型路由与偏好 | 提示词、输出校验、触发、审批、状态 |
| `session-search` | 跨会话检索与高亮片段 | 调用者授权、密级/污点/归档过滤、索引策略 |
| subagent fork | 从父上下文分出的历史分支 | 评审协议、采纳规则、结果归属 |
| `goal` + round-driver | 单会话持久目标与有限续轮 | 跨会话维护、验收门、恢复策略 |
| team | 共享任务板与任务所有权 | 调度、审批、污点、任务来源 |
| `ctx.agents.create` | Agent 所有权与销毁 | 席位绑定、轮转、审计、工具策略 |
| `JobRegistry.detach` | 前台 job 转后台与观察 | job 生产、策略、结果使用 |
| client commands/input triggers | 用户触发与候选选择 UI | 后台循环、持久化、权限 |
| worktree/session-environment | 隔离目录/额外写根 | 安全策略、Workspace 身份、实验范围 |

**0.4 新增/变化的零件（按可用性排序）**

- **progress-updates**：只改模型提示，没有结构化进度 API；不在 Cabinet 预设，默认边界也把它列为第二波（`vendor/dsh/packages/context/progress-updates/README.md:26-36`；`notes/implemented/architecture/2027-01-01-cabinet-040-default-boundaries.md:35`）。能做：让长例程「说人话」；不能做：替代 routine 状态、失败重试、单飞。
- **auxiliary-model**：能替模型路由与共享候选；不能替触发、提示词、结构化输出校验、审批、持久化（`vendor/dsh/packages/llm/auxiliary-model/README.md:62-66`）。这是对 DREAM 最直接的减薄点，但需显式设默认模型，避免内容改道另一提供方（推断）。
- **session-search**：能替「跨会话检索 + 高亮」的读路径；不能替分类/授权/归档可见性，且默认索引关闭、默认索引 thinking（`vendor/dsh/packages/session-search/session-search/README.md:85`；`packages/dsh-smart-assistant/patches/cabinet-core.patch.yml:304`）。适合做人类复盘的第二消费者，不适合直接换 `session_recall`。
- **subagent fork step**：能替「从当前上下文分出一条评审分支」；不能替跨席 dispatch（fork 不能换 preset），且继承的排队输入子代理不会处理、预设锁定（`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.2/subagent-fork-step/guide.md:12-19`）。适合会话复盘/代码评审，不适合作为席位隔离机制。
- **team-menu-default**：Team 是共享任务板（compare-and-set 任务所有权），不是调度器/审批器；且本仓预设未挂 team 工具、`ui-agent-team` 被关闭（`vendor/dsh/packages/team/agent-team/README.md:12,38`；`packages/dsh-smart-assistant/patches/executive-shell.patch.yml:75`）。不能替代 dispatch 账本。
- **ctx.agents.create（AgentHandle）**：能替「谁拥有这个临时 Agent、何时销毁」；不能替席位绑定、轮转、污点、审批。适合新增的非席位维护代理。
- **JobRegistry.detach**：能替「前台 job 转后台 + 观察」；不能替 job 的生产与策略，且本仓当前没有 job 生产者（`vendor/dsh/packages/jobs/jobs/README.md:44,90`）。
- **client commands / input triggers**：能替「用户手动触发/引用」的 UI 入口；不能替后台循环。且 `commandUi.register/decorate` 与 per-session input source 的语义在 0.3 已有，0.4 只是拆包与 `refreshAfter` 类小 API（`vendor/dsh/packages/client/commands/README.md:26-39`；`vendor/dsh/packages/client/input-trigger/README.md:28,40`）。
- **session-environment / worktree**：前者默认关闭（多文件夹写根绕过逐席授权），后者是实验性 Git 隔离且本仓未挂 forge（`notes/implemented/architecture/2027-01-01-dsh-040-migration-and-boundaries.md:31-32`；`vendor/dsh/packages/experimental/client-ui-worktree/README.md:12,28`）。不能作为默认迭代隔离方案。
- **ui-code-viewer**：只是展示组件；不能替审计/核验。

**既有机制**

- **schedule**：原生触发器；本仓 routine 已经在用（`packages/dsh-smart-assistant/src/host/routine-coordinator.ts:1-11`）。它只负责「何时发」，不负责「发什么、失败怎么办」。
- **goal + goal-round-driver**：最接近原生滚动迭代的机制——每会话一个持久目标、可暂停/阻塞/完成、轮次上限、空闲时自动续轮（`vendor/dsh/packages/goal/goal/README.md:12,28,32`；`vendor/dsh/packages/goal/goal-round-driver/README.md:12`）。但它是 0.3 就有的，且本仓默认预设已收起 `command-goal`/`tool-goal`（`docs/architecture.md:49-51`）；它是**单会话单目标**，不是跨会话维护循环，恢复/fork 后还要人工 resume（`vendor/dsh/packages/goal/goal/README.md:72`）。只能作为局部模式，不能替代 dream 的跨会话协调。
- **skills**：本仓已接原生 `ScopedLayers`（`packages/dsh-smart-assistant/src/host/skill-provider.ts:1-15,212-235`），不是 0.4 的新抓手。
- **compaction**：0.4 改了默认压力（更晚压缩、headroom 变小），会影响长会话的成本与连续性，但它是后端压缩策略，不是迭代协调器（`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.1/compaction-pressure-trigger/guide.md:12-19`）。
- **HMR**：Cordis effect/dispose 仍是热重载基础；0.4 的 `std:timer` 自动清理、`AgentHandle` 所有权能减少自管清理，但不替状态机。
- **eval**：`checks/eval` 是应用层的行为评测与验收门（`checks/eval/README.md:1-10`）；DSH 0.4 没有替代它的「自我改进」评测服务。滚动迭代如果没有外部验收门，就只是自动重复，不是改进。

**对本仓四个协调器的判断**

| 协调器 | 0.4 可借 | 仍需自建 | 结论 |
|---|---|---|---|
| DREAM | `auxiliary-model` 路由；`std:timer` 清理；可选 `session-search` 找候选 | idle/lease/staging/去重/模型输出校验/确认/日志/跨会话策略 | 保留；只减模型路由与定时器胶水 |
| growth | `auxiliary-model` 跑低风险综合；client commands/`userQuestions` 做确认 | 提案状态、lint、遥测、安全边界、回滚、防注入 | 保留；模型路由可减，状态机不可减 |
| routine | 原生 `schedule` 已在用；`progress-updates` 做叙述；client commands 已有 | routines.json、cron 规范化、单飞、回滚、inbox 触发、run 跟踪 | 保留；0.4 无替代 |
| dispatch | 原生 subagents 已在用；fork 可做评审分支（不是派单） | 账本、审批/提问、防抖合并、防自激、污点传播、结算 | 保留；fork 不能换席位 preset |
| 验证门禁 | 无 | `verify_deliverable`、回执、eval、测试/门禁 | 保留；这是滚动迭代的「适应度函数」 |

**结论**：0.4 没有把「滚动迭代」变成开箱能力。它让零件更细：模型路由更可配、检索有流式/高亮、评审可分支、所有权更清楚、进度可说；但迭代策略、跨会话状态、审批、安全过滤、验收门仍在本仓。最接近原生循环的 `goal` 不是 0.4 新能力，且默认不可用；真正的新增是「更容易把应用层循环拆成可见的会话 + 可插拔的模型任务 + 可观察的所有权」。

## 五、轻量迭代候选模式草案

**模式 A：以 session 为审计轨迹的定期复盘**

- 触发：原生 `schedule` 定时创建/唤起一个复盘会话，或由客户端命令手动触发。
- 用到的原语：`schedule`、`goal`（限轮次）、`progress-updates`（叙述）、`session-search`（检索近期会话）、`auxiliary-model`（低风险综合）、会话日志（审计轨迹）。
- 本仓现有可替换部分：DREAM 的跨会话扫描/候选发现、growth 的 gap 检测；把「后台静默扫描」变成可见会话，减少自建定时器/租约的动机。
- 风险/成本：`session-search` 默认关闭且索引 thinking；分类/授权/归档过滤要自己做；`goal` 不在 Cabinet 预设；复盘会话本身消耗模型；审计轨迹可能含机密内容；不能替 DREAM 的 staging/校验/确认。适合先做只读、限定范围的试点（推断）。

**模式 B：子代理 fork 复盘**

- 触发：一轮结束/里程碑后由工具或用户命令触发，也可以由模式 A 的复盘会话触发。
- 用到的原语：`ctx.subagents.startActivation({ provider: 'fork' })`（继承到调用时的事件）、`goal`（限轮次）、`delivery: 'caller'` 或父通知、`progress-updates`。
- 本仓现有可替换部分：临时的「让另一个代理看看这轮」脚本；growth 对单会话的复盘；不需要自建 fork 子会话的创建/回收。
- 风险/成本：fork 继承父 preset（不能换成评审 preset），继承的排队输入子代理不会处理，预设可能已锁定；上下文与污点继承；结果仍需应用层决定是否采纳。适合维护者代码评审/单会话复盘，不适合替代跨席 dispatch（要换 preset 用 spawn）（推断）。

**模式 C：辅助模型跑低风险综合**

- 触发：idle/startup 或 `schedule`；DREAM/growth 的低风险摘要、去重、候选排序。
- 用到的原语：`AuxiliaryModel.bindSlot` 任务槽、`ctx.llm.prepareCall`、`std:timer`（idle debounce）、可选 `builtin` 隐藏页。
- 本仓现有可替换部分：DREAM 的三级模型路由与低推理选择；growth sleep 综合的模型选择；任务级设置。
- 风险/成本：需要 `auxiliary-model-<task>` 偏好行；无服务时回退 primary；默认模型若设 `auxiliary` 可能把内容路由到另一提供方（隐私/计费）；任务页默认不可见；提示词、校验、状态、触发仍在本仓。这是最低风险、最直接减薄的试点（推断）。

**模式 D：progress 可见的长期例程**

- 触发：原生 `schedule`（既有例程）或 `/routine` 手动试跑。
- 用到的原语：`progress-updates`（模型进度叙述）、原生会话/审计轨迹、`goal`（限轮次）、`std:timer`（运行超时清理）。
- 本仓现有可替换部分：例程运行期间的自定义「运行中/已跳过」文案；让用户在长例程中看到阶段进展。不能替 routine 的单飞、回滚、收件箱去重。
- 风险/成本：progress-updates 只是提示词，模型可忽略；增加固定 token；无结构化状态/卡片；可能把机密细节说给用户；`ui-session-panel` 默认关闭，原生活动面板不可用。适合作为 UX 增强，不是协调器替代（推断）。

**模式 E：输入触发器/客户端命令驱动的人工推进**

- 触发：用户在 composer 输入 `/retro`、`@matter` 等；或从命令菜单选择。
- 用到的原语：`commandUi.register`（本仓已用于 `/ask`）、`commandUi.decorate`（本仓已用于 `/routine`）、`inputTriggers.registerSource`（`@` 引用）、`userQuestions`（确认）、本仓自定义路由（启动复盘/记录提案）。
- 本仓现有可替换部分：自定义面板按钮、input.dock 确认条；用更轻的 composer 入口发起一次复盘或推进一次例程。
- 风险/成本：命令/源名称冲突；纯客户端命令不进 CLI/Headless；source 全局注册、菜单按 Session；草稿 span CAS；仍需宿主路由与状态；命令/触发器语义与 `register/decorate` 用法 0.3 已有，0.4 只是拆包与 `refreshAfter` 类小 API。适合低成本 UX 试点，不改变协调器（推断）。

**模式对比**

| 模式 | 杠杆 | 主要风险 | 最适合的场景 |
|---|---|---|---|
| A 定期复盘 session | 高：跨会话复盘、可见审计轨迹 | 中高：索引/授权/隐私/成本 | 长期维护的候选方向，先只读试点 |
| B 子代理 fork 复盘 | 中：单会话评审分支 | 中：preset 锁定、上下文/污点继承 | 维护者代码评审、会话复盘 |
| C 辅助模型低风险综合 | 中：直接减模型路由胶水 | 低：默认模型/任务页/无服务回退 | 第一个试点，先换 DREAM 路由 |
| D progress 可见的长期例程 | 低：改善长任务可读性 | 低：提示词可忽略、无结构化状态 | 长例程 UX 增强，不是协调器替代 |
| E 输入触发器人工推进 | 低：更轻的手动入口 | 低：名称冲突、纯客户端限制 | composer 级人工触发试点 |

## 六、结论与不确定性

- 最有杠杆的新扩展点：`auxiliary-model` 任务槽（直接替换 DREAM 的模型路由胶水）、`session-search` 的流式/高亮（可做人类复盘的第二消费者）、`AgentHandle`/`JobRegistry.detach`（所有权与后台观察，但本仓当前未用）。
- 最值得先试的滚动迭代模式：模式 C（低风险、改动面小），其次是把模式 A 作为「会话审计轨迹」试点；模式 B 适合维护者评审，不适合替代跨席派单。
- 最大的不确定性：0.4 的这些新面大多被本仓的默认边界挡在门外——`session-search-sqlite` 关闭、`ui-session-panel`/`ui-plugin-manager`/`ui-agent-team` 隐藏、`goal` 不在预设、`progress-updates` 未挂载、`session-environment` 关闭。要先决定是否为了滚动迭代重开这些边界，并同步处理隐私/授权/Workspace 身份；否则「借 0.4 做迭代」只能停留在 auxiliary-model、timer、client command 这类小修。
- 如果只做一件事：先验证 `auxiliary-model` 任务槽在 DREAM 的可行性与隐私/计费边界；它不改变迭代策略，但能真实减少应用层模型路由胶水，且不触碰安全分层。

## 七、未决问题

- `session-search` 是否值得为复盘重开索引？若开，thinking/tool-result 的默认索引与保留策略怎么定？默认 Cabinet 没有真实消费者时，不能只恢复后台服务（`notes/implemented/architecture/2027-01-01-cabinet-040-default-boundaries.md:15`）。
- `goal` 是否只给一个专用维护预设，而不是所有席位？它默认被本仓收起，恢复会改变工具面与交互习惯（`docs/architecture.md:49-51`）。
- `auxiliary-model` 任务槽的默认模型如何保证不改道另一提供方？任务页是否值得恢复，还是只用 `builtin` 隐藏页？
- `progress-updates` 是否与 Cabinet 的简洁 persona 冲突？用什么指标判断它改善了长例程体验，而不是增加 token 噪音？
- 若未来启用原生 Workspace/Team/Plugin Manager，是否先做 Workspace ID 固化、逐席多文件夹授权与安全边界评审（`notes/implemented/architecture/2027-01-01-cabinet-040-default-boundaries.md:18,34`）？

## 八、取证索引

| 证据 | 用途 |
|---|---|
| `vendor/dsh/docs/upgrade-guide/v0.4.0-*` | 0.4 接口/行为迁移的一手说明 |
| `vendor/dsh/packages/client/{commands,input-trigger,ui-code-viewer,ui-session-panel,ui-sidebar-right,ui-plugin-manager,ui-workspace}/README.md` | 客户端扩展座与默认行为 |
| `vendor/dsh/packages/experimental/client-ui-worktree/README.md`、`experimental/worktree/README.md` | Git worktree 的 UI/服务与实验性 |
| `vendor/dsh/packages/llm/auxiliary-model/README.md` | 任务槽 API 与第三方 bundle 偏好行 |
| `vendor/dsh/packages/context/progress-updates/README.md` | 仅提示词段的事实 |
| `vendor/dsh/packages/session-search/{session-search,session-search-sqlite}/README.md` | 流式命中、highlight、索引默认值、授权边界 |
| `vendor/dsh/packages/api/workspace-files/README.md` | workspaceFiles 六个 RPC 与 roots 授权 |
| `vendor/dsh/packages/experimental/exec-host-policy/README.md` | execution host 策略与实验性 |
| `vendor/dsh/packages/util/{text-detection,text-secrets}/README.md` | 工具库能力与「不注册服务」 |
| `vendor/dsh/packages/typert/{generator,api-extractor}/README.md` | 构建期生成/私有 API map，不是运行时扩展 |
| `vendor/dsh/packages/{core/agent,jobs/jobs,subagent/subagent,goal/goal,goal/goal-round-driver}/README.md` | AgentHandle、Job detach、fork、goal 生命周期 |
| `vendor/dsh/packages/core/session-store/README.md` | `appendPluginRecord` 的调用限制 |
| `vendor/dsh/packages/team/agent-team/README.md` | Team 共享任务板的边界 |
| `docs/architecture.md`、`notes/implemented/architecture/2027-01-01-dsh-040-migration-and-boundaries.md`、`notes/implemented/architecture/2027-01-01-cabinet-040-default-boundaries.md` | 本仓现态、迁移取舍、默认边界 |
| `packages/dsh-smart-assistant/src/{host,client}/...`、`patches/{cabinet-core,executive-shell}.patch.yml` | 本仓扩展位、协调器与默认组合 |
| `checks/eval/README.md` | 应用层验证门/评测 |
