# 产品契约与 Vendor Override 台账（V5）

## 一、产品初心（P0–P3 / V5 两层原生协同与多事项隔离）

面向企业管理者与独立高管的**桌面个人代理与隔离幕僚团**（运行在 DSH `assistant` custom profile 或任意 Web profile）：

### P0 静默运行（零自找授权）
- 安装、bootstrap、首次开档与运行态插件自发操作一律落在受管根内：会话 workspace（`header.cwd`）、`<cabinetHome>/`（默认 `<dshHome>/cabinet/`）、`<deskDir>/`、显式 `authorizedDirs`。
- 方案越出受管根时必须改设计（换 workspace、落产物进 workspace/desk、走宿主门面或配置声明根），不得把「点允许」作为常规步骤。
- 仅主人明确要求的根外操作、设计内安全审批（Lite-IFC 跨密级外发、Sentinel `external-approval`）与无安全替代的高风险一次性操作可请求授权，须中文可懂且可审计；不放松沙箱。安全侧见 [`security.md`](security.md)。

### P1 清爽客厅前台 + 一事一独立事项（Layer 1）
- **左栏行动看板**：消费原生会话/状态/工作区投影（卸载或 HMR 自动回退原生浏览）；顶置「私人主理人」锚点，下方为「手头的事 / 分话题 / 幕僚角色」三个独立可折叠视角（状态持久化，折叠保留计数与徽章，搜索自动展开并清空恢复，悬停双向高亮，有效行可拖拽到右栏分栏对照）。
  - 「手头的事」按 `等你拍板` → `办理中` → `已交卷` 分组，支持悬停快捷归档；`已交卷 ≥ 2` 件时提供一键并行「全部归档」+ 可撤销 Toast。
  - 「分话题」支持行内/顶栏/`Alt+Cmd+A` 归档与撤销，归档时异步巩固非空白人类对话；轮转退场旧章永不混入「分话题」。
  - 底部独立「已归档 (N)」保险箱按最新倒序收纳已归档事项与分话题（默认展示 `20` 条可展开更早），折叠「手头的事」仍可搜索与恢复。
  - 「幕僚角色」扁平两行展示并附事项快捷跳转菜单（不懒建空会话）；空白专席与「我的幕僚」诚实呈现参与事项，零事项保留原引导，非派单 `cabinet-general` 专席不冒称主控。
- **底部与顶栏**：底栏承接「记忆 / 例行 / 幕僚」，点击品牌安全回主场并隐藏 `⊕ 新会话`；全会话顶部收敛为「对话 | 进展与成果」（退场 `TA 记得的` 副视图）。1v1 专席顶栏挂「在办 N 件事 ▾」，「进展与成果」首行披露单席能力边界并按直产/核验、协作事项与可折叠「已归档事项成果」分层，阅读器区分起草者与复核者。
- **事项立卡与续接**：一次交办 `≥ 2` 件无关事务或重事项时经 `cabinet_open_matter` 静默立卡；随口补充已有活跃事项自动复用转交；同一件事改口经 `matterId` 续接并改名，拿不准用原生提问确认一次，避免重复立项。
- **跨会话召回**：`session_recall` 在保持污点隔离与外源包裹下自动富化命中会话的事项/专席/分话题/交付物/归档语义（`30 天` 内归档事项附 `matterId` 可自动续接，更早条目保持可读并提示从左栏恢复）。
- **事项画布与单点降噪**：切入事项呈暖纸卷宗双境，顶栏增量挂 `← 私人主理人`、协作幕僚徽章（宽屏最多 `2` 枚 + `+N`，窄屏折叠 `N 席 ▾`）与 `✓ 办完归档`（联动原生归档）。左栏为唯一常驻总看板，主页顶栏仅在左栏折叠时补待拍板胶囊，输入坞仅承接新文件、在途/中断派单与带 `[为什么][撤回]` 的记忆回执/轻确认（无事 `0px`）。

