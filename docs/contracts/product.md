# 产品契约与 Vendor Override 台账（V5）

## 一、产品初心（P0–P3 / V5 两层原生协同与多事项隔离）

面向企业管理者与独立高管的**桌面个人代理与隔离幕僚团**（运行在 DSH dedicated `assistant` custom profile 或任意 Web profile）：
- **P0 静默运行（零自找授权）**：安装、bootstrap、首次开档与运行态的插件自行操作一律先落在 DSH 不再询问的受管根内——会话 workspace（`header.cwd`）、cabinet 数据根（默认 `<dshHome>/cabinet/`，即 `<cabinetHome>/`）与工作台 `<deskDir>/`、显式配置的 `authorizedDirs`；方案要越出这些根就改设计（在目标 workspace 开会话、产物落 workspace/desk、走宿主门面或工具、事先在配置里声明根），不把「点允许」做成正常流程的一步。仅主人明确要求的根外操作、设计内安全审批（Lite-IFC 跨密级外发、Sentinel `external-approval`）与极端且无安全替代路径的一次性高风险操作可请求授权，且须有意、中文可懂、可审计；常规流程不得依赖例外。本条不放松沙箱（禁 `danger-full-access`、放宽 profile 或通用自动放行），安全侧边界见 [`security.md`](security.md)。
- **P1 清爽客厅前台 + 一事一独立事项（Layer 1）**：左栏经 `sidebar.workspaces`（`priority: -10` 极薄行动看板，按 DSH `100cqh` + `useSectionScroller` 契约吸顶并 100% 消费原生 `useSessions` / `useSessionStatus` / `useWorkspaces` / `uiWorkspace` / `ui-primitives`，卸载/HMR 自动回退原生 `WorkspaceBrowser`）顶置「私人主理人」永驻大锚点，下方提供「手头的事 / 分话题 / 幕僚角色」三个平级独立可折叠视角（状态持久化至本地存储，折叠后保留计数与紧急徽章，联合搜索自动展开并在清空恢复，悬停双向高亮；有效行支持原生 `application/x-dsh-session` 拖拽到右栏分栏对照；「手头的事」按 `等你拍板` → `办理中` → `已交卷` 组织，支持行内悬停快捷归档与 `已交卷` ≥2 件时一键并行 `全部归档` + 可撤销 Toast；「分话题」同步提供行内/顶栏/`Alt+Cmd+A` 归档与撤销，并在归档时经原生 `workspace/session-archived` 异步巩固非空白人类对话；底部顶层独立 `已归档 (N)` 保险箱统一按最新倒序收纳已归档事项与分话题，默认展示 20 条并可展开更早记录，折叠「手头的事」仍可直接搜索与一键恢复，轮转退场的席位旧章永不混入「分话题」；「幕僚角色」扁平两行展示并附门户化事项快捷跳转菜单，零副作用不懒建空会话；空白专席 Hero 与「我的幕僚」同步消费 `buildRoleEngagements`，存在活跃或已归档参与事项时诚实呈现并支持单行紧凑跳转与过程预览，零事项时保留原开场引导，且 `cabinet-general` 非派单专席不冒称主控/跨席派单），底部 `sidebar.footer.action` 承接「记忆 / 例行 / 幕僚」（幕僚工作室聚焦席位、工作台与审计），Brand 点击安全回主场并隐藏 `⊕ 新会话`；全会话顶部统一收敛为「对话 | 进展与成果」（全局退场 `TA 记得的` 副视图；1v1 专席会话顶栏挂「在办 N 件事 ▾」且「进展与成果」首行披露单席能力边界并汇总参与的活跃事项与跨会话过程预览；专席右栏「成果速览」与「进展与成果」统一按直产/核验、协作事项与可折叠「已归档事项成果」分层，阅读器区分起草者与复核者）；一次交办 ≥2 件无关事务或重事项时经 `cabinet_open_matter` 静默落卡（主场随口补充已有活跃事项时自动复用并转交更新；同一件事改口时经 `matterId` 续接原事项并随现行方案改名，拿不准时用原生 `ask_user_question` 问一次，对不上才新开，绝不重复立项）；AI 侧 `session_recall` 在保持原有污点隔离与外源包裹的前提下自动富化命中会话的事项/专席/分话题/交付物/归档语义（30 天内归档事项附 `matterId` 可自动续接，更早归档事项与分话题保持可读并提示从左栏一键恢复）；切入事项后主画布经 `data-dsha-surface="matter"` 呈暖纸活卷宗双境、顶栏原生增量挂 `← 私人主理人`、参与协作的幕僚徽章（宽屏最多 2 枚 + `+N`、窄屏折叠为 `N 席 ▾`）与 `✓ 办完归档`（联动原生归档），并在「进展与成果」列出参与协作的幕僚及 `右栏查看过程` / `1v1 对话` 入口；单点提醒降噪（左栏为唯一常驻总看板，主页顶栏仅在左栏折叠时补显待拍板胶囊，主场 `input.dock` 仅承接新文件、在途/中断派单与带 `[为什么][撤回]` 的记忆变更回执、冲突/能力进修轻确认，清退重复事项告警，无事 0px）；
- **P2 原生隔离子代理真并行 + 物理安全可控（Layer 2）**：专事内 `cabinet_ask` 经宿主 Lite-IFC 门控调用 DSH 原生 `ctx.subagents.startActivation({ provider: 'spawn', agentPreset, maxDepth: 1, delivery: 'caller' })` 派生隔离专席（跨事项同专席真并行零排队、同事项同专席经 `sendMessage` 续聊、左栏原生隐藏零杂乱、页头 `ui-subagent` 与协作徽章一键右栏分栏透视、归档自动联停）；右栏 `subagentchat` 始终携带真实 `mode: 'continuable'`，并由原生 `conversation.composer`（`priority: 5`，低于审批/提问优先级）为本包专席子代理呈现只读预览条与回专事 / 1v1 快捷入口，防止绕过主理人的幽灵续聊；角色↔事项关联以 `MatterRecord.specialistChildren` 为持久主索引、`activeDispatches` 为子代理运行态权威（`useSessionStatus` 仅做 OR 实时补强）；`我的幕僚` 继续保留按需懒启的 1v1 专席直连与配置/审计管理；三档物理裁剪继续拆散“私密数据 + 不可信外部输入 + 外发/Shell 执行”致命三要素；
- **P3 严肃交付与单点记忆归位**：`<deskDir>/inbox/` 新落入文档与 Routines 流程规则经 `conversation.input.dock` 与原生 `ctx.schedule` / `/routine` 统一承接（默认蓝图不预启用 `desk-inbox` 例行，新装默认交主理人分诊；若用户启用任意 `desk-inbox` 例行，收件箱按钮与回执 Toast 动态诚实显示目标席位）；算术与引用走断网 `cabinet_calc` + `verify_deliverable` 确定性核验：`figures`/`totals` 的 `script` 只接受**可求值算式**（`360+120+90`，宿主真实求值后与声明值比对）或**随包脚本文件名**（必须存在），散文与缺文件一律红；声明的数字还必须能出现在交付正文里。常规交付走原生 `present` / `ui-deliverables`，与标杆切换归位于「进展与成果」及右栏单槽 `SourceLinkedReader`（仅对宿主复算通过的记录展示绿色系统复算表，席位自写的 `verification.json` 一律显示「幕僚自报（未经系统复算）」与原文行号高亮）。**完成信号以交付物自述契约与原生 `ui-user-questions`（`ask_user_question` + `(推荐)` 自动预高亮芯片）为准**（未定稿交付显示「待你复核」；只有存在待决项或原生提问时才进左栏「等你拍板」，主页事项卡桥接原生 `userQuestions` 投影支持原地芯片快批，定稿才算已交卷）；左栏「记忆」是唯一日常记忆面板，采用双透镜「它记得的 | 学会的打法与资料」，显式披露 `USER.md`（`2,500` 字符）/ `shared/MEMORY.md`（`3,000` 字符）注入预算及仅主理人对话全量注入与外联席位知情边界，支持行内两步改/忘、外源冲突勾选确认与持久多步独立撤销，「后台整理记录与恢复」（DREAM 7 态、索引重建与回滚）及「原始文件（高级）」收纳于底部二级视图；对话内主理人配备 `revise_memory` 安全改忘工具，到期的承诺与逾期复审归位于「进展与成果」及「例行事务」。

