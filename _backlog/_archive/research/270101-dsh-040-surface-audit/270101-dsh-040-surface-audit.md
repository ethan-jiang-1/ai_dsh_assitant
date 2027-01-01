---
topic: DSH 0.4.0 升级后的 Web 界面、衔接与底层支持审计
intent: 以真实用户路径逐页取证，把界面异常与 0.4.0 升级面、测试观测面和适配边界交叉核对，形成可复核的问题地图与治理选项
---

# DSH 0.4.0 升级后的全界面审计：逐页证据与体系化问题地图

> 状态：调研中 ｜ 首写：2027-01-01
> 方法：隔离 e2e world 真实启动 Web；逐页观察与交互；对照 DOM、截图、请求/日志、会话与磁盘落盘；再用源码与上游契约反证。自动化为基线，不替代目视与判断。
> 本轮没有修改产品源码，也没有新开 BUG 卡；以下先给事实、根因候选与治理选项，等用户决定取舍。

## 0. 执行摘要（先看这一段）

在已检查的页面与交互上，0.4 没有把核心界面弄坏：J1–J12、第二次脏态走查、视口/深色/英文和真实点击复核都通过。真正值得优先处理的，是升级后**组合覆盖、界面真相与测试观测面**之间的错位：

- **后台仍在为不可达 UI 付成本。** `session-search-sqlite` 仍 active 并生成索引，但唯一客户端消费者被 Action Board 遮住；`session-log-deepseek` 也仍 active，用户可见的 Session Log 开关却被本仓隐藏。
- **设置页会让人改一个不影响标题的值。** 设置 → 模型仍称“辅助模型用于生成会话标题”，但 D1 已把标题固定为 `primary`，按任务覆盖入口又被禁用的插件管理器挡住。
- **异步区先显示假空，测试用固定等待赌状态。** 例行页承诺待办约 1.5 秒后才出现；`walk:dirty` 第一次在 4 秒窗口内没等到按钮，第二次复跑通过。`walk` URL 模式也出现一次 CDP 超时、复跑通过。
- **走查存在假绿。** 斜杠菜单检查只断言“没有坏项”，不要求菜单出现；第一次 URL 走查 `count=0` 仍然绿。
- **用户可见字符串承担机器身份。** 原生“自动化任务”页显示 `[Routine]` 前缀，而这个前缀同时是同步识别标记。

需要用户先拍板的四个边界：

1. `session-search-sqlite`：默认关闭，还是重新暴露原生内容搜索入口？
2. `session-log-deepseek`：保留并显式说明，对 Cabinet 会话排除，还是默认关闭？
3. 共享辅助模型 UI 与 D1：隐藏/降噪该区，还是保留并标注标题已固定、同时开放任务级覆盖？
4. 0.4 原生 Workspace 新能力：采用、替换，还是明确不采用并修正相关后台服务的保留理由？

第二轮补证已经确认了 `session-log-deepseek` 的 wire 语义、D1 的标题覆盖优先级，以及关闭 `session-search-sqlite` 后主界面走查仍通过；首轮治理建议可以进入决策，底层身份/权限/远程主机/运行中删除则仍需专项验证或明确延后。详见第 7 节。

## 1. 范围与问题

这次不是只验“插件能否安装”。要回答三层问题：

1. **界面层**：开屏、左栏行动看板、各视角、会话/事项/专席、右栏、记忆与规矩、成长/收件箱、设置与归档等真实页面，在 0.4.0 上是否仍然可读、可点、可恢复。
2. **衔接层**：原生 UI 槽位、会话切换、事项与专席联动、路由与认证、异步状态与刷新/重载、审批/提问/交付物等跨插件衔接是否仍然成立。
3. **底层支持层**：Workspace v3、存储域升级、会话标题/搜索、默认组合与三档隔离等升级变化，是否在真实路径上造成静默退化或错误提示。

本轮同时记录“测试/门禁为什么没抓到”，以便判断修一处还是修一类观测面。上游差异的逐条来源、行号与待实测清单另见 [DSH 0.4.0 上游变化面](270101-dsh-040-upstream-delta.md)。

## 2. 审查环境与基线

### 2.1 隔离实例

- 入口：`pnpm e2e:ui`；home 为 `runtime/e2e/home`，不是用户的 `runtime/harness-home`。
- 实例：`http://127.0.0.1:49316/`（带一次性 token 打开；token 不入报告）。
- preflight：`pluginInventory: 182/247 active, cabinet-host & cabinet-roster ACTIVE`；bundle 与 Remote manifest 均可解析；locale 中文、主题跟随系统。
- 版本：分发包 `0.6.0`；DSH 钉位 `dsh-v0.4.0-rc.2`；支持范围 `>=0.4.0-rc.2 <0.5.0-0`。
- 仓库状态：`0ff9465a`，工作区干净；用户 `3085` dev 实例与当前会话 `3080` 未触碰。

### 2.2 已有自动化基线

- `pnpm cdp:journeys` 的 J1–J12 全部通过（UI + disk + session ledger；assistantCalls=7、activeSessions=4、approvalAsks=0）。注：本次以 `pnpm cdp:journeys --help` 调用时脚本未显示帮助而直接执行了完整旅程，这本身是开发者工具的命令行体验观察，不混同产品界面结论。
- 升级提交记录：`pnpm check`（235 文件/1952 例、17/17 门禁）、`pnpm e2e` 12/12、`release-smoke`、`upgrade-smoke`、`pack-parity` 等通过；本轮不重复引用未由自己复跑的证据作为界面结论。

### 2.3 本轮真实走查结果：两条门禁都不是确定性绿