### P2 原生隔离子代理真并行 + 物理安全可控（Layer 2）
- 专事内 `cabinet_ask` 经 Lite-IFC 门控调用原生 `spawn` 子代理（`maxDepth: 1`、`delivery: 'caller'`）：跨事项同专席真并行、同事项同专席续聊、左栏隐藏零杂乱、一键右栏分栏透视、归档自动联停。
- 右栏子代理视图始终以只读预览条提示真实模式并提供回专事 / 1v1 快捷入口，防止绕过主理人的幽灵续聊。
- 角色↔事项关联以持久 `specialistChildren` 为主索引、`activeDispatches` 为运行态权威（实时状态仅做 OR 补强）；「我的幕僚」保留懒启 1v1 直连与配置/审计管理。

### P3 严肃交付与单点记忆归位
- **收件箱与例程**：`<deskDir>/inbox/` 新文档与例程统一承接；默认蓝图不预启用 `desk-inbox` 例行（默认交主理人分诊）；用户启用任意 `desk-inbox` 例行后，按钮与 Toast 动态显示真实目标席位。
  例行执行记录写入各席独立的「例行」会话（`<cabinetHome>/shared/routine-sessions.json` 记 seatId → sessionId），不占该席 1v1 根会话（`seat.currentSessionId`）；点左栏「幕僚角色」进入的 1v1 空白态只由用户与该席的真实对话决定。
- **核验与完成信号**：算术与引用走断网 `cabinet_calc` + `verify_deliverable`（`script` 仅限可求值算式或存在的随包脚本文件名，声明数字须现身正文）；常规交付走原生呈现与右栏单槽阅读器（仅宿主复算通过展示绿色复算表，自写 `verification.json` 标注「幕僚自报（未经系统复算）」）。完成信号以交付物自述契约与原生提问（`(推荐)` 预高亮芯片）为准：未定稿显示「待你复核」，仅存在待决项或原生提问才进「等你拍板」（主页事项卡支持原地芯片快批），定稿才算已交卷。
- **单点记忆面板**：左栏「记忆」为唯一日常入口，双透镜「它记得的 | 学会的打法与资料」；显式披露 `USER.md`（`2,500` 字符）/ `shared/MEMORY.md`（`3,000` 字符）注入预算及仅主理人对话全量注入与外联边界；支持行内两步改/忘、外源冲突勾选确认与多步独立撤销；「后台整理记录与恢复」（DREAM 7 态、索引重建与回滚）及「原始文件（高级）」收于底部二级视图；主理人配备 `revise_memory`，承诺与逾期复审归于「进展与成果」及「例行事务」。

## 二、已拍定核心结构（Q1–Q3）

1. **分发包与纯核分层**：对外唯一分发包 `packages/dsh-smart-assistant/`（`0.6.0`，适配 DSH `>=0.4.0-rc.2 <0.5.0-0`），纯核住 `src/core/`（零 `@deepseek-ai/*` 依赖，只经 barrel 触达），由 `tsdown` 自闭打包进 `lib/`。
2. **声明式席位**：运行时只认三档模板（`cabinet-general` / `cabinet-external` / `cabinet-sealed`）与席位声明字段，零示范席位 ID 硬编码；默认 4 席仅作 `packs/executive-cabinet/` 首次幂等蓝图包（由 `.pack-lock.json` 防覆盖与防复生）。
3. **干净工作台**：默认 `<cabinetHome>/`（`<dshHome>/cabinet/`）与 `<deskDir>/`（`<cabinetHome>/desk/`），首次幂等播种且永不覆盖用户修改，运行中支持更换工作台并经 6 步轮转无损迁移日程。

## 三、Vendor Override 覆盖台账（由 Gate 8 机械校核）

[`packages/dsh-smart-assistant/patches/cabinet-core.patch.yml`](../../packages/dsh-smart-assistant/patches/cabinet-core.patch.yml) 与 [`packages/dsh-smart-assistant/patches/executive-shell.patch.yml`](../../packages/dsh-smart-assistant/patches/executive-shell.patch.yml) 中每一条裸 `- id:` 覆盖均在此登记，升级 `vendor/dsh` 时逐条复核（层归属与 `power-user.overlay.yml` 影响面见 [`docs/reference/customization-atlas.generated.md`](../reference/customization-atlas.generated.md)）：