## 二、已拍定核心结构（Q1–Q3）

1. **Q1 分发包与纯核分层**：对外唯一分发包 `packages/dsh-smart-assistant/`（`0.5.0`，适配 DSH `>=0.3.0-rc.4 <0.4.0-0`），纯核住其 `src/core/`（零 `@deepseek-ai/*` 依赖的目录接缝，宿主/客户端/测试只经 barrel 触达），由 `tsdown` 自闭打包进 `lib/`。
2. **Q2 规矩硬守、席位声明式可配可复制**：运行时代码只认三档能力模板（`cabinet-general` / `cabinet-external` / `cabinet-sealed`）与席位声明字段，零示范席位 ID 硬编码；默认 4 席高管编成仅作 `packs/executive-cabinet/` 首次幂等蓝图包（由 `.pack-lock.json` 防覆盖与防删席复生）。
3. **Q3 缺省有货、路径与内容全可调的干净工作台**：默认 `<cabinetHome>/`（`<dshHome>/cabinet/`）与 `<deskDir>/`（`<cabinetHome>/desk/`），首次幂等种出起步文件且永不覆盖用户修改；运行中可借宿主 `ctx.uiWorkspace.pickDirectory()` 更换工作台并复用 6 步轮转无损迁走日程。

## 三、Vendor Override 覆盖台账（由 Gate 8 机械校核）

