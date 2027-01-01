---
topic: DSH 0.3.0-rc.4 → 0.4.0-rc.2 升级面（Web 界面、衔接与底层支持）
intent: 为界面、衔接与底层支持审计提供可交叉核对的一手上游变化、本仓受影响路径与待实测假设
---

# DSH 0.4.0 上游变化面：真实 Web 界面、衔接与底层支持

> 调研方式：只读查看 `vendor/dsh` 与其内升级指南、源码、README，以及本仓当前源码、补丁、迁移 Note、门禁与测试；未启动 Web、未运行浏览器/E2E、未改任何配置或数据。
> 证据基线：当前 pin `dsh-v0.4.0-rc.2`（`29eacede0b60be1d4943f53ab40854d55a207ffd`）；上一代 `dsh-v0.3.0-rc.4`（`22a53e17f6b4c38096bfa655da76c46f2f9887b3`）的提交对象仍在本地 `vendor/dsh` 对象库中，可用只读 `git show`/`git diff` 比较两棵树，故本材料不是仅凭 Note 转述。
> 术语：文中“本仓 board”指注册在 `sidebar.workspaces` 上的自绘 Action Board；“升级 Note”指 `notes/implemented/architecture/2027-01-01-dsh-040-migration-and-boundaries.md`。

## 结论先行

- 上游在本轮把多个**原生 Web 能力放进了 `WorkspaceBrowser` 与插件设置页**：Workspace 多文件夹与编辑对话框、会话内容搜索、辅助模型设置。本仓用 `priority: -10` 的插槽覆盖替换了原生 `sidebar.workspaces` 区域，并禁用了 `ui-plugin-manager`；这些新能力在本仓主界面**大概率不可达**。这是静态证据很强的界面升级遗漏候选，仍需真实页面确认是否另有入口。
- 最明确的“仍在运行但界面消费者被遮住”的例子是 `session-search-sqlite`：Web 组合默认 `warmup: true`，本仓没有关闭它，但原生侧栏内容搜索所在的 `WorkspaceBrowser` 被本仓 board 覆盖；本仓 `session_recall` 仍走 `ctx.sessionQuery`，并未消费这个新索引。升级 Note 保留它的理由（原生侧栏内容搜索）在主界面并不成立。
- 升级 Note 的 D1/D2/D3 都是**配置层显式覆盖**。D2/D3 在门禁的红线集合内，power-user overlay 不能静默恢复；D1 不在红线集合内，且 0.4 新增了辅助模型设置 UI。`ui-plugin-manager` 默认关闭会挡住“按任务改标题模型”的页面，但 power-user overlay 会重新启用它；这需要作为界面/治理路径实测，而不是只看 `--dump-config`。
- 0.4 允许**多个 Workspace 共用同一主目录**，`workspaceRegistry.create(path)` 返回注册表顺序中的第一个匹配项。本仓 Host 多处用 `create(deskDir, '私人幕僚台')` 并直接信任返回值；升级 Note 只记录了“原生编辑把主目录改走”这一侧风险，没有覆盖“另一个 Workspace 也指向 desk 目录”的反向歧义。
- 0.4-rc.2 起，`write`/`apply_patch`（以及经 `ctx.fs.writeText` 新建文件的插件）在 POSIX 上从请求 0600 改为请求 0644，实际受 umask 限制。若 desk 或其父目录可被本机其他用户穿越，席位产出的机密/离线内容会多一个读取面。这一变化未出现在升级 Note。
- 原生 `deliverables.file.actions` 在本轮加入了按执行主机判断可用性的语义：远程执行主机上的会话传 `available: false`；本仓的“收入资料库/沉淀打法”动作只接收 `actionUrl`，忽略 `available`/`pending`。本仓主流程是否会出现 remote-host 会话尚未证实。
- 本轮**没有发现**本仓使用的槽位名、主要 DOM 标记或主题变量被改名/删除；`data-slot` 优先级语义仍是“数值最低的注册渲染”。但新增的 owner props（如 `sidebar.workspaces.collapsed`）、新增 UI 行和新的运行时默认，是“typecheck 与装配闭集通过”之外的真实界面变化面。

## 1. 高置信变化

### 1.1 Workspace v3 与 Workspace UI：本轮最大的界面变化

**存储与语义。** `workspace` 存储域升到 v3；Workspace 记录改为 `title` + `defaultEnvironmentId` + `sessionIds`，路径移入环境资源列表，`Workspace.path` 与 `Workspace.status()` 移除。旧 0.3 版本读到 v3 文件会以 `version-mismatch` 拒绝，含 `environment/change` 的会话也拒绝。来源：`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.1/workspace-environment/guide.zh.md:12-16`。会话控制器创建会话也不再根据目录把它归入某个 Workspace；本仓 Host 创建时显式传 `workspaceId`（如 `src/host/seat-lifecycle.ts:613-618`、`src/host/matter-coordinator.ts:405-407`）。

**创建语义。** `workspaceRegistry.create(path)` 与 `resolveByPath(path)` 返回注册表顺序中第一个“默认环境主目录等于该目录”的 Workspace；多个 Workspace 的主目录可以相同。`attachSession` 不再比较会话 `cwd`，已加入其他 Workspace 的会话会以 `WorkspaceSessionOwnedError` 被拒绝。实现可见 `vendor/dsh/packages/workspace/workspace/src/index.ts:1006-1009`（取 `startingIn(canonical).at(0)`）；对照旧实现 `git show 22a53e17:.../index.ts` 中按 `entity.path === canonical` 返回。来源：`workspace-environment/guide.zh.md:14`、`workspace-identity-by-id/guide.zh.md:12-20`。

**原生 UI 新入口。**