| Vendor 行 ID | 覆盖动作 | 理由与退场条件 |
|---|---|---|
| `preset-standard` | `disabled: true` | 默认隐藏编程预设，避免桌面业务用户误选；开发者可由 profile patch 恢复 |
| `preset-ptc` | `disabled: true` | 同上（编程预设默认禁用） |
| `preset-minimal` | `disabled: true` | 同上（极简裸预设默认禁用） |
| `preset-cordis` | `disabled: true` | 同上（插件开发预设默认禁用） |
| `preset-chat` | `disabled: true` | 默认隐藏会话预设（自带外网工具）；运行时非 cabinet 显式预设归类 `ephemeral`，不回退成主理人分话题 |
| `session-query-sqlite` | `openAt: first-search` + `dshCachePath('cabinet', 'session-search.db')` | 翻开 FTS5 派生索引，供 `cabinet-general` 受控 `session_recall` 使用 |
| `session-search-sqlite` | `disabled: true` | 默认关闭 0.4 的新会话全文索引；原生 WorkspaceBrowser 内容搜索入口被 Action Board 替换，当前 active 组合没有实际 UI 消费者；重新采用原生 Workspace 搜索时再恢复 |
| `auxiliary-model-session-title` | `config.model: primary` | 保持 0.3 自动标题跟随会话主请求路由；避免 0.4 默认把标题内容交给 DeepSeek Flash 辅助模型，改变提供方/计费。用户可在 profile patch 恢复 `auxiliary`/固定模型 |
| `tool-skill` | `disabled: false` | 确保 headless/one-shot 组合同样发布 `<available_skills>` 目录 |
| `tool-fs` | `disabled: false` + `applyPatch: false` | 上移至全局平面（3 档预设去重），使只读席位能通过原生 `tools.restrict()` 隐藏 `write`/`edit` 线缆 Schema 并支持 HMR 复原 |
| `agent-preset-registry` | `default: cabinet-general` | 设为本包默认档；用户 Settings 的 `selectedDefault` 仍具更高优先级 |
| `locale` | `preference: zh` | 面向中文管理者的默认界面语言；用户可在 Settings 自由切换 |
| `ui-chat` | `transcriptView: compact`、`performanceUsage: compact` | 对话流默认简洁态，突出结论、事项卡、交付卡与拍板芯片，工具调用折叠；用户可切回详细模式 |
| `ui-plugin-manager` | `disabled: true` | 隐藏左栏「插件」开发管理入口；命令行与 profile patch 仍可管理插件 |
| `entry-customization` | `disabled: true` | 隐藏左栏「更多」与右栏「更多工具」插件定制菜单 |
| `ui-sidebar-terminal` | `disabled: true` | 隐藏右栏「新建终端」开发者入口，聚焦成果速览与阅读器；可由 profile patch 恢复 |
| `ui-trajectory` | `disabled: true` | 隐藏「轨迹」原始 JSON/step 调试 Tab，释放会话顶栏；可由 profile patch 恢复 |
| `ui-brand-official` | `disabled: true` | 释放品牌槽位，呈现中文产品品牌「私人幕僚台」 |
| `ui-open-in-app` | `disabled: true` | 隐藏顶栏「在应用中打开」开发者按钮，留位给状态与归档操作 |
| `ui-permission` | `disabled: true` | 隐藏输入栏左下角沙箱预设切换与设置权限行（已由三档物理隔离与路径围栏兜底）；可由 profile patch 恢复 |
| `permission` | `disabled: true` | 关闭 `/permission` 斜杠命令，避免非技术用户误切沙箱预设；可由 profile patch 恢复 |
| `ui-agent-preset` | `disabled: true` | 隐藏预设下拉、顶栏重复预设标签与设置 Tab，防止误切非主理人预设；可由 profile patch 恢复 |
| `ui-plan` | `disabled: true` | 隐藏 `plan-mode` 相关 UI（三档均已禁 `plan-mode`） |
| `ui-skill` | `disabled: true` | 隐藏 `/` 菜单中暴露英文技术 slug 的 `/skill` 命令（宿主仍自动发布技能给模型）；可由 profile patch 恢复 |
| `ui-goal` | `disabled: true` | 隐藏独立 `GoalBar` 悬浮条，避免与事项/规矩/承诺产生多套目标混淆；可由 profile patch 恢复 |
| `ui-settings-shell` | `disabled: true` | 隐藏终端超时/输出设置（幕僚台默认禁 Shell）；可由 profile patch 恢复 |
| `ui-settings-agent-loop` | `disabled: true` | 隐藏 Agent 循环最大并行数设置；可由 profile patch 恢复 |
| `ui-settings-subagent` | `disabled: true` | 隐藏子智能体模型选择设置（席位模型由 `cabinet.yaml` 管理）；可由 profile patch 恢复 |
| `ui-settings-web-search` | `disabled: true` | 隐藏网页搜索提供方设置；可由 profile patch 恢复 |
| `ui-shortcuts` | `disabled: true` | 隐藏通用设置「快捷键速查」弹窗（避免列出已被拦截的快捷键）；底层分发服务保持启用 |
| `ui-settings-session-log` | `disabled: true` | 隐藏「上传 Session Log」工程开关；底层 `session-log-deepseek` 已默认关闭，恢复上传需显式 profile patch 并承担隐私边界 |
| `session-log-download` | `disabled: true` | 移除 `/export` 下载原始会话日志 ZIP 命令；上传关闭后该命令不再由 power-user overlay 恢复 |
| `command-feedback` | `disabled: true` | 移除 `/feedback` 命令；可由 profile patch 恢复 |
| `message-feedback` | `disabled: true` | 关闭消息赞/踩反馈端点，防止机密/离线会话日志前缀上传外部遥测收集器 |
| `ui-message-feedback` | `disabled: true` | 隐藏助手回复下方赞/踩图标与外部日志反馈弹窗 |
| `desktop-product-telemetry` | `disabled: true` | 关闭 0.4 在普通 Web 默认挂载的产品遥测导出；保持 0.3 Web 不自动外发，用户另用 DSH 启动策略选择 |
| `product-analytics` | `disabled: true` | 关闭 Web 产品分析采集；不读取账号/环境元数据，也不产生新的 Host→分析端点数据流 |
| `session-log-deepseek` | `disabled: true` | 关闭 0.4 官方 API 请求附带的 `dsh_session_log` 会话日志后缀；这是独立于产品遥测的外发通道，隐私红线，power-user overlay 不恢复；显式 profile patch 才是 opt-in |
| `ui-agent-team` | `disabled: true` | 隐藏输入栏 `TeamModeToggle`，避免与「事项 + 隔离子代理」心智冲突；可由 profile patch 恢复 |
| `ui-session-panel` | `disabled: true` | 关闭默认停靠的开发者 Session 活动面板，保持桌面主视图清爽；可由 profile patch 恢复 |
| `session-environment` | `disabled: true` | 关闭 0.4 把 Workspace 附加文件夹自动注册为全席位可写根的能力；等逐席 `authorizedDirs` 与 external 读写策略设计后再开 |
| `skill-office` | `disabled: true` | 关闭依赖 Python/Shell 的全局办公脚本技能（右栏文档预览继续启用） |
| `cua-runtime` | `disabled: true` | 按已否决路线关闭 Computer Use 运行时，严禁整机桌面控制 |
| `ui-cua` | `disabled: true` | 隐藏 CUA 的 UI 入口；开发者不得在 overlay 恢复 |
| `action-cards` | `disabled: true` | 关闭回答下方推荐引擎，避免向桌面顾问用户推销「造页/造工具」并绕过席位技能围栏 |
| `client-ui-action-cards` | `disabled: true` | 同上（浏览器半区） |
| `creation-recommendations` | `disabled: true` | 同上：避免其 bundled 技能以默认可调用绕过席位技能围栏 |
| `client-ui-creation-recommendations` | `disabled: true` | 同上（浏览器半区） |
| `plugin-recommendations` | `disabled: true` | 同上：避免向席位推销官方插件 |
| `client-ui-plugin-recommendations` | `disabled: true` | 同上（浏览器半区） |