| 命令 | 第一次运行 | 第二次运行 | 说明 |
|---|---|---|---|
| `pnpm walk`（URL 模式，1600×1000，隔离 e2e home） | 失败：右栏成果速览接管与设置两步各出现 `CDP evaluate timed out after 60000ms` | 通过：0 failures | 真实鼠标复现右栏接管、切文件页、收起、设置弹窗、角色设定/安全记录均正常。属于走查工具的交互/等待模型不稳定，不是已复现的产品功能损坏。 |
| `pnpm walk:dirty`（CI 阻塞门，种子脏态） | 失败：`overdue-restate-and-undo-disk-roundtrip`，`restate button missing` | 通过：20 个步骤全绿，含 6 个视口与英文暗色 | 失败截图稍后能看到“改口径”按钮；新起脏态 home 的首次测量显示，打开例行页时先显示“暂无待跟踪的承诺事项”，约 1.54 秒后才出现真实到期卡片。UI 缺少承诺加载态，门禁的 4 秒等待在负载下会错过按钮。 |

这两次失败/通过发生在同一份代码与同类隔离环境上。结论不是“全绿”，也不是“功能坏了”，而是：**界面在已检查路径上基本可用，但测试资产对时序和合成交互敏感，既会假红，也会在缺少正向断言时假绿。** 具体证据见第 3 节与第 5 节。

### 2.4 真实点击复核

除走查外，本轮用独立 headless Chrome 以真实 `Input.dispatchMouseEvent` 打开并操作了：设置（通用/模型/远程连接）、右栏成果速览接管、切到原生文件页、收起右栏、打开 Markdown 预览、我的幕僚高级区、角色设定、安全记录、新增专席、记忆双透镜/搜索/后台整理/原始文件、例行开关与原生“自动化任务”双向同步。上述操作均未出现页面崩溃或控制台异常；唯一稳定观察到的问题是第 3.3 节的承诺待办假空、第 3.5 节的设置语义不一致，以及第 3.3 节的 `[Routine]` 文案泄漏。

## 3. 逐页观察

### 3.1 开屏与左栏行动看板