- `ui-workspace` 以“编辑工作区”对话框替换重命名对话框，可改名称与文件夹；新增第四个目录流槽 `workspace.dialogs.directoryFlow`，由“添加文件夹”打开。`WorkspaceBrowserInjected.renameWorkspace` 移除，`UiWorkspace` 新增 `editProject(workspaceId)`；Workspace 右键菜单动作 id 从 `workspace.rename` 变为 `workspace.edit`。来源：`workspace-client-environments/guide.zh.md:14-20`。
- `WorkspaceBrowser` 所在的原生注册声明了新的 `sidebar.workspaces.header.action`（Header 里的另一条添加入口）、目录流槽与行菜单；`WorkspaceBrowserInjected.searchSessions` 改为 `session/searchStream` 的流式结果。来源：`vendor/dsh/packages/client/ui-workspace/src/client/contract/slots.ts`（新增 `WorkspaceHeaderActionOwnerProps`、`EditProjectDialogInjected`、`searchSessions(request, signal)`），`.../rows/WorkspaceBrowser.tsx:1264`。
- 会话面板 `ui-session-panel` 新增 `ProjectEnvironmentRow`，并向 `conversation.session.panel.environment.row` 注册 `environment` 行，用于显示工作区名称并打开编辑工作区对话框；但本仓在 `patches/executive-shell.patch.yml:82` 禁用整行 `ui-session-panel`，因此主界面看不到它。
- `sidebar.workspaces` 的 owner props 新增 `collapsed`，含义是“侧栏已关闭，包括仍保留宽布局的 drawer”；旧版只有 `wide`。本仓 board 只声明并读取 `wide`/`expandSidebar`，见 `packages/dsh-smart-assistant/src/client/board/action-board.tsx:36-44`。

### 1.2 对话、输入框与主题

- `conversation.hero.headline` 是新增的 HOC 槽（只对独立、非嵌入的空白首页默认标题生效）；默认启用的 `ui-settings-account` 会通过它注册账号问候层：仅当账号已保存凭据时，在部分空白首页出现时间问候并以之替换默认标题。`conversation.hero.workspace.mark` 是新增的 Workspace 标记槽，默认组合中没有贡献者（只有实验性的 `client-ui-exec-host` 注册，未在 Web 默认组合中）。本仓未使用这两个槽。来源：`vendor/dsh/packages/client/ui-conversation/src/client/contract/slots.ts:299-318`、`.../skeleton/EmptyHero.tsx:76-190`、`vendor/dsh/packages/client/ui-settings-account/src/client/{index.ts:316-317,HeroGreeting.tsx:17-52}`；`ui-settings-account` 在 `vendor/dsh/packages/bundle/web-app/cordis.patch.yml:161-162` 默认启用。另需注意本仓 `src/client/contract/theme-surface.css:75-77` 的 `span:has([data-testid="dsha-hero-brand-mark"]) + span { display: none; }` 会命中品牌槽之后的标题组；从静态结构看，新账号问候也会落入这个被隐藏的标题组（待实测确认）。
- `ConversationContent` 继续输出本仓 CSS 依赖的 `data-conversation-content`、`data-conversation-scroll`、`data-content-phase`、`data-composer-seat`，composer 仍在 `conversation.composer` 链之后渲染；输入框仍有 `data-composer-card`、`data-composer-dock`。新加的是 `data-composer-session` 一类标记，不改变现有选择器命中。来源：`.../skeleton/ConversationContent.tsx:188-231`、`.../skeleton/InputBar.tsx:463-607`。
- 0.4 新增“滚动标记只认滚动区域自身”的规则并移除 `data-conversation-composer-overlay`；本仓没有设置这些属性（全仓 grep 无命中）。消息列会重置 `--dsh-chat-content-width` 与 `--dsh-composer-card-max-width`；本仓也没有使用这两个变量。来源：`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.2/conversation-scroll-marks/guide.zh.md:12-17`、`.../transcript-width-variables/guide.zh.md:12-20`。
- 0.4 的 `ui-chat` 有大量正文选择/复制与滚动实现变化；`conversation.chat.assistant-actions`、`conversation.chat.turnTail` 槽及其 `turn`/`useChat`、注入形态未发现破坏性变化。源码级 diff 集中在实现与注释，未找到槽改名。`conversation.view` 契约未变。

本仓依赖的 13 个主要 DOM 标记（`data-conversation-content`、`data-conversation-scroll`、`data-content-phase`、`data-composer-seat`、`data-composer-card`、`data-composer-dock`、`data-composer-stat`、`data-slot`、`data-turn-tail`、`data-window-drag`、`data-conversation-tabs`、`data-sidebar-collapsed`、`data-shell-leading`）在两版源代码中均存在；抽查的 16 个槽位名也均存在。所用主题变量（`--dsw-alias-*`、`--dsh-content-font-size`、`--dsw-font-family`、`--ds-font-family-code`、`--dsh-frame-top-clearance`、`--dsh-composer-height` 等）仍有定义，`body[data-ds-dark-theme]` 仍由 `boot-theme.ts` 设置。结论只到“未发现改名/移除”，不证明 0.4 DOM 结构逐层不变。

### 1.3 设置、插件管理与代码查看器