> **覆盖语义**：DSH 的裸 `- id:` 对 `config` 是**整块替换**而非深合并；每条带 `config` 的覆盖必须自带上游同名行的全部键，升级 `vendor/dsh` 时同步补齐新增键。

### 默认 Cabinet 与高级模式边界（0.4 后）

- 默认 Cabinet 不采用 0.4 原生 Workspace 的编辑工作区/添加文件夹/会话内容搜索；Action Board 是默认侧栏，`session-environment` 保持关闭。power-user 模式若暴露原生 Workspace 编辑，必须先固化 Workspace ID。
- 默认 Cabinet 关闭 `session-search-sqlite`；`session_recall` 仍走 `sessionQuery`。只有重新引入真实消费者时才恢复该索引。
- 默认 Cabinet 关闭 `session-log-deepseek`；`ui-settings-session-log` 与 `session-log-download` 不提供恢复。显式 profile patch 是唯一 opt-in 路径，power-user overlay 不静默恢复。
- 默认 Cabinet 的 `auxiliary-model-session-title` 固定 `primary`；共享辅助模型区默认隐藏。任务级辅助模型设置只在 power-user/高级配置中开放。

> **红线**：`ui-sidebar` **永不**加入覆盖禁用列表（由 Gate 3 硬守）。

## 四、关键决策与已否决路线（唯一正本在 `notes/`）