[`packages/dsh-smart-assistant/patches/cabinet-core.patch.yml`](../../packages/dsh-smart-assistant/patches/cabinet-core.patch.yml) 与 [`packages/dsh-smart-assistant/patches/executive-shell.patch.yml`](../../packages/dsh-smart-assistant/patches/executive-shell.patch.yml) 中每一条裸 `- id:` 对 DSH `base`/`web-app` 的行覆盖均在此登记，升级 `vendor/dsh` 时逐条复核（层归属与 `power-user.overlay.yml` 影响面见自动生成的 [`docs/reference/customization-atlas.generated.md`](../reference/customization-atlas.generated.md)）：

| Vendor 行 ID | 覆盖动作 | 理由与退场条件 |
|---|---|---|
| `preset-standard` | `disabled: true` | 默认隐藏编程预设，避免桌面业务用户误选；开发者可由 profile patch 恢复 |
| `preset-ptc` | `disabled: true` | 同上（编程预设默认禁用） |
| `preset-minimal` | `disabled: true` | 同上（极简裸预设默认禁用） |
| `preset-cordis` | `disabled: true` | 同上（插件开发预设默认禁用） |
| `preset-chat` | `disabled: true` | DSH 0.3.0 web-app 新增的会话预设（自带 tool-web），默认隐藏；运行时非 cabinet 显式预设亦归类 ephemeral，绝不回退成 primary-topic |
| `session-query-sqlite` | `openAt: first-search` + `dshCachePath('cabinet', 'session-search.db')` | 翻开 base 出厂关闭的 FTS5 派生索引，供 `cabinet-general` 的受控 `session_recall` 使用 |
| `tool-skill` | `disabled: false` | 确保 headless/one-shot 组合同样发布 `<available_skills>` 目录 |
| `tool-fs` | `disabled: false` + `applyPatch: false` | 上移至全局平面（3 档预设去重，与内置编程预设局部覆盖零冲突），使只读席位能通过原生 `agent.ctx.tools.restrict()` 隐藏 `write`/`edit` 线缆 Schema 并自动支持 HMR 复原 |
| `agent-preset-registry` | `default: cabinet-general` | 设为本包默认档；用户 Settings 的 `selectedDefault` 仍具更高优先级 |
| `locale` | `preference: zh` | 面向中文管理者的默认界面语言；用户可在 Settings 自由切换 |
| `ui-chat` | `transcriptView: compact`、`performanceUsage: compact` | V5.5 对话流深度降噪（默认以简洁态突出结论、事项卡、交付卡与拍板芯片，工具调用折叠；保留底部简洁状态，用户仍可在设置里切回详细模式） |
| `ui-plugin-manager` | `disabled: true` | 面向高管桌面主视图隐藏左栏「插件」开发管理入口；命令行与 profile patch 仍可管理插件 |
| `entry-customization` | `disabled: true` | 隐藏左栏「更多」与右栏起始页「更多工具」插件定制菜单（同步消除其对 `pluginNavigation` 的依赖） |
| `ui-sidebar-terminal` | `disabled: true` | 隐藏右栏起始页「新建终端」开发者入口，聚焦右栏「成果速览」与交付溯源阅读器；需要时可由 profile patch 恢复 |
| `ui-trajectory` | `disabled: true` | 隐藏面向开发者的「轨迹」原始 JSON/step 调试 Tab，释放会话顶部 `conversation.view` 给面向普通用户的伴随工作面；开发者可由 profile patch 恢复 |
| `ui-brand-official` | `disabled: true` | 释放单槽 `sidebar.brand.mark` / `sidebar.brand.name`，由本包统一呈现中文产品品牌「私人幕僚台」，消除「DSH 本地构建」测试版观感 |
| `ui-open-in-app` | `disabled: true` | 隐藏对话顶栏右侧面向 IDE/目录的「在应用中打开」开发者按钮，把右上角留给专项状态与「✓ 办完归档」操作区 |
| `ui-permission` | `disabled: true` | 隐藏输入栏左下角「工作区内修改 / 自动审查 [EXP]」与设置权限行（幕僚台已由三档物理隔离与路径围栏兜底，避免弹窗恐吓与误设只读）；开发者可由 profile patch 恢复 |
| `permission` | `disabled: true` | 关闭 DSH 宿主 `permission-presets` 注册的 `/permission` 斜杠命令（避免非技术用户在 `/` 菜单误切只读或完全访问沙箱预设，BUG-447）；开发者可由 profile patch 恢复 |
| `ui-agent-preset` | `disabled: true` | 隐藏首页预设下拉、顶栏重复预设标签与设置「Agent 预设」Tab（防止主理人误切非主理人预设及文案与禁用预设矛盾）；开发者可由 profile patch 恢复 |
| `ui-plan` | `disabled: true` | 隐藏 `plan-mode` 相关输入区/右栏 UI（三档均已禁 `plan-mode`） |
| `ui-skill` | `disabled: true` | 隐藏 `/` 菜单中暴露 13 个英文技术 slug 的 `/skill` 补全与加载行（宿主 `tool-skill` 与 `<available_skills>` 仍自动向模型发布技能）；开发者可由 profile patch 恢复 |
| `ui-goal` | `disabled: true` | 隐藏独立 `GoalBar` 悬浮条，避免与「事项 / 规矩 / 承诺待办」产生第四套目标工作流困惑；开发者可由 profile patch 恢复 |
| `ui-settings-shell` | `disabled: true` | 隐藏内置插件页下的终端超时/输出设置（幕僚台默认禁 Shell）；开发者可由 profile patch 恢复 |
| `ui-settings-agent-loop` | `disabled: true` | 隐藏内置插件页下的 Agent 循环最大并行数设置；开发者可由 profile patch 恢复 |
| `ui-settings-subagent` | `disabled: true` | 隐藏内置插件页下的子智能体模型选择设置（席位模型由 `cabinet.yaml` 管理）；开发者可由 profile patch 恢复 |
| `ui-settings-web-search` | `disabled: true` | 隐藏内置插件页下的网页搜索提供方设置；开发者可由 profile patch 恢复 |
| `ui-shortcuts` | `disabled: true` | 隐藏通用设置「快捷键速查」弹窗（避免列出已被拦截的 `+ 新会话` / `分叉会话` 等快捷键误导用户；底层 `shortcuts` 分发服务保持启用） |
| `ui-settings-session-log` | `disabled: true` | 隐藏通用设置「上传 Session Log」工程开关；开发者可由 profile patch 恢复 |
| `session-log-download` | `disabled: true` | 移除 `/` 菜单中的 `/export` 下载原始会话日志 ZIP 工程命令；开发者可由 profile patch 恢复 |
| `command-feedback` | `disabled: true` | 移除 `/` 菜单中的 `/feedback` 命令；开发者可由 profile patch 恢复 |
| `message-feedback` | `disabled: true` | 关闭消息赞/踩反馈宿主端点，避免经 `session-telemetry-otel` 将机密/离线会话日志前缀上传至外部遥测收集器（BUG-459） |
| `ui-message-feedback` | `disabled: true` | 隐藏每条助手回复下方的原生赞/踩图标与外部日志反馈弹窗（离线机密席 `cabinet-sealed` 亦不再暴露，BUG-459） |
| `ui-agent-team` | `disabled: true` | 隐藏 DSH 输入栏 `TeamModeToggle` 开关，避免与幕僚台「事项 + 原生隔离专席子代理」心智冲突；开发者可由 profile patch 恢复 |
| `ui-session-panel` | `disabled: true` | DSH 0.3.0 新增的 Session 活动面板默认停靠在主聊天旁（`visibility.pinned` 默认 true），向非技术 principal 暴露开发者 chrome；按 calm cockpit 合同整行关闭（BUG-666）；开发者可由 profile patch 恢复 |
| `skill-office` | `disabled: true` | 关闭 DSH 全局办公脚本技能（避免向无 Shell 的幕僚档位注入依赖 Python/Shell 的办公脚本提示；宿主右栏 `office-kit` 文档预览继续启用） |
| `cua-runtime` | `disabled: true` | DSH 0.3.0 的 `dsh-web-app` 默认带入 Computer Use 运行时；按已否决路线「Computer Use 不是幕僚台能力」关闭整机桌面控制，不随升级放开 |
| `ui-cua` | `disabled: true` | 同上，隐藏 CUA 的 UI 入口（插件页本身已隐藏）；开发者不得在 overlay 恢复 |
| `action-cards` | `disabled: true` | DSH 0.3.0 默认启用的推荐引擎（`enabled` 默认 true）：驱动回答下方推荐卡片，并向 `ctx.skills.registerProvider` 供应 bundled 技能；桌面顾问不向 principal 推销「在本应用里造页/造工具」（BUG-667） |
| `client-ui-action-cards` | `disabled: true` | 同上（回答下方卡片挂载与设置开关的浏览器半区，BUG-667） |
| `creation-recommendations` | `disabled: true` | 同上：其 bundled 技能 `personalized-pages` 以 `modelInvocable: true` 绕过席位技能围栏进入模型目录（BUG-667） |
| `client-ui-creation-recommendations` | `disabled: true` | 同上（浏览器半区，BUG-667） |
| `plugin-recommendations` | `disabled: true` | 同上：bundled 技能 `official-plugins` 向席位推销官方插件（BUG-667） |
| `client-ui-plugin-recommendations` | `disabled: true` | 同上（浏览器半区，BUG-667） |