- `ui-plugin-manager` 是本轮改动最大的客户端包之一（新增“我的插件”工作区、统一详情页与插件设置分区）。本仓默认在 `patches/executive-shell.patch.yml:14` 禁用整个 `ui-plugin-manager`，power-user overlay 可在 `tools/dev/overlays/power-user.overlay.yml:14` 重新启用。
- `Settings → Models` 新增共享“辅助模型”选择区（`ui-settings-models` 新增 `AuxiliaryModels.tsx`），该区在共享的 Models 页面直接渲染：`vendor/dsh/packages/client/ui-settings-models/src/client/ModelsSection.tsx:764`。按任务的模型覆盖页则在 Plugins 内注册：`.../client/PluginModels.tsx:77-100`。因此在普通设置页里可改的是共享默认，具体任务（如 `session-title`）的覆盖页需要插件管理器，而本仓默认禁用它；前提是该 Models 设置页在本仓设置导航中可达（待 UI 确认）。
- 0.4 的 `ui-code-viewer` 成为 Web 默认行（`vendor/dsh/packages/bundle/web-app/cordis.patch.yml:372-373`）；代码预览固定为只读 CodeMirror，`ui-sidebar-documentpreview.newFilePreview` 不再生效，对应设置开关移除。本仓补丁未使用 `newFilePreview`，但也没有禁用 `ui-code-viewer`，因此原生右侧栏的文件预览会呈现新的查看器 UI（带行号、在文件中查找、`Mod+F`）。来源：`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.1/new-file-preview-removal/guide.zh.md:12-14,27-28`。
- 0.4 新增 `client-commands` 与 `input-trigger` 两个客户端/触发行；标准 Web 组合已包含，本仓闭集测试已把它们纳入已审查行（`tests/host/cabinet-composition.spec.ts:941-944`）。本仓 `ctx.commandUi` 的可选接入与 `/routine`、`/ask` 命令未见契约变化。

### 1.4 原生会话、子代理、交付物与用户提问

- 会话面板：0.4 新增环境行并调整 `ActivitySection/ProjectRow`；本仓关闭整行，默认不呈现。若以后通过 profile 打开 `ui-session-panel`，要重新核对本仓 CSS 对会话面板/DOM 的假设（当前本仓未见对该区域的隐藏样式）。
- 用户提问：`remote.userQuestions` 服务键改为 `remote:userQuestions`；属性读取仍是 `ctx.remote.userQuestions`。本仓已迁移服务桥并保留属性回退（`src/client/index.ts:41-56`、`src/client/contract/runtime.ts:48`）。0.4 的 `ui-user-questions` 主要变化是服务键、类型路径与内部文案/实现；超时问题仍可能通过 `userQuestions` 投影在看到结果后保持可回答。本仓 `cabinet_ask`/内联答复的完整超时路径没有本轮 UI 证据。
- 子代理：`ui-subagent` 本轮只改入口注释与 locale，未发现槽位/参数变化。宿主侧的变化是 fork 现在继承首轮结束前的事件，包括已记录预设下的 `turn/start`，随后 `agentPresets.select()` 会以 `agent-preset/locked` 拒绝；本仓派单明确使用 `provider: 'spawn'`（`src/host/dispatch-coordinator.ts:1237-1250`），且设置席位的预设选择前会过滤自身日志里是否已有 `turn/start`（`src/host/seat-lifecycle.ts:889-898`、`src/host/seat-effort-controller.ts:264-278`），因此这条 fork 变化与本仓派单路径不直接相交；原生 fork 会话仍属未验证面。
- 交付物：`Deliverables` 改为按投影中的 `workingDirectory`/`workingDirectoryHost` 解析路径，向 `deliverables.file.actions` 传入 `available: hostId === undefined && ...` 与 `pending`（`vendor/dsh/packages/client/ui-deliverables/src/client/Deliverables.tsx:152-155`）。本仓 `createDeliverableGrowthAction` 只接收 `{ actionUrl?: string }`（`src/client/conversation/growth-slots.tsx:265-301`），且不读取 `available`/`pending`；在远程执行主机会话上可能与原生按钮的可见性不一致。本仓是否承诺 remote-host 会话未证实。

### 1.5 默认组合、模型与底层服务

**默认行增删。** 与 0.3 相比，base 新增 `auxiliary-model` 及四个任务槽（标题、时间线报告、翻译、自动审查）、`session-environment`、`session-search-sqlite`，删除 `workflow-ptc`、`tool-workflow`；web-app 新增 `ui-code-viewer`、`input-trigger`、`client-commands`、`session-search-sqlite` 配置行，删除工作流 UI 行。来源：`git -C vendor/dsh diff 22a53e17 29eacede -- packages/bundle/{base,web-app}/cordis.patch.yml`；对应 `vendor/dsh/packages/bundle/base/cordis.patch.yml:67-77,182-185,286-287`、`.../web-app/cordis.patch.yml:31-33,372-373,492-499`。本仓 Note 与闭集测试已列出这些新增行。

**内置 preset 的未入闭集变化。** Web 内置的 `standard`/`ptc`/`cordis` 三个 preset 都新增了 `progress-updates`，并删除了 `delegation`。来源：`vendor/dsh/packages/bundle/web-app/presets/standard.patch.yml:15-16`、`ptc.patch.yml:15-16`、`cordis.patch.yml:18-19`，以及同一对 tag 的 `git diff`。本仓三档是自有三档 preset，这些内置行被禁用/不参与；本仓闭集测试只看非 `preset-` 的顶层行（`tests/host/cabinet-composition.spec.ts:854-862`），因此 `progress-updates` 不进现有 radar。它是否需要被本仓席位继承，是产品行为问题，不是当前装配错误。