- **产品与 UX 决策正本**：[V2 可配桌面幕僚团切代](../../notes/implemented/architecture/2026-11-28-v2-cabinet-epoch-cutover.md) · [幕僚显性蓝图包、DSH 原生能力裁剪与一等知识库架构](../../notes/implemented/architecture/2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md) · [升级 DSH 0.2.2 架构边界与分发版本 0.3.0](../../notes/implemented/architecture/2026-12-06-dsh-022-migration-and-boundaries.md) · [升级 DSH 0.3.0 架构边界、测试基线与分发版本 0.4.0](../../notes/implemented/architecture/2026-12-15-dsh-030-migration-and-boundaries.md) · [升级 DSH 0.4.0-rc.2 架构边界、测试基线与分发版本 0.6.0](../../notes/implemented/architecture/2027-01-01-dsh-040-migration-and-boundaries.md) · [默认 Cabinet 与 power-user 的 0.4 边界](../../notes/implemented/architecture/2027-01-01-cabinet-040-default-boundaries.md) · [Fresh Coding Agent 显性单源图谱与壳核拆层](../../notes/implemented/architecture/2026-12-13-customization-legibility-and-shell-split.md) · [桌面记忆体验重构与 DREAM 可恢复跨会话整理](../../notes/implemented/feature/2026-12-15-memory-experience-and-dream-consolidation.md) · [幕僚能力增长与「对话即养成」（A+ 极薄双轨 · DSH-Native）](../../notes/implemented/feature/2026-12-06-conversational-capability-growth.md) · [前台唯一私人主理人与非阻塞回流](../../notes/implemented/feature/2026-11-28-personal-agent-progressive-cabinet.md) · [面向普通用户的桌面 UX 与薄壳行动看板](../../notes/implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md) · [明/暗双态主题与原生 Routines / Goal](../../notes/implemented/feature/2026-11-29-grokbot-ux-and-native-routines.md) · [多事项隔离专事与原生子代理](../../notes/implemented/feature/2026-11-29-matter-threads-and-native-subagents.md) · [静默运行铁律：不把自找的授权弹窗丢给用户](../../notes/implemented/feature/2026-12-17-quiet-runtime-no-self-inflicted-approval.md)
- **已否决禁区（重提前先读重启条件）**：[V1 外置服务 / 工单派活 / 自绘外壳](../../notes/rejected/architecture/2026-11-27-v1-pivot.md) · [同屏双聊天框右抽屉与脱离 DSH 原生的自造 UI 壳](../../notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md) · [Computer Use 不是幕僚台能力](../../notes/rejected/feature/2026-12-11-computer-use-not-a-cabinet-capability.md)