- 开屏：品牌、主理人锚点、三张起手卡、输入框、模型/深度选择、左栏三视角、底部三入口均正常；没有 `⊕ 新会话`、开发者面板或原生日志面板泄漏。通过。
- 斜杠菜单：真实键盘输入 `/` 后出现 4 项：文件、模型、routine、指定协作幕僚 ask；无 `goal/compact/permission/export` 等开发命令。通过。
- 斜杠菜单的自动化断言存在假绿：`v55-slash-menu-purified` 的 `ok` 只要求 `bad.length === 0`，不要求 `items.length > 0`（[webui-ux-walk.ts](../../../../probes/cdp/webui-ux-walk.ts#L774-L789)）。第一次 URL 走查时该检查的 `count=0` 仍然绿；真实输入证明菜单本身是好的，但如果菜单真的打不开，这条检查也不会红。这是测试观测面问题，不是当前界面问题。
- 走查截图里底部“记忆”按钮常带蓝色焦点环，即使当前在“例行/幕僚”页；真实鼠标点击后焦点会移到目标按钮，这是走查用 `element.click()` 合成点击留下的焦点，不是产品焦点状态错误。记录这一点是为了避免把工具假象当产品缺陷。

### 3.2 记忆页

- “它记得的 / 学会的打法与资料”双透镜、搜索（输入“时区”返回 1 条）、幕僚下拉（4 席加占位）、快速记一条（空输入禁用、输入后可提交，本次未保存）、后台整理记录与恢复、原始文件（USER.md / shared/MEMORY.md / 返回 / 取消 / 保存修改）均正常。通过。
- 低置信观察：学会的打法页 13 个内置项均显示“命中 0”。目前无法确认这是“尚未命中查询”的正常计数还是会让普通用户误以为能力未生效；不列为缺陷，后续可考虑文案解释。

### 3.3 例行事务与原生“自动化任务”

**已证实的界面问题：承诺待办缺少加载态，先显示假空。**

- 打开例行页时，`commitmentsMd` 初始为 `''`，读取 `shared/commitments.md` 前会直接渲染空状态“暂无待跟踪的承诺事项”；读取完成后才出现“到期待复审（1）”和真实卡片（[routines-panel.tsx](../../../../packages/dsh-smart-assistant/src/client/panels/routines-panel.tsx#L42-L56)、[cards.tsx](../../../../packages/dsh-smart-assistant/src/client/contract/cards.tsx#L631-L746)）。
- 首次测量：打开后第 0 次轮询为空态，按钮在 1539ms 出现；`api/cabinet.file?key=shared%2Fcommitments.md` 耗时 1632ms。`pnpm walk:dirty` 第一次运行在 4 秒窗口内没有等到 `dsha-overdue-restate-cmt-dirty-overdue`，判定 `restate button missing`；稍后截图却能看到“改口径”按钮。第二次运行同一门禁通过。
- 影响：用户会先看到“没有承诺”的错误空态，再看到内容突然出现；测试会因固定 4 秒等待而偶发红灯。这是同一机制的两面：**异步数据没有加载态，观测面用时间赌状态**。应优先把它当成界面状态建模问题，而不是简单把测试等待改长。

**已证实的衔接事实（通过）：** 打开“每日晨间简报”开关后，原生“自动化任务”页出现 `[Routine] 每日晨间简报`，排程为工作日 08:30；关闭后该行消失并出现“已暂停”提示。`ScheduleService` 与 0.4 的存储域升级在这条路径上工作正常。开关按钮本身有 `role="switch"`、`aria-checked` 与中英文 label（外层 `data-testid` 是包装 span），可访问性结构正确。

**已证实的文案/耦合问题：** 原生中文“自动化任务”页显示英文前缀 `[Routine]`。这个前缀同时是同步识别标记（[routines.ts](../../../../packages/dsh-smart-assistant/src/core/roster/routines.ts#L244-L299)）。普通用户看到的是中英混排；系统把“用户可见标题”当成了“机器身份”。这不是简单改个翻译能解决的：如果直接本地化前缀，可能破坏按标题识别/清理日程的逻辑。更稳的路线是把同步身份放到结构化 metadata 或稳定 ID，而不是标题字符串。

### 3.4 我的幕僚

- 席位画廊、提示条、直接对话、空白专席首屏、新增专席表单、角色设定（4 席切换、保存人设）、安全记录（只读空态）均正常；未发现 0.4 升级后的布局错位、英文泄漏或原始 ID 泄漏。通过。
- 新增专席的显示名占位是“法务顾问”，保存按钮在空表单时看似可点；走查的 `emptyRoleBlocked` 检查确认空表单提交会被拦住。当前不列为缺陷。

### 3.5 设置：辅助模型与 Session Log 的语义缺口

**已证实：辅助模型设置页与 Cabinet 的 D1 覆盖不一致。**

- 设置 → 模型页显示“辅助模型：辅助模型用于生成会话标题、自动审查等任务。你可以在对应插件的设置里为某项任务单独选模型。”并给出“默认辅助模型”选择器。
- 但 Cabinet 在 [cabinet-core.patch.yml](../../../../packages/dsh-smart-assistant/patches/cabinet-core.patch.yml#L309-L311) 把 `auxiliary-model-session-title` 固定为 `model: primary`，标题不会使用共享辅助模型。普通设置页没有显示这个任务级覆盖。
- 第二轮源码核对确认了这个优先级：上游 `auxiliaryModel.select()` 先取任务覆盖 `override.model`，只有值为 `auxiliary` 时才读取共享默认模型；`primary` 直接走会话主路由（[vendor index.ts](../../../../vendor/dsh/packages/llm/auxiliary-model/src/index.ts#L224-L230)）。因此 D1 生效时，共享辅助模型选择器不会改变会话标题。
- 文案指向的“对应插件的设置”在默认 Cabinet 中不可达：`ui-plugin-manager` 被 [executive-shell.patch.yml](../../../../packages/dsh-smart-assistant/patches/executive-shell.patch.yml#L13) 整行禁用；插件清单确认 `ui-settings-models` active、`ui-plugin-manager` disabled。用户只能看到一个不会影响会话标题的共享默认值（它是否影响其他辅助任务取决于相应消费者是否启用；当前默认组合里除标题外的辅助消费者是否挂载仍需核对）。
- 影响：用户可能误以为改了标题模型，实际标题仍走主路由；也可能按文案去找一个不存在的按任务设置入口。这是 0.4 新增辅助模型 UI 与本仓 D1 覆盖之间的“界面真相”缺口，而不是配置值本身错了。D1 保持 0.3 主路由的边界在配置上成立。

**已证实：Session Log 上传开关被隐藏，但上传通道仍启用。**

- 插件清单：`session-log-deepseek` 为 `enabled: true`、`fiberPhase: active`；`ui-settings-session-log` 与 `session-log-download` 被 [executive-shell.patch.yml](../../../../packages/dsh-smart-assistant/patches/executive-shell.patch.yml#L62-L65) 禁用。设置 → 通用里没有任何“上传 Session Log”开关或说明。
- 上游 [README.zh.md](../../../../vendor/dsh/packages/session/session-log-deepseek/README.zh.md#L30-L37)：`enabled` 默认 `true`，会随符合条件的官方 API 请求发送 `dsh_session_log` 会话日志后缀；Web 开关本应通过 Host 配置持久化 `enabled`；`DSH_TELEMETRY_DISABLED` 不关闭这条通道。
- 上游单测进一步把 wire 语义钉住：`deepseek.com` 及其子域请求带 `dsh_session_log`，不符合条件的主机不带；`enabled: false` 时字段被省略（[upload.spec.ts](../../../../vendor/dsh/packages/session/session-log-deepseek/tests/upload.spec.ts#L84-L90)、[upload.spec.ts](../../../../vendor/dsh/packages/session/session-log-deepseek/tests/upload.spec.ts#L304-L317)）；`Config.enabled` 默认 `true`（[src/index.ts](../../../../vendor/dsh/packages/session/session-log-deepseek/src/index.ts#L70)）。本轮仍未发真实官方请求，但“默认开启 + 官方主机带字段 + 关闭可停”已有源码与上游单测覆盖。
- 本仓的 D2 只关闭了 `desktop-product-telemetry` 与 `product-analytics`；产品/安全合同也只声称“关闭 Web 产品遥测”，没有关闭或解释这条会话日志通道。本轮没有发起官方模型请求，因此没有观察到实际外发；这里确认的是“通道启用 + 用户开关隐藏 + 说明未覆盖”的事实。
- 影响：这是升级 Note 没覆盖的隐私/透明度边界。它不是 0.4 新引入的插件，但 0.4 的辅助模型分流让它更值得明确：用户以为关闭了遥测，是否知道官方 API 请求仍会携带会话日志后缀？需要产品层面决定“保留并解释 / 对 Cabinet 会话排除 / 关闭”。

### 3.6 右栏、文件页与原生 Workspace 新能力

- 右栏“成果速览”接管、切换到原生文件页、收起右栏均正常；原生文件页列出工作台根、deliverables/inbox/README.md。打开 README.md 时先短暂显示“文档渲染中...”，随后正常渲染 Markdown；没有卡死。通过。
- 0.4 的 `ui-code-viewer` 处于 active；本轮只验证了 Markdown 预览，没有用代码文件验证新代码查看器的行号/查找/只读行为，列为覆盖缺口。
- 0.4 原生 Workspace 的“编辑工作区 / 添加文件夹 / 会话内容搜索”都在原生 `WorkspaceBrowser` 里；本仓 Action Board 以 `priority: -10` 占据 `sidebar.workspaces`（[action-board.tsx](../../../../packages/dsh-smart-assistant/src/client/board/action-board.tsx#L1049)），主界面没有这些入口。不是布局 bug，但意味着 0.4 新增的原生工作区能力对普通用户不可达，且下面这个后台服务失去了它的 UI 消费者。
- 为避免把“客户端唯一消费者”误读成“全仓无消费者”：上游源码里确有实验性 `tool-session-query` 消费 `ctx.sessionSearch`，但本仓明确不挂载它（`docs/contracts/presets.md` 的安全否决），插件清单也没有它的 active 条目；`session-controller` 的搜索端点存在，但当前主界面没有 active UI 调用它。因此在 Cabinet 当前 active 组合中，`session-search-sqlite` 仍没有实际 UI 消费者。

### 3.7 视口、深色与英文

- `pnpm walk:dirty` 的第二次运行通过：1440×900、1280×800、1024×768、1024×560 窄轨、720×450 抽屉、390×844 移动端记忆/例行/幕僚，以及深色和英文叠加均无几何/文本纯度失败。
- 目视抽查 1024×560 窄轨、390×844 移动端、1280×800 深色：未见裁切、遮挡或中文泄漏。窄轨下 Action Board 只保留图标、顶部待拍板/待确认提示仍可见；移动端记忆冲突卡与输入框可读。通过。
- 0.4 新增 `sidebar.workspaces.collapsed` owner prop，本仓 board 只读取 `wide`；本轮几何检查没有暴露问题，但这是 0.4 新增语义未被消费的潜在风险，留在第 4 节的未验证项。

### 3.8 本轮未覆盖

- 已登录账号的 `conversation.hero.headline` 账号问候是否被本仓品牌 CSS 隐藏（需要真实账号登录，不能用当前 e2e 凭据替代）。
- 远程执行主机（`workingDirectoryHost`）下原生交付物动作与本仓成长动作的可用性一致性。
- power-user overlay 重开 `ui-plugin-manager` 后，D1 任务级覆盖是否能在 UI 中被改写、以及 D2/D3 红线是否仍锁住。
- 运行中派单/专事被永久删除时，0.4 `workspace/session-stop` 的释放时限；本仓当前未监听该事件。
- 真实官方 API 请求是否实际携带 `dsh_session_log`（本轮没有发起该请求，未观察实际外发）。
- 代码文件的新 `ui-code-viewer` 行为；团队模式默认持久化；`progress-updates` 是否应被三档预设继承。

## 4. 升级面交叉核对

| 升级面 | 本轮结论 | 证据/说明 |
|---|---|---|
| 槽位、主要 DOM 标记、主题变量 | 未发现改名/删除；核心界面可用 | 上游差异材料抽查 13 个 data-* 标记、主要 CSS 变量与槽位；12/12 冻结旅程、第二次脏态走查、真实点击均通过。 |
| Workspace v3 与主目录 | 生产代码已改用环境主目录/workspaceId；默认路径工作正常 | 升级 Note 与源码；但 `workspaceRegistry.create(path)` 在同目录多 Workspace 时返回注册表第一个（[vendor index.ts](../../../../vendor/dsh/packages/workspace/workspace/src/index.ts#L1006-L1009)），本仓多处直接信任 `create(deskDir)` 的返回值。 |
| 0.4 原生 Workspace 新 UI | 主界面不可达 | Action Board 覆盖 `sidebar.workspaces`；没有“编辑工作区/添加文件夹/内容搜索”入口。是产品范围决策，不是布局缺陷。 |
| `session-search-sqlite` | active，但主界面唯一消费者被遮蔽；关闭后主界面走查通过 | 隔离 e2e home 已生成 `cache/session-search`（约 900KB，文件 600）；本仓 `session_recall` 仍走 `sessionQuery`，不消费新索引；客户端只有 WorkspaceBrowser 消费 `sessionSearch`；实验性 `tool-session-query` 未挂载；关闭实验的 URL walk 0 failures。 |
| 辅助模型与标题 | 配置上 D1 保持 primary；界面上共享默认值仍宣称用于标题 | 设置 → 模型页可见；`ui-plugin-manager` 禁用使按任务覆盖不可达。 |
| 产品遥测/多文件夹写根 | D2/D3 生效 | 插件清单：`product-analytics`、`desktop-product-telemetry`、`session-environment` 均 disabled。 |
| Session Log 上传 | 通道 active，开关被隐藏 | 见 3.5；升级 Note 的 D2 只覆盖产品分析/遥测，没有覆盖这条独立通道。 |
| 新文本文件权限 | 观察到 644，且目录权限混用 | 隔离 home 本身 700；cabinet/desk/shared/advisors 为 755；USER.md、shared/MEMORY.md、知识文件为 644，routines.json 为 600。上游 0.4-rc.2 将新建文件请求从 0600 改为 0644（受 umask 限制）。当前 home 700 使其他用户无法穿越，故不是已证实的外部泄露；属于纵深防御与一致性问题。 |
| 新 UI 行 | `ui-code-viewer` active；`ui-plugin-manager` disabled；`ui-settings-models` active | 插件清单；新代码查看器与辅助模型区是 0.4 的新可见面，需要产品确认是否保留/降噪。 |
| 默认 preset 的 `progress-updates` | 本仓三档自有 preset 不继承；闭集雷达只审非 preset 顶层行 | 是产品行为选择，不是当前装配错误；但升级检查需要知道这个盲区。 |
| `remote-host` 交付物动作 / `workspace/session-stop` / team 默认 | 未证实，未在本环境触发 | 需要专门隔离场景；本轮只记录为后续风险。 |

**正面结论也要保留：** 在已检查的页面与交互中，0.4 没有造成核心界面崩溃；J1–J12、第二次脏态走查、视口/深色/英文、真实点击复核均通过。当前主要问题不是“页面坏了”，而是**升级后的组合/数据流/界面真相与测试观测面没有对齐**。

## 5. 问题地图（按根因候选归并）

| 编号 | 观察 | 证据等级 | 影响/根因候选 |
|---|---|---|---|
| F-01 | 例行页承诺待办先显示“暂无待跟踪的承诺事项”，约 1.5 秒后才出现真实卡片；`walk:dirty` 第一次在 4 秒内等不到“改口径” | 已证实（本机 UI + 首次测量 + 失败/通过两次门禁） | 异步数据缺少加载态；测试用固定等待赌状态。用户看到假空，CI 偶发假红。 |
| F-02 | 设置 → 模型显示共享“辅助模型”用于生成会话标题，但 D1 把标题固定为 primary；按任务覆盖入口被禁用的插件管理器挡住 | 已证实（UI 截图 + 插件清单 + 补丁） | 0.4 新 UI 与 Cabinet 覆盖之间缺少“界面真相”；用户可能误以为改了标题模型。 |
| F-03 | `session-log-deepseek` active，`ui-settings-session-log` 与 `session-log-download` disabled；升级 Note 的遥测段未覆盖它 | 配置/代码已证实；实际外发未观测 | 独立于产品遥测的会话日志上传通道仍在，用户无法在界面看到/关闭；需要产品隐私决策。 |
| F-04 | `session-search-sqlite` active，隔离 home 生成约 900KB 索引；客户端唯一消费者 WorkspaceBrowser 被 Action Board 遮蔽；`session_recall` 不消费它；实验性 `tool-session-query` 未挂载；关闭后 URL walk 通过 | 已证实（插件清单 + 缓存目录 + 源码 + 关闭实验） | 为不可达 UI 付磁盘/CPU/额外敏感副本；升级 Note 保留它的理由（原生侧栏内容搜索）在主界面不成立；当前 active 组合里没有实际 UI 消费者。 |
| F-05 | 第一次 `pnpm walk` 两步 60 秒 CDP 超时，第二次通过；真实鼠标复现通过 | 已证实为不稳定现象，未复现产品功能损坏 | 走查工具的合成点击/等待模型对负载和焦点敏感；门禁不是确定性绿。 |
| F-06 | 斜杠菜单检查 `count=0` 仍通过；代码只断言 `bad.length===0`，不断言菜单存在 | 已证实（源码 + 两次运行 count 0/4） | 假绿：菜单若彻底打不开，检查仍会通过；需要正向存在性断言。 |
| F-07 | 中文“自动化任务”页显示 `[Routine]` 前缀；该前缀同时是同步识别标记 | 已证实（UI + 源码） | 用户可见标题承担机器身份；直接本地化可能破坏同步，属于字符串身份耦合。 |
| F-08 | 隔离 home 700，但 cabinet 内目录 755、多份私有 Markdown 644；routines.json 600 | 已证实（本机 stat） | 0.4 新建文件权限从 0600 改 0644 的纵深防御问题；当前 700 home 缓解，但权限不一致。 |
| F-09 | 多个 Workspace 同主目录时 `create(path)` 返回注册表第一个；本仓多处直接信任返回值 | 静态证实；未在默认 UI 复现 | 可能导致新席位/事项归入非预期 Workspace，进而影响归档/置顶/分组；升级 Note 只记了“主目录被改走”的分裂风险。 |
| F-10 | 0.4 原生 Workspace 编辑/多文件夹/内容搜索在主界面不可达 | 已证实（UI + 源码） | 不是 bug，是产品范围：本仓整体替换了原生侧栏，却没有为这些新能力做“采用/替代/不采用”的显式决定。 |
| F-11 | 已登录账号问候、remote-host 动作、运行中删除、power-user 覆盖、代码文件查看器、team 默认、`progress-updates` | 未验证 | 本轮环境无法或未触发；不能写成“没问题”，只能留待专门场景。 |

### 根因分组

- **R1 · 组合覆盖只对齐“行是否启用”，没有对齐“是否还有可达消费者 / 用户能否理解默认值”。** 典型是 F-02/F-03/F-04/F-10。升级 Note 与闭集测试证明了“哪些行 active/disabled”，但 active 不等于有界面消费者，disabled 也不等于用户知道边界。`session-search-sqlite` 是最清楚的反例：为了一个被本仓遮住的 UI 继续建索引。
- **R2 · 异步 UI 缺少加载态，测试用固定等待与合成交互。** F-01/F-05/F-06 同源：界面把“尚未加载”画成“空”，走查把“还没出现”当成“缺失”，又用 `.click()` 制造了真实用户不会留下的焦点环。结果是假空、假红和假绿可以同时存在。
- **R3 · 用户可见字符串承担机器身份。** F-07 的 `[Routine]` 是同步标记；改文案可能破坏逻辑。需要把身份/元数据从标题里拆出来。
- **R4 · 路径/权限身份沿用旧假设。** F-08/F-09：0.4 允许同目录多 Workspace、放宽新文件权限，而本仓仍按路径取 Workspace、部分文件按默认权限落盘。当前 home 700 与默认 UI 遮蔽降低了触发概率，但边界没有显式化。
- **R5 · 上游新增的原生能力没有产品级取舍。** F-10 以及 0.4 的 `ui-code-viewer`、辅助模型区、账号问候、team 默认等，都是“上游加了，本仓的 UI 降噪/替换规则是否仍成立”的问题；不是某一行代码写错。

## 6. 治理候选（尚未选定修法）

### 6.1 先定边界，再修实现

最稳妥的顺序不是先补 10 个 BUG，而是先把下面四个产品/隐私边界定下来；它们决定后面大部分代码是否还需要改：

1. **`session-search-sqlite` 留还是关？** 如果主界面继续保持 Action Board 替换 WorkspaceBrowser，那么它当前没有 UI 消费者，继续 warmup 只是在为不可达功能建索引。候选：默认关闭并删掉升级 Note 里的“原生侧栏内容搜索”理由；或者反过来，重新暴露原生内容搜索入口并把它纳入本仓 UI 设计。二者只能选一个，不能继续“行 active、UI 不可达、理由写成有消费者”。
2. **`session-log-deepseek` 是官方 API 的必需通道，还是应排除/关闭？** 候选：保留但显式告知（例如在设置里恢复开关或提供 Cabinet 自己的说明）；或对 Cabinet 会话注册 exclusion，使其不随官方 API 请求上传；或默认关闭并让需要的人自行打开。这个决定影响隐私承诺，必须由用户拍板。
3. **共享辅助模型设置与 D1 的界面关系。** 候选：在 Cabinet 默认隐藏/降噪整个辅助模型区（因为标题已被固定，其他辅助消费者当前未挂载）；或保留共享默认但明确标注“会话标题已由 Cabinet 固定为主路由”，并只对确实可改的任务开放按任务设置。不要让用户改一个不会影响标题的“默认辅助模型”。
4. **0.4 原生 Workspace 新能力是否要采用？** 如果继续完全替换侧栏，就在升级检查里明确“0.4 Workspace 新 UI 不采用”，并把 `session-search` 的理由一并修正；如果要采用，需要重新设计它与 Action Board、D3 多文件夹写根边界的关系，不能只开一个入口。

### 6.2 系统性预防：升级时强制做“三张表”

建议把一次性研究变成每次 DSH 升级都要过的轻量对账，而不是继续加单点回归：

| 表 | 每个条目要回答什么 | 对应本轮发现 |
|---|---|---|
| **可见面表** | 本仓隐藏/覆盖了哪些原生行？用户实际看到的是替代 UI、无入口，还是注释说明？ | F-02、F-04、F-10 |
| **后台数据流表** | 哪些行仍然 active 但没有可见消费者？它读了什么、写了什么、缓存多大、是否含机密/思考内容、如何关闭？ | F-03、F-04 |
| **设置真相表** | 用户在 UI 里改的值，后端实际是否采用？有哪些任务级覆盖/红线覆盖？文案是否还成立？ | F-02、F-03 |

这张表不需要新重型框架；可以先作为升级 Note 的固定小节 + 一个只读核对脚本/清单。关键是让“active 但无消费者”“设置文案与实际取值不一致”在升级时就成为必须回答的问题，而不是等下一轮全界面审计才发现。

### 6.3 可观测面：从“等按钮出现”改成“等状态成立”

- 承诺待办等异步区增加明确加载态；空态只在读取成功后出现。这样既修用户观感，也让测试能区分“加载中”和“真的没有”。
- 斜杠菜单等检查补正向存在性断言（至少 1 项），不能只检查“没有坏项”。
- 对依赖焦点/真实输入的界面（菜单、快捷键、右栏切换），走查优先用真实输入事件；合成 `.click()` 至少要接受“不移动焦点”的差异，不能把焦点环当产品状态。
- 固定等待改为等待“数据已加载/菜单已出现”的事件或 DOM 状态；不要用更长的 sleep 掩盖假空。
- 把 URL 模式与 dirty 模式各跑至少两遍作为稳定性证据；单次红/绿都不应被当成结论。

### 6.4 底层硬化（在边界决定后）

- **Workspace 身份**：在 `cabinet.yaml` 或安装时固化 desk Workspace ID，Host 优先按 ID 解析，路径只作为回退；这样同目录多 Workspace、主目录被改走都不会悄悄串组。需要迁移已有清单，成本中等，但比继续信任 `create(path)` 更稳。
- **文件权限**：对 cabinet 私有文件统一显式 0600（或至少与 home 的 0700 策略一致），在 022/077 两种 umask 下验证；目录权限也统一。当前 home 700 是缓解，不是替代。
- **remote-host 与 `workspace/session-stop`**：如果本仓承诺远程/永久删除路径，再补动作可用性判断与释放监听；如果不在支持范围，应在升级检查里明确记为“不支持”，而不是默认它不会出现。
- **`progress-updates`/team 默认等新预设行为**：先确认本仓三档是否要继承，再把决定写进升级 Note；闭集雷达不应把“只审顶层行”误当成已审所有上游新能力。

### 6.5 候选路线对比

| 路线 | 优点 | 风险 | 适用判断 |
|---|---|---|---|
| A. 只修本轮具体表现（承诺加载态、设置文案、关搜索等） | 快；用户马上看到改善 | 不解决“下一次升级还会漏”的结构问题；可能修错边界 | 只适合作为紧急止血，不适合作为总方案 |
| B. 先做 6.1 的边界决策，再按决定改组合/UI | 直接消除 F-02/F-03/F-04/F-10 的根因；改动集中 | 需要用户对隐私/功能范围拍板；涉及配置与 UI 取舍 | 推荐作为主线 |
| C. 只加测试/门禁，不动组合 | 防回归；成本较低 | 会固化错误边界（例如继续为不可达 UI 建索引）；门禁本身也会 flaky | 不能单独用 |
| D. 全面恢复原生 Workspace/插件管理器/辅助模型 UI | 用户能用 0.4 新功能 | 与“安静桌面/三档隔离/替换侧栏”的现有产品方向冲突；会扩大界面面和维护面 | 只有用户明确要转向“原生能力优先”时才考虑 |
| E. 只做文档说明，不碰行为 | 零实现风险 | 用户仍会看到误导性设置/假空；隐私通道仍默认开启 | 只能作为过渡 |

**当前最稳妥的候选组合是 B + 6.2 + 6.3，并把 6.4 作为第二波硬化。** 也就是说：先由用户决定 `session-search` / `session-log` / 辅助模型 UI / 原生 Workspace 四个边界，再用“三张表”把决定变成可检查的升级契约，最后修加载态、正向断言和底层身份/权限。这样每一处修复都能回答“它属于哪个边界决策”，而不是继续沿 BUG 清单逐条救火。

## 7. 第二轮补证与信心判断

第一轮之后，针对“是否足以落地”的四个决策关键项继续做了补证。结论是：**首轮治理建议已有足够证据进入决策；底层硬化仍有明确边界，不能假装全部已验证。**

### 7.1 `session-log-deepseek`：通道与 wire 语义已证实

- 运行态：插件清单里 `session-log-deepseek` 为 `enabled: true`、`fiberPhase: active`；`ui-settings-session-log` 与 `session-log-download` 均 disabled。
- 配置：`Config.enabled` 默认 `true`（[src/index.ts](../../../../vendor/dsh/packages/session/session-log-deepseek/src/index.ts#L70)）。
- 上游单测：`deepseek.com` 及其子域请求会带 `dsh_session_log`，不符合条件的主机不带；`enabled: false` 时字段被省略（[upload.spec.ts](../../../../vendor/dsh/packages/session/session-log-deepseek/tests/upload.spec.ts#L84-L90)、[upload.spec.ts](../../../../vendor/dsh/packages/session/session-log-deepseek/tests/upload.spec.ts#L304-L317)）。
- 结论：这不是“只存在一个开关但不知道是否生效”的猜测；默认开启、官方主机带字段、关闭可停，三层都有证据。本轮没有发起真实官方请求，所以不声称观察到了外发；但对“是否应保留/排除/关闭”这个决策，证据已足够。

### 7.2 D1 与共享辅助模型：优先级已证实

- 上游 `auxiliaryModel.select()` 先取任务覆盖 `override.model`，只有值为 `auxiliary` 时才读取共享默认；`primary` 直接使用会话主路由（[vendor index.ts](../../../../vendor/dsh/packages/llm/auxiliary-model/src/index.ts#L224-L230)）。
- D1 把 `auxiliary-model-session-title` 设为 `primary`（[cabinet-core.patch.yml](../../../../packages/dsh-smart-assistant/patches/cabinet-core.patch.yml#L309-L311)），因此共享辅助模型选择器在当前配置下不会改变标题。
- 结论：后端优先级没有悬念；问题确定在“界面文案/可达性没有反映这个覆盖”，不是“D1 可能没生效”。首轮 F-02 可以放心进入 UI 真相修复。

### 7.3 `session-search-sqlite`：关闭实验通过，但结论有边界

- 消费者核对：客户端只有 WorkspaceBrowser 消费 `sessionSearch`，而它被本仓 Action Board 遮住；本仓 `session_recall` 仍走 `sessionQuery`；实验性 `tool-session-query` 源码也消费 `ctx.sessionSearch`，但本仓明确不挂载它，插件清单无 active 条目；`session-controller` 的搜索端点存在，但当前主界面没有 active UI 调用它。
- 关闭实验：用绝对路径的临时 overlay `- id: session-search-sqlite / disabled: true` 启动隔离 e2e 实例；preflight 绿，插件清单从 182/247 变为 181/247，确认 `session-search-sqlite` disabled；随后 `pnpm walk` URL 模式 0 failures，所有已检查页面（开屏、右栏、记忆、例行、幕僚、设置、专席）通过；服务日志没有相关错误。
- 边界：这证明“关闭后本仓已检查的主界面不回归”，不证明外部 API 客户端或未来新增功能不需要它；如果未来要重新暴露原生 Workspace 搜索，应重新评估并恢复。当前结论足以支持“默认关闭，除非重新引入真实消费者”。
- 附带工具观察：`--patch` 的相对路径按会话 cwd（本仓是 desk）解析，不是仓库根；相对路径会以 desk 下的路径报 ENOENT，应使用绝对路径。这是启动/运维体验问题，不是产品界面问题。

### 7.4 文件权限：默认 launcher 缓解，风险降为纵深防御

- `bootstrap.mjs` 与 `e2e-world.ts` 都以 `0o700` 创建 home（[bootstrap.mjs](../../../../packages/dsh-smart-assistant/bootstrap.mjs#L839)、[e2e-world.ts](../../../../tools/dev/e2e-world.ts#L149)）；隔离 home 实测为 700。
- 因而当前 cabinet 内的 644 文件位于不可被其他本机用户穿越的 home 下；默认 launcher 下不是已证实的外部泄露。仍然存在的是权限不一致（routines.json 600，多份 Markdown 644）与“复制/备份到宽松目录”时的风险。
- 结论：值得在第二波统一显式 0600，但它不是阻止首轮治理的 P0，也不应被写成“现在就能被别的用户读到”。

### 7.5 同目录多 Workspace：上游语义确认，默认 UI 不可达

- 上游指南明确写了“多个工作区的主目录可以相同”，且 `create(path)` 返回注册表顺序中第一个匹配项（[workspace-environment/guide.zh.md](../../../../vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.1/workspace-environment/guide.zh.md#L14)）。
- 本仓多处直接信任 `create(deskDir)` 的返回值（如 [seat-lifecycle.ts](../../../../packages/dsh-smart-assistant/src/host/seat-lifecycle.ts#L578)、[matter-coordinator.ts](../../../../packages/dsh-smart-assistant/src/host/matter-coordinator.ts#L405)）；升级 Note 只记了“主目录被改走”的分裂风险，没有记“另一个 Workspace 也指向 desk”的反向归并。
- 但本仓默认主界面没有 Workspace 编辑入口（被 Action Board 遮蔽），默认用户路径无法制造这个状态；只有 power-user overlay、原生 API 或其他客户端能触发。
- 结论：风险是真实的、但不是默认路径的当前故障；在未决定“是否暴露原生 Workspace 编辑”之前，先作为 latent risk 记录，不应把首轮治理拖进 Workspace ID 迁移。若决定采用原生 Workspace UI，必须先固化 Workspace ID。

### 7.6 仍未验证的项与最终信心

仍未在本环境验证的：已登录账号的 hero 问候、remote-host 交付物动作、运行中删除会话的 `session-stop` 释放、power-user overlay 下 team 默认/任务级模型覆盖、代码文件的新 `ui-code-viewer`、`progress-updates` 是否应被三档继承。这些不阻塞首轮的四个边界决策；但若治理范围扩到“远程主机/永久删除/账号态/插件管理器恢复”，必须先补对应场景，不能沿用本轮结论。

信心分级：

| 范围 | 信心 | 依据 |
|---|---|---|
| 四个边界决策（搜索/日志/辅助模型/原生 Workspace） | 高 | 运行态插件清单、上游指南/源码/单测、真实 UI 走查、关闭实验 |
| 首轮治理路线（先定边界，再做三张表，再修加载态/正向断言） | 高 | 首轮与第二轮证据一致；问题可归并为 R1–R5 |
| 文件权限与 Workspace 身份的底层硬化 | 中 | 代码/指南证明风险与默认缓解，但无默认 UI 运行态复现；适合作为第二波专项 |
| 远程主机、运行中删除、账号态问候、team 默认、progress-updates | 未验证 | 本环境未触发或无法触发；应显式延后并设触发条件 |

因此，回答“是否足够有信心落地”：**首轮治理建议足够进入“先做边界决策、再落地组合/设置/加载态修复”的阶段；底层身份、权限、远程主机与删除路径尚未足够，不应混进同一波直接改。** 剩余不确定性已经被定位到具体场景和触发条件，不需要继续无边界地泛挖；再往下应针对已选定的治理切片做专项验证。

## 8. 结论状态

- 研究问题已回答到“问题地图 + 根因候选 + 治理选项 + 第二轮信心判断”的程度；owner 已确认四条边界：默认 Cabinet 保持“安静、隐私优先、行动看板中心”，`session-search-sqlite`/`session-log-deepseek` 默认关闭，D1 保持 `primary` 并隐藏/标注共享辅助模型区，0.4 原生 Workspace 新 UI 默认不采用。
- 研究题已翻为 `已定性`；首轮落地由[审计卡](../../settled_issues/270101-dsh-040-surface-audit.md)承载，第二波（Workspace ID、文件权限、remote-host、运行中删除等）保留触发条件。
- 研究阶段没有改产品源码、没有提交、没有触碰 `vendor/dsh`、没有写 `runtime/harness-home`；所有 UI 操作都在 `runtime/e2e/` 隔离 home 或临时 run home 中完成。落地阶段的代码与证据另见 issue 卡。

### 本机证据（不入库）

```text
runtime/tmp/cdp/ux-walk/dsh040-baseline/report.json          # 第一次 URL walk：两步 CDP 超时
runtime/tmp/cdp/ux-walk/dsh040-rerun/report.json             # 第二次 URL walk：通过
runtime/tmp/cdp/ux-walk-dirty-out/run-OawpSS/report.json      # 第一次 dirty walk：restate button missing
runtime/tmp/cdp/ux-walk-dirty-out/run-CLRcxd/report.json      # 第二次 dirty walk：通过
runtime/tmp/cdp/ux-walk-dirty-out/run-OawpSS/04-panel-routines.png
runtime/tmp/cdp/ux-walk/dsh040-no-session-search/report.json # session-search 关闭实验：0 failures
runtime/tmp/cdp/audit/plugin-inventory-nosearch.json        # 关闭后 181/247 active
runtime/tmp/cdp/audit/manual/02-settings-models.png
runtime/tmp/cdp/audit/manual/04-cabinet-brain.png
runtime/tmp/cdp/audit/manual/02-right-open.png
runtime/tmp/cdp/audit/plugin-inventory.json
```