**会话搜索。** 侧栏与实验性模型搜索工具改用 `ctx.sessionSearch`；新的 `session-search-sqlite` 通过 `ctx.sessionPersistence` 读取会话并建立独立本地索引。索引默认位于 `<DSH_HOME>/cache/session-search/`，默认索引标题、用户提示、助手回复、思考内容与工具调用参数（`indexThinking: true`、`indexToolResults: false`），并覆盖全部会话范围。升级 Note 提到它“不引入外发路径”，这一句成立；但本地派生副本的内容覆盖面、磁盘/内存成本和保留策略是新的底层事实。来源：`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.2/session-search-service/guide.zh.md:12-16`、`vendor/dsh/packages/session-search/session-search-sqlite/README.zh.md:28,40-42,58,69,109`。上游自己的测量例子是 3,315 个会话日志（压缩后 2.8 GB）建成约 666 MB 索引，首次建索引 178 秒，读取最大日志时峰值内存约 1.96 GB（该数字是上游文档的测量，不是本机实测）。

**旧搜索与控制器。** `session/search` 一元 Remote 端点移除，改为 `session/searchStream`；`session-query-sqlite` 的 `openAt` 不再影响侧栏搜索。本仓 `session_recall` 仍使用 `ctx.sessionQuery.searchSessions/listSessions/filterEvents/readTitleSnapshots`（`src/host/tools/session-recall-tool.ts:3,44-50,293-363`），并在 `cabinet-core.patch.yml:293-299` 保留自己的 `session-query-sqlite` 路径与 `openAt: first-search`；没有迁移到 `ctx.sessionSearch`。

**定时任务存储域。** `schedule` 存储域也升到 v3：`new`/`new_once` 目标的 `create` 改收 `workspaceId`，`create.cwd` 仅表示不属于任何 Workspace 的会话；Host 启动时只对旧版本中“恰好只有一个 Workspace 从该目录开始”的目标补写一次 `workspaceId`；指向已删除 Workspace 的任务会在每次投递时以 `workspace/not-found` 失败。原生任务页现在显示 Workspace 名称或“工作区已删除”。来源：`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.1/workspace-identity-by-id/guide.zh.md:12-22`。本仓创建的日程全部是既有席位会话目标 `{ kind: 'session', sessionId }`（`src/host/schedule-helpers.ts:104-112`），没有 `create.cwd`/`create.workspaceId` 路径；本仓例行事务面板仍通过原生 `scheduleTask` 右侧页签呈现单条任务（`src/client/panels/routines-panel.tsx:85`），所以 0.4 原生任务页新增的 Workspace 标签属于可见变化面。旧 0.3 宿主读到 v3 的 `schedule.json` 会被拒绝，这是升级 Note 已记录的不可回滚点。

**辅助模型与标题。** 0.4 的标题、时间线和翻译默认可走账号/密钥提供的 DeepSeek Flash，再退主模型；标题与翻译的推理等级也改变。`auxiliary-model-session-title` 在本仓被设为 `model: primary`（`patches/cabinet-core.patch.yml:301-304`），升级 Note 解释为保持 0.3 主路由与计费边界。默认组合里除标题外没有挂载时间线、翻译、自动审查的消费者，因此“其余三个槽”当前是服务定义而非默认功能路径；若用户/插件启用这些消费者，默认会再进入共享辅助模型策略。

**遥测启动策略。** 0.4 的 Web 组合在 `profileContext` 有 `runtimeVersion` 时也会开启 `desktop-product-telemetry` 与 `product-analytics`（0.3 只在 desktop 开启）；base 的 `session-telemetry-otel.mode` 从按环境变量求值改为由 launcher 在全部 overlay 之后应用 `DSH_TELEMETRY_MODE`；未设置/为空时 launcher 的默认通道为 `FEEDBACK,PRODUCT`，任何非空 `DSH_TELEMETRY_DISABLED` 仍是硬关闭。来源：`vendor/dsh/packages/bundle/web-app/cordis.patch.yml:44-64`、`vendor/dsh/packages/bundle/base/cordis.patch.yml:247-250`、`vendor/dsh/packages/boot/app-boot/README.zh.md:136`。本仓用补丁关闭两个产品分析行，bootstrap 又设 `DSH_TELEMETRY_DISABLED=1`；即使用户绕过 bootstrap 直接用 `dsh web`，产品分析行仍被补丁关闭，但 `session-log-deepseek` 这条独立通道不受其影响（见下）。

**会话日志上传。** 0.4 的辅助模型指南明确提示：即使标题请求发给 DeepSeek，仍可能携带会话事件与环境信息，遵循 `session-log-deepseek` 的上传设置；需要在不同提供方之间切换时尤其要注意。来源：`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.1/auxiliary-models/guide.zh.md:12-16`。这与产品遥测是两条通道：`session-log-deepseek` 默认 `enabled: true`（`vendor/dsh/packages/session/session-log-deepseek/README.zh.md:30-37`），`DSH_TELEMETRY_DISABLED` 不会关闭它；本仓补丁隐藏了设置里的上传开关（`ui-settings-session-log`、`session-log-download` 均在 `executive-shell.patch.yml:63-69` 禁用）但未关闭该插件。这是 0.4 之前已存在的通道，0.4 的辅助提供方分流会影响它，而升级 Note 只讨论了产品遥测与标题路由。

**权限与运行时默认。**