> **覆盖语义（2026-12-12 实测，0.3.0 沿用同一 patch 语义）**：DSH 的裸 `- id:` 对 `config` 是**整块替换**，不是深合并——只写一个键会把上游同名行的其余键一起抹掉（用临时 profile 写 `- id: webserver` + 单键，`--dump-config` 后原 `host`/`port`/`tls`/`compression` 全消失）。因此本表每一条**带 `config` 的覆盖必须自带上游同名行的全部键**（当前 `session-query-sqlite` 即 path+openAt 同覆盖）；升级 `vendor/dsh` 时若上游给这些行加了键，必须同步补进来，否则会静默丢失。

> **红线**：`ui-sidebar` **永不**加入覆盖禁用列表（由 Gate 3 硬守）。

## 四、关键决策与已否决路线（唯一正本在 `notes/`）

- **产品与 UX 决策正本**：[V2 可配桌面幕僚团切代](../../notes/implemented/architecture/2026-11-28-v2-cabinet-epoch-cutover.md) · [幕僚显性蓝图包、DSH 原生能力裁剪与一等知识库架构](../../notes/implemented/architecture/2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md) · [升级 DSH 0.2.2 架构边界与分发版本 0.3.0](../../notes/implemented/architecture/2026-12-06-dsh-022-migration-and-boundaries.md) · [升级 DSH 0.3.0 架构边界、测试基线与分发版本 0.4.0](../../notes/implemented/architecture/2026-12-15-dsh-030-migration-and-boundaries.md) · [Fresh Coding Agent 显性单源图谱与壳核拆层](../../notes/implemented/architecture/2026-12-13-customization-legibility-and-shell-split.md) · [桌面记忆体验重构与 DREAM 可恢复跨会话整理](../../notes/implemented/feature/2026-12-15-memory-experience-and-dream-consolidation.md) · [幕僚能力增长与「对话即养成」（A+ 极薄双轨 · DSH-Native）](../../notes/implemented/feature/2026-12-06-conversational-capability-growth.md) · [前台唯一私人主理人与非阻塞回流](../../notes/implemented/feature/2026-11-28-personal-agent-progressive-cabinet.md) · [面向普通用户的桌面 UX 与薄壳行动看板](../../notes/implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md) · [明/暗双态主题与原生 Routines / Goal](../../notes/implemented/feature/2026-11-29-grokbot-ux-and-native-routines.md) · [多事项隔离专事与原生子代理](../../notes/implemented/feature/2026-11-29-matter-threads-and-native-subagents.md) · [静默运行铁律：不把自找的授权弹窗丢给用户](../../notes/implemented/feature/2026-12-17-quiet-runtime-no-self-inflicted-approval.md)
- **已否决禁区（重提前先读重启条件）**：[V1 外置服务 / 工单派活 / 自绘外壳](../../notes/rejected/architecture/2026-11-27-v1-pivot.md) · [同屏双聊天框右抽屉与脱离 DSH 原生的自造 UI 壳](../../notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md) · [Computer Use 不是幕僚台能力](../../notes/rejected/feature/2026-12-11-computer-use-not-a-cabinet-capability.md)