- 新建文本文件请求权限从 0600 改为 0644（POSIX，受 umask 限制）；`write`、`apply_patch` 与 `ctx.fs.writeText` 新建均受影响。来源：`vendor/dsh/docs/upgrade-guide/v0.4.0-rc.2/new-text-file-permissions/guide.zh.md:12-16`。
- `compaction-basic` 的压力触发公式不再扣输出上限，默认从 0.8/65536 改为 0.9/32768；默认 DeepSeek 路由在 943,718 tokens 才压缩（旧 727,040），摘要 `maxTokens` 跟随 `headroomTokens`（默认 65536）。本仓三档 preset 挂 `compaction-basic` 且未设阈值，会直接继承新默认。来源：`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.1/compaction-pressure-trigger/guide.zh.md:12-20`。
- pi-ai 1.10→1.11 移除 57 个聊天模型条目，降低 30 个模型容量，取消 2 个模型的一个推理档位；用户自定义席位的 `modelProfile` 或旧 `modelOverrides` 可能失效。来源：`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.1/pi-ai-1-11-model-catalog/guide.zh.md:12-24`。
- 团队协作选择现在写入 `agent-team.defaultEnabled`，新根 Session（包括普通分叉）在创建时读取，重启后仍生效。本仓 `ui-agent-team` 在 `executive-shell.patch.yml:76` 禁用，power-user overlay 会重新启用它（`:23`）。工具侧 `tool-agent-team` 在本仓三档与 headless 禁入列表内（`src/core/ifc/tool-catalog.ts:772,793,815`），所以这是“入口/服务默认”待验证，而不是已确认的越权工具。
- `workspace/session-stop` 从单会话 `{ sessionId }` 改为 `{ sessionIds }`，永久删除会以删除集合派发一次；监听方须停止自己拥有的工作并在 `deleteReleaseTimeoutMs` 内完成。本仓没有监听该事件（只监听 `workspace/session-archived` 与 `agent/disposed`），是否在“删除运行中的席位/事项会话”下仍能及时释放未证实。来源：`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.2/workspace-session-stop-session-ids/guide.zh.md:12-21`。

## 2. 对本仓的潜在影响

### 2.1 升级已显式处理的面

| 面 | 升级 Note / 补丁的动作 | 未覆盖的一层 |
|---|---|---|
| 自动标题 | `auxiliary-model-session-title` → `model: primary`（`cabinet-core.patch.yml:301-304`），有测试（`tests/host/cabinet-composition.spec.ts:947-959`） | D1 不在 `CORE_SECURITY_REDLINE_OVERRIDE_IDS`（`checks/gates/composition.ts:153-168`），不是不可覆盖的安全红线；0.4 新增的辅助模型设置页可能让用户误以为改共享默认即改标题，按任务覆盖页在 `ui-plugin-manager` 内 |
| 产品遥测 | `desktop-product-telemetry`、`product-analytics` 禁用（`cabinet-core.patch.yml:361-366`）；bootstrap 仍设 `DSH_TELEMETRY_DISABLED=1`（`bootstrap.mjs:856`）；0.4 launcher 在 overlay 后仍把非空 `DSH_TELEMETRY_DISABLED` 当硬关闭（`vendor/dsh/packages/boot/app-boot/README.zh.md:136`） | 独立的 `session-log-deepseek` 仍是默认开启，见 1.5 |
| Workspace 附加目录写面 | `session-environment` 禁用（`cabinet-core.patch.yml:370-371`），并在红线集合内 | 原生编辑/多文件夹 UI 本身被 board 遮住；`workspace/updateEnvironment` 仍可被其他代码写入。Host 的 `create(deskDir)` 归并风险见 2.3 |
| Workspace v3 | 生产代码改读 `defaultEnvironmentId`/环境主目录；测试夹具移除 `Workspace.path`；Note 记录主目录被改走后可能同名 Workspace 分裂 | 没有记录“多个 Workspace 同主目录时 create 返回第一个”的反向归并；也未固化 desk Workspace id |
| 客户端服务键 | `remote.userQuestions` → `remote:userQuestions`；可选桥与 double 同步 | `conversation.composer` 接管、超时提问、`ui-user-questions` 新状态仍需真实界面复核 |
| 默认组合与工作流 | 删除 `workflow*` 行、更新 headless 与闭集；纳入 `session-search-sqlite`、`auxiliary-model*`、`input-trigger`、`client-commands`、`ui-code-viewer` | radar 只审非 `preset-` 行；不审 UI 可达性、owner props 与后台默认的资源成本 |
| 会话搜索/召回 | 不迁 `session_recall` 到 `ctx.sessionSearch`；保留自己的 `sessionQuery` 索引与 `openAt` | 新 `session-search-sqlite` 仍默认启用并 warmup；它不是 `session_recall` 的后端 |

### 2.2 只到“类型/装配”而未到真实界面路径的部分

- 本仓的客户端契约多为**本地结构镜像**（`src/client/contract/contracts.ts`），不是从上游 owner 类型推导的精确参数类型；插槽注册还能接受忽略新增 prop 的组件。因此新增的 `available`、`collapsed`、`useProjection`、`workingDirectoryHost` 等语义即使被忽略，`pnpm typecheck` 也不会报错。
- 升级记录中的 5/5 typecheck、组合测试、`pnpm e2e` 12/12 证明的是安装、装配与冻结旅程，不是“0.4 新原生入口可达”。尤其本仓 board 遮蔽了整个 `WorkspaceBrowser`；仓内旅程主要走本仓自绘入口，因此即使 0.4 的新原生入口在本仓主界面不可达，这套证据也仍可能全绿（具体旅程是否覆盖原生入口需另行核对）。
- 本仓 CSS 的标记级抽查结果偏好：13 个 `data-*` 标记、主要 CSS 变量仍存在；但 `ConversationContent`/`InputBar` 结构、slot wrapper、右侧栏的新保留/后台模式、view 滚动标记语义都变了。没有本轮截图/DOM 比较，不能把“选择器仍在”当成“布局未变”。
- 新 `ui-code-viewer` 已随 Web 默认启用；`Settings → Models` 若可进入则出现辅助模型区，0.4 修订后的设置页也是新增视觉面。`executive-shell.patch.yml` 的 UI 降噪清单没有列举/处理它们；它们未必违反任何红线，但属于“界面降噪评审是否仍成立”的待核对项。
- 反向的一处是空白首页的账号问候：它是 0.4 新增的原生标题层，但很可能被本仓既有的“品牌窗口后隐藏标题组”选择器一并隐藏；若产品希望保留或明确不保留这个问候，需要真实页面判断，不能只凭选择器存在推断。

### 2.3 0.4 新默认/新路径中可能绕过既有 UI 降噪或三档隔离的项

1. **`session-search-sqlite`（最高优先核对）**：后端默认开启并 warmup，索引包含全部会话的思考内容；唯一主界面消费者被本仓 board 遮蔽；`session_recall` 的密级过滤在这个新索引之外。它不改变模型可见性，但改变了本地派生数据的落盘面；升级 Note 的“保留它”理由与主界面可达性不一致，需要审计明确它现在是纯后台成本还是另有消费者。
2. **辅助模型设置与标题覆盖**：普通设置页的共享辅助模型 selector 若可达即显示；标题被 D1 固定为 primary。用户改共享默认时不会改标题，但界面是否说明按任务覆盖？power-user overlay 重开插件管理器后，按任务改 `session-title` 的页面可见；需确认 D1 在通过 UI 写设置后的持久化/优先级，以及是否变成静默越过 D1 的路径。
3. **D2 的边界只覆盖产品分析/遥测**：`session-log-deepseek` 默认向外发送官方 API 的会话日志后缀，独立于 `DSH_TELEMETRY_DISABLED` 与 `product-analytics`；本仓隐藏了 UI 开关却未关闭它。0.4 的标题/时间线/翻译辅助模型导流会扩大“跨提供方时是否上传”的讨论面；当前只有标题被强制 primary。
4. **Workspace 同目录多实例**：0.4 允许主目录重复，且原生“编辑工作区”让用户更容易把 desk 目录加进另一个 Workspace。本仓 Host 的 `create(deskDir, '私人幕僚台')` 返回第一个匹配项，可能导致新席位会话/事项被归入非预期 Workspace，继而影响 `sessionIds`、归档、pin 与按 Workspace 的分组；`workspaceId` 没有固化在清单里。
5. **文件权限 0644**：新建的席位文件（含通过 `write`/`apply_patch` 产出的机密材料）请求权限从 0600 变为 0644；实际影响取决于宿主 umask 与 `deskDir`/父目录的穿越权限。本仓自己的 `SafeBoundaryFs` 另有原子写路径，不能假设与上游同一模式；这是“产物/记忆多一个本地可读副本”的审计点。
6. **remote-host 交付物动作**：0.4 对远程执行主机传 `available: false`；本仓动作忽略它，且不处理 `pending`。若本仓开放远程会话，可能出现“原生文件动作不可用但本仓成长动作仍显示”的错位；当前未证明主流程会暴露 remote-host。
7. **团队模式默认持久化**：0.4 让模型菜单里的团队开关写入全局 `agent-team.defaultEnabled`；本仓仅禁用 `ui-agent-team` 与在三档排除 `tool-agent-team`。一旦 power-user overlay 打开 UI，用户一次开启后会影响之后所有新根会话（包括本仓 Host 新建的席位/事项会话）的 `team/mode`，即使工具插件不在该 preset；需要实际验证其提示词/行为影响。
8. **默认 UI 行的“降噪”漂移**：`ui-code-viewer` 没有被关闭，新增代码查看器/快捷键会出现在原生文件预览；`Settings → Models` 新增辅助模型区。它们是否是本仓想要的静默桌面体验，需界面评审拍板，而不是沿用 0.3 的“UI 降噪已覆盖全部”的假设。

## 3. 需要 UI 实测的假设

1. **【待实测】0.4 原生 Workspace 新能力在本仓主界面是否完全不可达。** 静态依据：本仓 board 以 `priority: -10` 遮蔽 `sidebar.workspaces`（`action-board.tsx:1049`），而 0.4 的编辑工作区、添加文件夹、会话内容搜索都在 `ui-workspace` 的 `WorkspaceBrowser` 内；低数值优先渲染的语义见 `vendor/dsh/packages/client/ui-slots/src/client/index.ts:815`。观察：主界面 Workspace 菜单是否有“编辑工作区…”？能否添加第二个文件夹？搜索框是否返回正文命中？若全部不可达，这是“升级后新 UI 未被呈现”，不是布局 bug。
2. **【待实测】`session-search-sqlite` 在 UI 被遮住时是否仍付出成本。** 观察隔离 home 启动后是否创建/增长 `<DSH_HOME>/cache/session-search/`；用保留大量历史（并含 `cabinet-sealed` 会话）的副本量测首轮 CPU、内存、磁盘；搜索功能从本仓界面是否确实触发不到。还要看缓存文件/目录权限与清除方式。
3. **【待实测】`Settings → Models` 的共享辅助模型选择与 D1 的可见性关系。** 改共享默认后，自动标题是否仍走主路由（应如此，若任务级 primary 生效）；界面是否显示/解释标题任务的覆盖；power-user overlay 重开插件管理器后，改标题任务是否真正改变持久配置、覆盖关系如何、重启后是否仍生效。这是 D1 的界面入口与真实边界。
4. **【待实测】多个 Workspace 共用 desk 主目录时的归并。** 在隔离数据副本中让另一个 Workspace 的主目录也为 desk（或通过原生编辑/添加文件夹制造等价状态），再触发席位轮换/事项重开/新会话；观察 Host 的 `create(deskDir...)` 返回哪个 Workspace、席位 `currentSessionId` 被归到哪组、归档/pin 是否串组。注意当前主界面未必能直接制造该状态，需确认其他入口（包括 power-user/手工 profile）。
5. **【待实测】0644 新文件权限对机密产物的实际暴露面。** 在两个受控 umask（如 022 与 077）下用三档可写工具/`apply_patch` 新建文件，分别在文件系统检查产出、desk 目录、其父目录与 DSH home 的权限；同时检查 `session-search` 缓存与 SQLite 主文件权限。只有可穿越目录存在时，本机其他用户才能读到 0644 文件。
6. **【待实测】remote-host 会话下的交付物动作一致性。** 若当前 DSH 0.4 配置能建立带 `workingDirectoryHost` 的会话，打开含 presented 文件的回合，比较原生文件动作与本仓“收入资料库/沉淀打法”的显示/可用性；点击后验证 actionUrl 是否指向可访问主机。若本仓不支持远程会话，应明确记为不在支持范围，而不是默认它不会出现。
7. **【待实测】窄屏/drawer 下的 `sidebar.workspaces.collapsed`。** 0.4 新 owner 同时给 `wide` 与 `collapsed`；本仓 board 只读 `wide`。在窄屏抽屉打开/关闭、从宽侧栏过渡到 rail 时，观察自绘 board 是否仍以宽布局占据空间、按钮是否可点、与原生 header/footer 是否错位。该场景与 `sidebar.workspaces` 主覆盖强相关。
8. **【待实测】power-user overlay 下 `ui-agent-team` 的默认持久化。** 在隔离 profile 打开模型菜单的团队开关一次并重启，创建新的 primary/密封席位，检查 `team/mode` 是否被写入、提示词是否出现 Team 指引、是否与三档工具禁令冲突；同时确认 D2/D3 红线未被 overlay 重新打开。
9. **【待实测】有运行中派单/专事时的会话永久删除。** 0.4 的 `workspace/session-stop` 会等待监听方释放；本仓未监听该事件。用隔离 home 在派单进行中永久删除席位或事项根会话，观察删除是否超时/失败、本仓派单记录/子会话绑定是否留下悬挂；归档路径仍可作对照。
10. **【待实测】0.4 账号问候是否被本仓品牌 CSS 隐藏。** 登录一个已保存凭据的账号并刷新空白首页数次，对照原生默认 hero：观察 `conversation.hero.headline` 的账号问候是否出现、标题组是否被 `theme-surface.css:75-77` 隐藏；再与未安装本仓时的 DSH 0.4 页面比较。该测试区分“本仓自定义品牌有意取代标题”与“上游新增问候被无意吞掉”。

## 4. 实际读过的关键文件与证据命令

### 4.1 一手升级指南与上游源码

- `vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.1/workspace-environment/guide.zh.md`（workspace v3、主目录/环境）
- `vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.1/workspace-identity-by-id/guide.zh.md`（schedule v3、workspaceId、标题/错误变化）
- `vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.1/workspace-client-environments/guide.zh.md`（编辑工作区、环境流、UI 注入接口）
- `vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.1/auxiliary-models/guide.zh.md`、`.../compaction-pressure-trigger/guide.zh.md`、`.../pi-ai-1-11-model-catalog/guide.zh.md`、`.../new-file-preview-removal/guide.zh.md`
- `vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.2/session-search-service/guide.zh.md`、`.../session-search-remote-stream/guide.zh.md`、`.../conversation-scroll-marks/guide.zh.md`、`.../transcript-width-variables/guide.zh.md`、`.../team-menu-default/guide.zh.md`、`.../workspace-session-stop-session-ids/guide.zh.md`、`.../input-trigger/guide.zh.md`、`.../client-commands/guide.zh.md`
- `vendor/dsh/docs/upgrade-guide/v0.4.0-rc.2/new-text-file-permissions/guide.zh.md`
- `vendor/dsh/packages/client/ui-workspace/src/client/{index.ts,contract/slots.ts,navigation.ts,rows/WorkspaceBrowser.tsx,EditProjectDialog.tsx}`
- `vendor/dsh/packages/client/ui-sidebar/src/client/{SidebarRoot.tsx,contract/slots.ts}`
- `vendor/dsh/packages/client/ui-conversation/src/client/{skeleton/ConversationContent.tsx,contract/slots.ts,skeleton/EmptyHero.tsx}`
- `vendor/dsh/packages/client/ui-slots/src/client/index.ts`（priority/“lowest renders”）
- `vendor/dsh/packages/client/ui-settings-models/src/client/{ModelsSection.tsx,AuxiliaryModels.tsx,PluginModels.tsx}`
- `vendor/dsh/packages/client/ui-deliverables/src/client/{Deliverables.tsx,file-actions.ts}`
- `vendor/dsh/packages/client/ui-sidebar-right/src/client/{contract/slots.ts,service.ts}`、`.../ui-chat/src/client/contract/slots.ts`、`.../ui-user-questions/src/client/index.ts`
- `vendor/dsh/packages/session-search/session-search-sqlite/README.zh.md`
- `vendor/dsh/packages/bundle/base/cordis.patch.yml` 与 `vendor/dsh/packages/bundle/web-app/{cordis.patch.yml,presets/*.patch.yml}`
- `vendor/dsh/packages/workspace/workspace/src/index.ts`（`createCanonical` 的同目录返回逻辑）
- `vendor/dsh/packages/session/session-log-deepseek/README.zh.md`

### 4.2 本仓文件

- `notes/implemented/architecture/2027-01-01-dsh-040-migration-and-boundaries.md`（尤其 :29-33、:38、:47、:56-68）
- `notes/implemented/architecture/2026-12-15-dsh-030-migration-and-boundaries.md`
- `docs/contracts/security.md`、`docs/contracts/product.md`（遥测/隔离边界；`security.md:103`）
- `packages/dsh-smart-assistant/patches/cabinet-core.patch.yml`（D1/D2/D3、session-query）
- `packages/dsh-smart-assistant/patches/executive-shell.patch.yml`（UI 降噪行）
- `packages/dsh-smart-assistant/src/client/board/action-board.tsx`（`:36-44` 只读 `wide`，`:1049` priority -10）
- `packages/dsh-smart-assistant/src/client/board/brand-and-home.tsx`、`src/client/index.ts`、`src/client/contract/{contracts.ts,runtime.ts,theme-surface.css}`
- `packages/dsh-smart-assistant/src/client/conversation/{growth-slots.tsx,matter-cards.tsx,sidebar-slots.tsx,subagent-preview-composer.tsx}`
- `packages/dsh-smart-assistant/src/client/reader/reader-tab.tsx`、`src/client/panels/routines-panel.tsx`
- `packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts`（`:772,793,815` 团队工具禁入清单）
- `packages/dsh-smart-assistant/src/host/{seat-lifecycle.ts,dispatch-coordinator.ts,seat-effort-controller.ts,matter-coordinator.ts}`
- `packages/dsh-smart-assistant/bootstrap.mjs`（`:856` `DSH_TELEMETRY_DISABLED`）
- `packages/dsh-smart-assistant/src/host/tools/session-recall-tool.ts`
- `tests/host/cabinet-composition.spec.ts`（`:850-960` 红线/闭集；`:968-1000` power-user overlay）
- `tools/dev/overlays/power-user.overlay.yml`

### 4.3 已实际运行的只读证据命令

```sh
git -C vendor/dsh ls-tree --name-only 22a53e17        # 旧 tag 对象可读
git -C vendor/dsh diff --shortstat 22a53e17 29eacede -- packages docs
git -C vendor/dsh diff --name-status 22a53e17 29eacede -- packages/client
git -C vendor/dsh diff 22a53e17 29eacede -- packages/bundle/base/cordis.patch.yml
git -C vendor/dsh diff 22a53e17 29eacede -- packages/bundle/web-app/cordis.patch.yml
git -C vendor/dsh diff 22a53e17 29eacede -- packages/client/ui-workspace/src/client
git -C vendor/dsh diff --unified=3 22a53e17 29eacede -- packages/client/ui-conversation/src/client/skeleton/ConversationContent.tsx
git -C vendor/dsh diff --unified=3 22a53e17 29eacede -- packages/client/ui-conversation/src/client/skeleton/EmptyHero.tsx
git -C vendor/dsh diff --unified=3 22a53e17 29eacede -- packages/client/ui-chat/src/client/chat/TurnTailNodeView.tsx
git -C vendor/dsh diff --unified=3 22a53e17 29eacede -- packages/client/ui-sidebar/src/client/SidebarRoot.tsx
git -C vendor/dsh diff 22a53e17 29eacede -- packages/client/ui-deliverables/src/client/Deliverables.tsx
grep -rn 'sessionSearch' vendor/dsh/packages/client --include='*.tsx' --include='*.ts'
grep -n 'priority' vendor/dsh/packages/client/ui-slots/src/client/index.ts
grep -nE 'DSH_TELEMETRY_DISABLED|DSH_TELEMETRY_MODE' vendor/dsh/packages/boot/app-boot/README.zh.md
```

未执行浏览器操作、CUA、E2E、截图、`pnpm test/check` 或任何写入宿主存储/配置的命令。以上源码结论都保持可被后续真实界面证据否定。

## 5. 建议的核对清单

- [ ] 确认 0.4 原生 Workspace 的“编辑工作区/添加文件夹/会话内容搜索/Workspace 标记”在本仓主界面是否有入口；分别记录本仓入口与原生入口。
- [ ] 在含机密/离线历史的隔离 home 上，确认 `session-search-sqlite` 的索引路径、文件权限、内容范围、首建成本与是否可以清除/禁用。
- [ ] 记录 `Settings → Models` 辅助模型区在普通用户界面是否可见，以及修改共享默认后标题、时间线、翻译分别采用哪个提供方。
- [ ] 在 power-user overlay 下验证 D1 的按任务覆盖入口：改标题任务后的持久化、重启效果与是否覆盖 profile/bundle 默认；同时确认 D2/D3 红线仍被门禁锁住。
- [ ] 制造并观察“多个 Workspace 同主目录”场景，确认本仓新建席位/事项会话归属哪个 Workspace，以及归档/置顶是否串组。
- [ ] 以 022/077 两种 umask 检查 `write`/`apply_patch` 与插件写入新建文件、desk 目录、DSH home 及搜索结果缓存的权限。
- [ ] 如存在 remote-host 会话，比较原生文件动作与本仓成长动作的显示/可用性，并检查点击后的目标主机访问。
- [ ] 在窄屏/抽屉/rail 过渡中检查 `sidebar.workspaces.collapsed` 缺失时的 board 布局、点击和与原生 header/footer 的对齐。
- [ ] 在 power-user overlay 下验证 Team 默认值、新建席位/事项会话的 `team/mode` 与工具禁入清单是否一致。
- [ ] 在派单进行中永久删除一个席位/事项会话，观察 `workspace/session-stop` 的释放时限、失败表现与悬挂派单。
- [ ] 对照 0.4 内置 preset 的 `progress-updates`/`delegation` 变化，记录本仓三档是否选择继承；核对现有闭集 radar 是否覆盖处于 preset 内部的行。
- [ ] 对照原生 DSH 0.4 的空白首页，确认账号问候层（`conversation.hero.headline`）在本仓品牌 CSS 下的实际可见性，并判定这是有意替换还是遗漏。
