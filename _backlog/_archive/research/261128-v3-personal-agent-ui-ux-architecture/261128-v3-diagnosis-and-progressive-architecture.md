---
topic: V3 企业级 Personal Agent 体感落差诊断与「前台单主理人 + 后台幕僚室」渐进显露 UX/UI 架构
intent: 承接 V2 实机 UI/UX 评审，以实测痕迹、外部标杆与本仓源码为锚点，推敲 V3 产品交互模型、原生槽位蓝图与工程技术卡点
---

# V3 Personal Agent UX/UI 与渐进显露架构深度研究

> **承接关系**：[V2 UI/UX 实机对照评审](../../_archive/research/261128-v2-cabinet-ui-ux-evaluation/261128-v2-ui-ux-e2e-audit.md) 证明了 V2（`0.2.0`）的工程底座与 `<1,000` 行极薄原生客户端完全成立，但 2026-11-28 19:21–19:33 的真实手工试用暴露了一个更高层的问题：**「东西能跑，但不像 personal agent（OpenAI Dots / Meta Muse / Grok Bot）」**。
>
> **V3 的核心定位判断**：本仓是一个**企业级 Personal Agent 示范架构**。日常 90% 的交互必须是**低摩擦、懂你、能自己把事办完的唯一私人代理**；而 V2 引以为傲的**多席物理隔离幕僚团、Lite-IFC 审批审计与离线确定性核验**，应下沉为**「专业用户按需掀开引擎盖审视、直连与定制」的高级示范层（Progressive Disclosure）**，而不是 Day-0 挡在用户面前的四个部门窗口。
>
> **演进方式**：产品心智与 UX/UI 迈入 **V3**，工程底座则**完全复用 V2**（`cabinet-core`、三档物理隔离、原生 `ui-sidebar` 与 16 条精兵门禁），绝不重走 V1→V2 推倒重来。

---

## 一、实机取证：为什么 V2 跑起来不像 Personal Agent

对 2026-11-28 19:21–19:33 隔离 dev 实例（`runtime/harness-home/` 与 6 个变动会话 `session.v4.jsonl.zstd`、`cabinet/`、`storages/workspace.json`）的逐条取证，把「不像 personal agent」清晰拆成两层原因。

### A. 4 项当下就能精确归因的运行态与工程硬伤（H1–H4）

| 编号 | 19:21–19:33 现场实证 | 精确源码 / 配置根因 |
|---|---|---|
| **H1 · 仓库上下文泄漏进幕僚脑子** | 首席（`session-03aba7ce`）、财务（`session-790e5dc1`）、调研（`session-52e211c2`）的每次请求，都被注入了 5,578 字符的本仓库 [`AGENTS.md`](../../../AGENTS.md)（写着 *「你是本仓库的维护工程师，不是运行态幕僚角色」*），且 18 个 `<available_skills>` 混入了 **6 个仓库开发技能**（`client-ui-contribution`、`dev-startup`、`note-archive-judgment`、`pre-push-evidence`、`repo-live-probe`、`semantic-drift-audit`） | Dev 工作台 `runtime/harness-home/cabinet/desk` 物理位于本 git 仓库目录树内，[`cordis.patch.yml`](../../../packages/dsh-smart-assistant/cordis.patch.yml) 三档预设均启用 `dsh-agent-instructions` 与 `dsh-skill-filesystem`，二者向上爬目录穿透到了仓库根 |
| **H2 · 侧栏僵尸残骸导致用户反复点错** | `storages/workspace.json` 挂着 **5 个工作区**（含 171 条 `ai_dsh_assitant` 历史会话、2 个同名「高管幕僚台」）与 **18 条置顶会话**；用户在 19:25–19:27 连续点错进入 3 个 e2e 测试僵尸会话（`session-0198ce0f` / `session-f3543a91` / `session-cdb25627`） | Dev home 复用历次 e2e 测试状态；[`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L179-L200) 的 `pruneStaleCabinetWorkspaces` 仅在旧工作区所有会话均已归档时才删除，且 `reconcileSeats` 每次全量 `pinSession` 未回收旧 pin |
| **H3 · 强行交空白作业 + 后台记忆把吐槽记反** | 用户在财务席（`session-790e5dc1`）随口聊 *「我想买一家公司，脑子有点热，是个 AI 公司，我这公司得转型」*，模型连载 6 个技能，未多问一句就在 `deliverables/2026-11-28-ai-acquisition-gate/` 硬写 3 份空白表单文件、跑出空转 `verify_deliverable (figures=0, citations=0)`，聊天框甩出 2,500 字麦肯锡尽调作业；用户回 *「我也不怎么弄来弄去，没感觉到你想 muse grok-bot 那种啊...」*，模型思维链误判为语音糊字，45 秒后后台巩固器（[`brain-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts#L126-L228)）反把对产品的吐槽永久写入 `advisors/finance/MEMORY.md`（记成「主人排斥亲自操盘的并购整合」） | 席位 `SOUL.md` 与 [`work-delivery/SKILL.md`](../../../packages/dsh-smart-assistant/presets/assistant/skills/work-delivery/SKILL.md) 缺乏对话轻重分级硬守卫；后台静默巩固没有任何用户可见回执或一键撤回出口 |
| **H4 · 工具能力幻觉 + 上网后连主人原话都被隔离** | 19:31 用户切到调研席（`session-52e211c2`）问怎么像 personal agent，调研席在 19:32 教用户 *「说每周一给我一页纸 → 我建日程，到点自己送」*，但 `cabinet-external` 物理上既无 `schedule_create` 也无 `cabinet_ask`；19:33 巩固时因本轮调用过 `web_search`，[`consolidate.ts`](../../../packages/cabinet-core/src/brain/consolidate.ts#L59-L97) 见会话级 `untrustedInput === true`，把用户自己陈述的 personal agent 诉求整条流放进不可见的 `advisors/research/pending-drafts.md`，主记忆与 `USER.md` 依然全空 | 技能与提示词未与当前席位实际工具面强绑定；`untrustedInput` 是整会话粗粒度布尔值，未区分「用户亲口陈述」与「外部网页正文」 |

### B. 比硬伤更深层的 5 个产品与架构错位

哪怕把 H1–H4 全部修净，现行 V2 的设计心智仍会在 5 个地方天然不像 personal agent：

1. **把底层安全拓扑直接暴露为 Day-0 主界面**：物理三档隔离是极其正确的工程设计，但把 4 个席位平铺在左栏、且 Day-0 启动由 [`maybeOpenCabinetOnDay0`](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts#L238-L241) 自动弹到「幕僚与档案」管理后台，等于逼用户在说第一句话前先理解组织架构并自己当路由器。
2. **「空文件夹孤岛」 vs. 「活在你的工作流里」**：三档目前均无 Shell、无浏览器、无邮件/日历/IM/外部数据源，默认工作台是一个空目录 `cabinet/desk/`，唯一外显的「干活」动作就是往空目录写 Markdown。
3. **「高防御审计顾问」 vs. 「低摩擦贴身搭档」**：系统默认神经反射是先立免责边界、列 H1–H5 假设、给用户派 12 项填表作业，把本来想省事的用户逼成填表员。
4. **「四重锁死的冷记忆」 vs. 「越聊越懂你的活上下文」**：① `USER.md` 规则只读，幕僚无法顺手更新；② 热记忆头在每根会话首轮冻结（[`presets.md`](../../../docs/contracts/presets.md#L28) B8），本会话新记内容后续轮次不生效；③ 45 秒空闲巩固只写单席私有 `MEMORY.md`，换个窗口就失忆；④ 一旦接触公网则全会话污点，用户原话也进隔离草稿箱。
5. **「被动定时闹钟 + 开发者会话树」 vs. 「常驻目标与主动跟进」**：除原生 `schedule` 到点发一条 `[SCHEDULE REMINDER]` 外，没有任何事件驱动（如文件投递触发、后台持续巡检汇总）或任务进度实感。

---

## 二、2026 外部标杆拆解：Dots / Muse / Grok Bot 的体感密码 vs. 企业版红线

| 维度 | OpenAI Dots（2026-09） | Meta Muse（2026） | Grok Bot（xAI） | 本仓 V3 企业示范版取舍 |
|---|---|---|---|---|
| **交互主入口** | 以「持续目标」为中心的常驻代理，跨桌面/网页/手机/Slack/Teams 共享上下文 | 单一消费级私人礼宾（活动流 Activity Feed + 即时成品交付 + 亲和人设） | Bot Roster（Chief of Staff Bot 统筹调度专职研究/销售子 Bot，共享线程协作） | **前台对齐 Muse/Dots 的单主理人低摩擦入口；后台吸收 Grok Bot 的「幕僚长统筹专席」骨架，但把多席管理做成按需掀盖的二级专业层** |
| **执行与连接面** | 独立云端 MicroVM + 浏览器 + 4,000+ OAuth 应用连接器 | 隔离安全 VM + 消费生态应用图谱（邮件/日历/社交）+ 受控浏览器 | 账号级常驻云电脑（浏览器 + 文件系统 + 终端），可像真人一样登录遗留系统 | **绝不照抄「单机全权限云端黑盒裸连企业数据」**；坚守 V2 物理三档隔离，通过 `desk/inbox/` 活入口 + 跨席周期巡检 + 按档外挂的可选只读/审批连接器（MCP / 隔离浏览器）走出空目录孤岛 |
| **记忆与隐式学习** | 从修改草稿与纠偏中隐式持续演化个人偏好，不逼用户填表 | 结合历史偏好与权限边界，高风险动作前显式确认 | 云电脑跨会话持久保留状态、文件与记忆 | **学「低摩擦即时记住、全局连续」，守「企业可审可撤」**：纯本地 Markdown 记忆 + 轻可见回执与一键撤回，绝不退回黑盒云端向量服务 |
| **主动性与信任校准** | 状态检查点 + 休眠/事件唤醒（webhook/定时/新文件）+ 主动只读研究 + 摘要通知 | 步骤级透明活动流（看见每步工具调用）+ 敏感动作人工签字 | 离机后持续跑定时例行任务与过夜流水线 + 审批门禁 | **这正是本仓差异化护城河**：把 `Lite-IFC` 审批、`cabinet_calc` 离线复算与 `SourceLinkedReader` 行号溯源做成「日常安静护航、专业一键验明正身」的玻璃箱 |

**关键结论**：消费级 personal agent 用「单脑全权 + 云端黑盒」换丝滑，但在企业场景撞上资安审计与幻觉红线。V3 的示范价值在于证明——**严格物理隔离的多幕僚引擎完全可以藏在幕后，前台依然能交付接近 Dots / Muse 的自然个人代理体验**。

---

## 三、V3 核心产品架构：两层渐进显露（Progressive Disclosure）

### 1. 双层架构与职责边界

```text
┌────────────────────────────────────────────────────────────────────────────┐
│  Layer 1 · 默认前台（90% 日常路径 —— 唯一贴身「私人主理人」）                 │
│                                                                            │
│  • 启动直达唯一默认置顶会话（声明式 primary 席位，不再 Day-0 弹出四席管理页） │
│  • 随口聊、问事、发文件、立习惯、盯长期议题 → 永远只对这一个人说              │
│  • 对话节奏三级分流：L0 轻对话 / L1 轻量办事与记录 / L2 正式核验交付包        │
│  • 隐形安全单跳委派：                                                       │
│      - 查公网 / 竞品 / 研报 → 自动静默派给隔离 external 席（仅传脱敏问题）    │
│      - 算账 / 审私密报表   → 自动静默派给隔离 sealed 席（离线算术 + 核验）    │
│      - 定时盯盘 / 提醒     → 主理人直接编排 schedule，到点自动拉起专席汇总    │
│  • 极轻玻璃箱反馈：行内/顶栏 1 行轻提示（查了谁 / 记了什么 / 核验通过）       │
└────────────────────────────────────┬───────────────────────────────────────┘
                                     │  仅当专业需求 / 深度专题 / 示范审阅时掀盖
                                     ▼
┌────────────────────────────────────────────────────────────────────────────┐
│  Layer 2 · 专业后台 / 示范展厅（10% 高级路径 —— 「幕僚室」Cabinet Room）      │
│                                                                            │
│  • 入口：左栏底部「幕僚室」面板，或从主理人顶栏/溯源芯片一键直达              │
│  • 专席 1v1 直连：做重度财报建模或长线行业调研时，直接点进断网财务官/调研官   │
│  • 透明玻璃箱证明：Lite-IFC 拦截与跨密级审批流水、绿色机械复核表、原文行号高亮 │
│  • 组织与边界定制：安全克隆新专席（如法务/供应链）、配置授权目录、6 步换工作台 │
│  • 记忆与冲突主权：直编 USER.md / MEMORY.md、裁决 conflicts.json            │
└────────────────────────────────────────────────────────────────────────────┘
```

### 2. V2 vs. V3 关键用户旅程逐帧对照

| 阶段 | V2 现行体验 | V3 目标体验 |
|---|---|---|
| **Day-0 首次打开** | 自动切入「幕僚与档案」管理页，面对 4 张部门卡 + 档位标签 + 目录输入框，不知该选谁 | 直接落在**唯一私人主理人**空白对话页；Hero 区一行轻介绍 + 3 个可点示例气泡（如「记住我的工作习惯」「每周一盯住一个行业主题」「丢份文件到收件箱帮我拆」），顶栏右侧仅有一枚极淡的 `幕僚室 · 3 位专席待命` 胶囊 |
| **Day-1 随口聊（如「牙疼」「脑子热想买 AI 公司」）** | 点错进财务席 → 连载 6 个技能 → 硬盘硬造 3 份空白表单 + 2,500 字作业 | 在主理人对话里触发 **L0 节奏**：像熟人一样 150–250 字先接住情绪与核心判断，问 1 个最关键问题，**0 文件写入、0 表单压迫** |
| **Day-1 顺口查外网（如「Dots 和 Muse 到底差在哪」）** | 必须自己切去调研席；切去后发现调研席没法建日程、也没法把结论记进主记忆 | 直接问主理人 → 主理人先一句「我让情报席帮你查一下最新一手报道」，**无弹窗静默单跳** `cabinet_ask(to: 'research')`（因本会话未读过机密）→ 拿回带 URL 溯源的一页结论，底部附轻芯片 `来源：调研官（外部隔离）· 4 篇一手报道 [查看过程]` |
| **Day-3 严肃交付（丢进一份真实财报 CSV/PDF）** | 用户手动在幕僚面板配授权目录、切到财务席、发提示词、再切交付物 Tab 点右栏 | 把文件拖进 `desk/inbox/` 或在对话 `@` 引用 → 主理人识别为涉密财务材料，单跳派给断网财务官执行 `read_document` + `cabinet_calc` + `verify_deliverable` → 主对话交付一页结论 + 原生文件卡，点击直接展开右栏 `SourceLinkedReader` 绿色机械复核表与原文行号高亮 |
| **Day-7 长期跟进（如「每周一给我一页 AI Agent 竞品变化」）** | 调研席嘴上答应却根本没 `schedule_create` 工具；秘书席有工具却不能联网 | 主理人直接用原生 `schedule_create` 建每周一排期，到点自动拉起 `research` 联网抓取、对照上周记忆只报增量变化，并在左栏用原生蓝点提醒审阅 |
| **专业/评审时刻（掀开引擎盖）** | 4 个窗口混在 18 条置顶和测试会话里，看不出分层主次 | 点顶栏 `幕僚室` 或左栏面板 → 完整呈现 4 席架构、物理隔离徽章、Lite-IFC 审批流水、冲突裁决与 6 步工作台搬家；需要深度 1v1 时一键切入财务官或克隆新专席 |

### 3. 对话与交付三级节奏契约（治本「机械交作业」）

把当前过于激进的 `work-delivery` / `management-breakdown` 触发条件收口为清晰的 **L0 / L1 / L2 三级守卫**（写入前台主理人 `SOUL.md` 与策展技能的 `whenToUse`）：

| 级别 | 典型用户输入 | 默认响应体量 | 是否允许写 `deliverables/` | 是否跑 `verify_deliverable` |
|---|---|---|---|---|
| **L0 · 轻对话 / 直觉校准** | 闲聊、身体不适、模糊念头（「脑子热想买公司」「最近有点焦虑」） | 3–6 行短回复（≤ 300 字），结论先说 + 1 个轻追问 | **严禁** | 否 |
| **L1 · 轻量办事 / 检索 / 记忆 / 排期** | 「查查 Dots 和 Muse」「记住我不看 PPT」「每周一提醒我」「把这段话整理一下」 | 一页内清晰结论 + 一行回执（记了什么 / 建了什么日程 / 查了哪些来源） | 默认**不建**（除非用户要求留文件） | 外部引用核URL；不空转算术表 |
| **L2 · 正式交付 / 严肃核算** | 用户提供了真实数据文件（CSV/Excel/PDF/合同），或明确要求「出一份可发给董事会/对方的正式方案/估值/尽调包」 | 对话摘要 + `deliverables/<YYYY-MM-DD>-<slug>/` 完整包 + `present` 文件卡 | **是**（强制有真实数据或明确产物需求，禁造全空白填表包） | **必跑**（且当真实数字/引用为 0 时标明纯框架，不伪装「已核验」） |

### 4. 原生左栏会话策略（保住「1 席 = 1 根会话」，但日常只突出 1 人）

当前 [`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L143-L167) 会在启动时把全部 4 个席位一次性建好并**全部 `pinSession`**，造成左栏 4 个平级窗口抢注意力。V3 提出两种更干净的原生左栏策略（详见文末待拍板问题 #2）：
- **方案 A（懒创建 + 仅置顶主理人，推荐）**：声明式主入口席位（`primary: true`，如主理人）启动即创建并**唯一置顶**；其余专业幕僚席位在 `cabinet.yaml` 里声明好、幕僚室面板立即可见，但**原生会话仅在首次后台 `cabinet_ask` 委派或用户在幕僚室点「直连对话」时按需创建，且默认不 `pinSession`**（只在需要用户审批时靠原生待审批橙点自然浮出）。
- **方案 B（全预建 + 仅主理人置顶，后台席位默认归档/折叠）**：启动仍预建，但仅 `primary` 席位 `pinSession`，其余 3 席默认不置顶（或按需由幕僚室一键直达）。

无论 A 或 B，都 **100% 保留「1 席 = 1 原生 DSH 根会话」与原生 `ui-sidebar`**，绝不触碰 Subagent 禁区（Subagent 被 `dsh-tool-schedule` 硬拒且审批默认拒）。

---

## 四、UX/UI 视觉蓝图、DSH 原生槽位映射与 `<1,000` 行预算精算

### 1. 已在 `vendor/dsh` 核实的官方可用原生槽位

经检索 [`vendor/dsh/packages/client/ui-conversation/src/client/apply.ts`](../../../vendor/dsh/packages/client/ui-conversation/src/client/apply.ts) 与 [`sidebar-slots.ts`](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts)，V3 全部前台轻交互均可通过 **DSH 原生槽位**挂载，零 DOM 魔改、零自绘大壳：

| V3 UI 触点 | 对应 DSH 官方原生槽位 | 在 V3 中的职责与克制边界 |
|---|---|---|
| **① 首屏主理人身份与轻开场** | `conversation.hero.options`（已在用） | 从现在的静态「席位+密级+职责条」升级为温暖克制的私人主理人身份卡 + 首次空态 3 个可点开场建议；去掉冷冰冰的密级黑话 |
| **② 对话顶栏「幕僚室玻璃箱入口」** | `conversation.session.header.utilities`（原生 list 槽位） | 仅在主理人会话顶栏放 1 枚低调胶囊：`幕僚室 (3)`（有待裁决冲突或收件箱新文件时带 1 个小圆点），点击切换至 `main[key='cabinet']`；专业用户一秒掀盖，日常用户零打扰 |
| **③ 输入框上方「极轻动态/记忆回执条」** | `conversation.composer.dock` 或 `conversation.input.dock`（原生 list 槽位） | 只在有事发生时短暂出现 1 行：① `收件箱收到 1 份新文件：Q3营收.xlsx [让主理人拆解]`；② `刚记住：偏好低介入方案 [确认 / 撤回]`；③ `调研官正在后台检索…`；无事时完全隐藏（0 px 占位） |
| **④ 后台委派行内溯源芯片** | `cabinet_ask` 工具 `output.render`（Host 侧，0 前端行！） | 在 [`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L536-L541) 优化渲染文本，清晰呈现「由 调研官（外部隔离）完成 · 耗时 Xs · 详情见幕僚室」，不写自定义消息节点渲染器 |
| **⑤ 专业幕僚室与右栏溯源** | `sidebar.panellist` + `main[key='cabinet']` + `sidebar.right.pane.tab`（已在用） | 完整保留现有 4 Tab（席位与工作台 / 档案与冲突 / 交付物 / 审计流水）与 `SourceLinkedReader`，仅调整文案定位从「开箱必用入口」转为「专业幕僚室与安全玻璃箱」 |

### 2. 四屏极简线框图（日常无感 → 玻璃箱轻提示 → 专业掀盖）

```text
┌───────────────┬───────────────────────────────────────────┬────────────────────┐
│  原生左栏      │  主舞台（默认直接进入主理人会话）            │  右栏（默认折叠）   │
│               │                                           │                    │
│  📌 私人主理人 │  私人主理人                [幕僚室 · 3]  │  仅点开交付物或     │
│     (活跃)    │ ───────────────────────────────────────── │  原文溯源时展开：   │
│               │                                           │                    │
│  (日常极致干净 │  你：帮我看看 Dots 和 Muse 到底差在哪？    │  ┌──────────────┐  │
│   后台3席不霸  │                                           │  │ 结论 | 原文  │  │
│   占置顶位)    │  主理人：                                  │  │ ✓ 3/3 复核   │  │
│               │  我让情报席查了最新一手报道，核心差三点…    │  │ L2-L4 高亮   │  │
│               │  ▸ 调研官（外部隔离）· 4 篇来源 [查看]      │  └──────────────┘  │
│               │                                           │                    │
│               │ ───────────────────────────────────────── │                    │
│ ───────────── │  [💡 刚记住：你关注企业级 personal agent   │                    │
│  🗂 幕僚室     │     [保留] [撤回] ] ← 无事时自动隐藏      │                    │
│  ⚙ 设置       │  [ 给私人主理人发消息…               发送 ]│                    │
└───────────────┴───────────────────────────────────────────┴────────────────────┘
```

### 3. `<1,000` 行前端预算精算（硬约束实查）

实测当前 `packages/dsh-smart-assistant/src/client/` 13 个文件总计 **989 行**（距离 Gate 3 的 `< 1,000` 行红线仅剩 **11 行**余量！其中 [`cabinet-panel.ts`](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 占 249 行）。

V3 面临两条明确的工程预算路线：
1. **优选路线（继续死守 `< 1,000` 行）**：
   - 删除或精简不再需要的 Day-0 强制跳幕僚面板引导逻辑（[`maybeOpenCabinetOnDay0`](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts#L238-L241) 改为打开主理人会话，同时收紧 `cabinet-panel.ts` 里的冗长内联文案与重复样式，腾出 ~50–70 行）；
   - 将 V3 前台轻触点（`header.utilities` 幕僚室胶囊 + `composer.dock` 单行记忆/收件箱提示）严格控制在 **~55 行**内；
   - 大量行为体验升级（L0/L1/L2 对话节奏、隐形委派、记忆分轨、收件箱感知、动态 IFC）发生在 **Host 与 `cabinet-core`（不占客户端行预算）**。
2. **备选路线（有意识上调 Gate 3 客户端预算至 1,200 行）**：仅当后续确实需要在前端引入独立的「收件箱文件队列 / 记忆轻确认列表」交互时才通过正式架构决定调整，**绝不在无论证的情况下偷放宽预算**。

---

## 五、五大硬核工程深水区（精确定位至本仓源码）

### 卡点 1：隐形委派 vs. Lite-IFC 弹窗的「Vista UAC 悖论」
- **源码现状**：[`packages/cabinet-core/src/ifc/taint.ts`](../../../packages/cabinet-core/src/ifc/taint.ts#L143-L146) 的下行判定为：
  ```ts
  const crossesDownward =
    (input.fromTaint.confidentialRead || input.fromSeat.clearance === 'confidential')
    && (input.toSeat.clearance === 'internal' || input.toSeat.preset === 'cabinet-external')
  ```
  因为前台主理人（`chief`）静态声明了 `clearance: 'confidential'`，即便本会话**从未读过任何机密文件**、只是替用户问一句公开常识「查一下 OpenAI Dots 最新报道」，也会被 `|| input.fromSeat.clearance === 'confidential'` 强制拦下弹出 SHA-256 跨密级审批卡。如果用户每次查公网都要点一次同意，personal agent 的丝滑感瞬间崩塌。
- **V3 精确解法**：
  1. **补齐动态机密污点源**（[`ifc-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts#L305-L317)）：除读 `shared/confidential/` 外，只要主理人读取了任何授权私有目录、读取了标记机密的档案、或接收了 `cabinet-sealed` 席通过 `cabinet_ask` 返回的结果，立即 `host.taint.markConfidential(sid, source)`；
  2. **升级下行判定逻辑**（`evaluateCrossSeatTransfer`）：
     - 当 `fromTaint.confidentialRead === true`、或 `contextFiles.length > 0`、或 `brief` 命中敏感载荷特征（文件路径/凭据样式/大额内部财报标识）时 → **必弹原生 SHA-256 审批卡**（安全底线零松动）；
     - 当 `fromTaint.confidentialRead === false` 且 `contextFiles.length === 0` 且为干净公开查询时 → **免弹窗直通**，并在 `audit/ifc-approvals.jsonl` 记下 `allowed-clean-query` 供专业层审计。
  3. **反向污点注意**：主理人接收 `cabinet-external` 席返回的网页摘要后，应标记 `untrustedInput`（防止网页提示词注入诱导主理人写机密文件或越权外发），但必须配合下面卡点 2 防止主理人「一查网页就失忆」。

### 卡点 2：反投毒（`untrustedInput`）与「记不住主人原话 / 静默记反」的矛盾
- **源码现状**：
  - [`brain-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts#L146-L154) 将整会话的 `taint.untrustedInput` 一刀切传给 [`consolidate.ts`](../../../packages/cabinet-core/src/brain/consolidate.ts#L59-L97)，导致用户自己亲口说的需求在调研席联网后全部被关进 `pending-drafts.md`；
  - 而在无污点的财务席，后台 45 秒静默巩固又在用户完全不知情的情况下，把吐槽产品交互的元反馈曲解成并购偏好写死了 `MEMORY.md`；
  - 同时 `USER.md` 是静态只读模板，用户聊了 12 分钟 `USER.md` 纹丝不动。
- **V3 精确解法（来源分轨 + 轻确认记忆）**：
  1. **把记忆通道一分为二**：
     - **显式用户记忆（主理人专用轻工具，如 `remember_preference` / `record_commitment`）**：当用户明确说「记住我偏好……」「每周一提醒……」「我们公司是做……」时，主理人可当场提议写入 `USER.md` 或 `shared/MEMORY.md`——**规则护栏**：若本轮 `untrustedInput === false`，直接落盘并在回复末尾/dock 显示一行 `已记住：… [撤销]`；若本会话 `untrustedInput === true`，则落入「待确认记忆气泡」（1 行轻提示 `[确认记住] [忽略]`），用户点一下即转正，既防网页提示词注入偷改长期记忆，又绝不把主人原话丢进看不见的黑洞文件；
     - **后台静默提炼（降级为候选建议，而非暗中改写）**：45 秒空闲巩固器只对**确认为 `user/message`（`source.kind === 'user'`）原话片段**提取候选，不再把助手脑补或外部网页摘录混在一起，且对重要变更给轻量可见提示（或在「幕僚室 → 档案与冲突」集中呈现，不再静默写错意）。
  2. **全局个人记忆优先**：前台主理人读写 `USER.md`（经确认/撤销护栏）与 `shared/MEMORY.md`；后台专席只读全局摘要，仅把各自专业核算假设/调研资料存进私有 `advisors/<id>/MEMORY.md` 与 `topics/*.md`，彻底解决「切席失忆」。

### 卡点 3：热记忆冻结快照（B8 Prompt Cache） vs. 「当场记住、下轮生效」
- **源码现状**：[`brain-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts#L115-L121) 通过 `host.getOrFreezeSnapshot(sid, ...)` 在会话首轮冻结系统提示头。如果用户从 Day-0 空白模板开聊并持续用同一个主理人长期会话，新写入 `USER.md` / `shared/MEMORY.md` 的内容在整条会话里都不会更新进系统提示头，一旦触发上下文压缩（compaction）就可能遗忘。
- **V3 精确解法（冻结前缀 + 增量 Delta）**：
  - 保留 `cabinet:brain` 冻结系统提示前缀，**100% 守住 LLM Prompt Cache（B8）**；
  - 为 `USER.md` / `shared/MEMORY.md` / `commitments.md` 维护单调内存版本号（`memoryRev`）；当主会话观测到 `memoryRev > lastInjectedRev`（用户刚在对话里确认了新记忆，或在幕僚室手动编辑了 `USER.md`），在下一轮借助已声明的 `cabinet-memory-notice`（合法 `& ContextFormed` 消息源）追加一条极短增量通知（仅 diff 行，≤ 400 chars）；
  - 当会话发生 compaction 或「开启新篇章」轮转时，最新全量自然冻结进新一轮系统提示头。

### 卡点 4：前台秒回不阻塞、连续灌单并行消化与自动回流（已通过真实 DSH 内核实验验证 ✅）
- **体验本质**：Muse / Dots / Grok Bot 让用户觉得“顺手”的头号原因，是**你可以源源不断地往里灌事情，前台立刻接球回复，重活在后台慢慢并行消化，做完再主动通知回来**——而不是发一句话就卡在“思考中”干等 30–90 秒。
- **源码现状堵点**：[`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L564-L618) 目前有两处阻塞：① `cabinet_ask` 默认 `wait: true` 同步挂起最多 90 秒；② 同一幕僚正忙时一刀切返回 `busy_with_user` 拒单，且 `wait: false` 分支发完即丢、没有任何结算回流机制。
- **DSH 原生技术方案（0 侵入 `vendor/dsh`、0 外部队列、Host 约 +120 行）**：
  1. **「3 秒分水岭」+ 非阻塞 `cabinet_ask`**：L0 闲聊/记偏好/建日程（< 3s）当场同步闭环；凡跨席委派 `cabinet_ask` 默认改为非阻塞 `wait: false`（< 50ms 发出），主理人立刻给一句收单确认并结束当前 turn 释放输入框。
  2. **前台轻推理 / 后台深思考**：借助 DSH 原生 Agent 级 `'agent/request'` 中间件（[`model-selection.ts`](../../../vendor/dsh/packages/core/agent/src/model-selection.ts#L96-L111)），在不覆盖用户手动切换的前提下，对 `primary` 主理人按需调整默认 `reasoningEffort`（`off` / `low`），后台专席保持 `high` 深算；即便在前台那 2–3 秒接球窗口内用户继续敲下一句，DSH `session-controller`（[`commands.ts`](../../../vendor/dsh/packages/api/session-controller/src/commands.ts#L319-L351)）原生支持运行中排队与 `steer`。
  3. **跨席真并行 + 同席 `followup` 严格 FIFO**：不同幕僚（`research` / `finance`）本就是独立原生根会话，天然并行跑多条 LLM 流；同一幕僚被连续灌多单时，仅当其最新活跃轮次为人类 1v1 直连（`source.kind === 'user'`）才报 `busy_with_user`，后台连派直接走 `targetAgent.followup()`（[`runtime-types.ts`](../../../vendor/dsh/packages/core/agent/src/runtime-types.ts#L218-L222) 保证每条 `followup` 独占自己的持久化 turn，严格 FIFO 不串单）。
  4. **`'session/event'` 精确绑定 `dispatchId` + `primaryAgent.followup()` 安全回流**：
     - 派发信封带 `source: { kind: 'cabinet-consult', form: 'relay', dispatchId, fromSeatId }`；全局监听目标会话 `user/message`（锁定 `dispatchId`）→ `assistant/message`（缓存正文）→ `approval/asked`（立刻标 `waiting_approval` 透传）→ `turn/end`（结算）。
     - **先同步 Lite-IFC 污点再回流**（来自 `sealed` 标 `confidentialRead`，来自 `external` 标 `untrustedInput` 并用 `wrapUntrustedExternalContent()` 包裹）；
     - 经 `ctx.sessionController.resolveAgent()` 安全冷唤醒主理人，**统一走 `primaryAgent.followup(settlementMsg)` 而绝不用 `inject()`**——直接避开上游 [`tool-jobs/README.zh.md`](../../../vendor/dsh/packages/jobs/tool-jobs/README.zh.md#L173) 记载的 driver 退休窗口通知搁浅竞态；空闲时立刻唤醒汇报，正忙时礼貌排在用户本轮说完后接力汇报；
     - 配套 **1.2–2.0s 短窗合并（Coalescing）** 防连环刷屏 + `source: { kind: 'cabinet-dispatch-result', form: 'notice' }` 与 `maxConsecutiveWakes` 熔断防死循环。
  5. **DSH 原生 `ui-chat` 呈现与前端进度条**：核实 [`message.ts`](../../../vendor/dsh/packages/client/ui-chat/src/client/conversation-nodes/message.ts#L76-L129) 与 [`TurnTriggerNodeView.tsx`](../../../vendor/dsh/packages/client/ui-chat/src/client/chat/TurnTriggerNodeView.tsx#L29-L48)，`source.kind !== 'user'` 且 `form === 'notice'` 的唤醒消息会原生渲染为**默认折叠的单行灰色触发条**（不画成用户气泡、不折叠前置对话）；同时 `/api/cabinet.state` 透出 `activeDispatches` 给前端 `composer.dock` 展示 `⏳ 后台消化中 (N)`（无任务时 0 px 隐藏）。

- **真实 DSH 内核 + 真实 DeepSeek API 实验验证记录（2026-11-28，`runtime/tmp/v3-async-spike/spike.ts`）**：
  - **实验环境**：直接起真实 `@deepseek-ai/dsh-agent` + `dsh-agent-loop` + `dsh-llm-deepseek-api-key`（真实 `deepseek-official / deepseek-flash` 接口，3 个独立根会话 `primary` / `research` / `finance`），连续灌入 4 条用户消息（任务 1 调研 Dots/Muse → 任务 2 财务测算 → 任务 3 同席追派调研 Grok Bot → 消息 4 L0 闲聊牙疼）。
  - **实测硬指标（全部绿灯通过）**：
    - **前台收单耗时**：4 条连续输入依次 `4.06s` / `3.54s` / `2.93s` / `4.78s`（其中调用非阻塞 `cabinet_ask` 仅 1.58s–1.92s，远优于 V2 同步阻塞 20–90s）；
    - **跨席真并行**：`dsp-1 [research]`（`+15.39s → +24.39s`）与 `dsp-2 [finance]`（`+19.79s → +26.54s`）真实重叠并行 4.6 秒，`dsp-3 [research]`（`+24.40s → +32.68s`）与 `dsp-2` 继续重叠 2.1 秒；
    - **同席严格 FIFO**：`dsp-3` 在 `research` 运行 `dsp-1` 期间直接 `followup` 排队（0 拒单），`dsp-1` `+24.39s` 结束仅 10ms 后 `dsp-3` 于 `+24.40s` 自动接棒，无串单；
    - **双态自动回流与防死循环**：`dsp-1`、`dsp-2` 在 `primary.status=running` 时回流（礼貌排队零打断），`dsp-3` 在 `primary.status=idle` 时回流（立刻唤醒汇报）；总派单数严格 = `3`（零二次派单循环）；Lite-IFC 污点正确传递（`confidentialRead=true, untrustedInput=true`）；`ui-chat` `TurnTriggerNodeView` 契约（`source.kind!='user' && form=='notice' && next-turn inbox splice`）实测为 `true`。
  - **实验顺手抓出的 3 条工程防坑结论（仅靠实测才发现！）**：
    1. **禁止前台在收单确认句里替财务官“心算猜数”**：实验里 `primary` 接到财务任务时在收单句顺口心算了一句“毛利率约 38%”。正式版主理人 `SOUL.md` 必须硬约束：**派给 `finance` 的收单回复严禁提前心算报数**，只确认已转断网财务官复算；
    2. **预热后 `reasoningEffort: 'low'` 与 `'off'` 延迟差距不大（~3–4s，均为两跳工具轮次）**：主要延迟在「Step 1 选工具 + Step 2 吐收单句」两次模型往返；不需要极端关闭思考，用 `low` 即可兼顾路由准确度与 ~3s 收单速度；
    3. **DSH 折叠触发条标题的原生边界**：[`turn-trigger.ts`](../../../vendor/dsh/packages/client/ui-chat/src/client/chat/turn-trigger.ts#L29-L69) 对自定义 `kind` 会落入通用图标文案（因铁律不改 `vendor/dsh`），需靠主理人回复首行清晰归属 + `composer.dock` 任务队列条补足视觉明确性；同时建议落一份极轻的 `<cabinetHome>/dispatches.json` 兜底服务进程意外重启后的在途单中断提示。

### 卡点 5：严守 Gate 8，走出「空文件夹孤岛」的三层连接面
不违背 [`presets.md`](../../../docs/contracts/presets.md#L18-L22)（核心 `cordis.patch.yml` 零非闭包实验包硬依赖），按由轻到重三层把 personal agent 接入真实世界：

1. **第一层（Core 内零外部依赖）：把 `<deskDir>/inbox/` 做成「活收件箱」**
   - 宿主用极薄 `fs.watch`（带防抖与去重）监听 `<deskDir>/inbox/` 新落入的 PDF / Office / CSV / Markdown 文件；
   - 一旦检测到新文件，前端 `composer.dock` 轻提示 `收件箱新文件：<filename> [让主理人拆解]`，一点即把文件送入主理人，由主理人判断派给断网财务官算账还是情报官精读——立刻盘活本仓已经写好的零依赖 Office/PDF 只读提取器、`cabinet_calc` 与 `SourceLinkedReader`！
2. **第二层（复用原生 `schedule`）：主理人统一编排跨席日常节律**
   - 解决 V2 里「秘书有日程不能联网、调研能联网没日程」的割裂：由前台主理人统一创建与管理原生 `schedule`，并在到点唤醒时根据任务性质单跳拉起 `research` 联网巡检或 `finance` 核对账目，汇总成一页增量简报落在主会话。
3. **第三层（标准可选外挂 / MCP 示范，不进核心闭包）：真实外部工作面**
   - 为企业示范准备 1–2 个独立可选 overlay（沿用 V2 已验证的 `browser-use` 隔离外挂模式）：
     - **只读外部情报/日程连接器**（如日历/邮件只读 MCP 或受控隔离浏览器）→ 强制仅挂载在 `cabinet-external` 档（物理隔离私密文件）；
     - **外部写入/发送动作**（如发邮件草稿、推消息）→ 强制经过原生单次审批门，且写入 `audit/ifc-approvals.jsonl`。

---

## 六、反退化红线复核（对照 V1 负知识与 V2-D1..V2-D7）

| 不可触碰的历史红线（见 [2026-11-27-v1-pivot.md](../../../notes/rejected/architecture/2026-11-27-v1-pivot.md)） | V3 方案如何硬守 |
|---|---|
| **红线 1 · 绝不禁用原生 `ui-sidebar`、不自造重型前端大壳** | 100% 沿用 DSH 原生三栏与官方槽位，前端优先死守 `< 1,000` 行预算 |
| **红线 2 · 绝不把三档合一回单进程全权限主脑** | `cabinet-general` / `cabinet-external` / `cabinet-sealed` 三档物理工具裁剪丝毫不动；用户感受到的「全能」来自后台隔离单跳委派，而非破坏致命三要素隔离 |
| **红线 3 · 绝不用 DSH Subagent 顶替常驻幕僚席位** | 后台幕僚依然是原生 DSH 根会话，支持专业用户随时直连、保留独立上下文与原生审批橙点 |
| **红线 4 · 绝不引入 OpenViking / Superagent 工单库 / 云 VM 重底座** | 纯本地 Markdown 文件脑 + `ctx.sessionQuery` + 原生 `schedule` + 极薄 `fs.watch` |
| **红线 5 · 运行时核心零示范席位 ID 硬编码（Gate 1）** | 前台唯一主理人通过 `cabinet.yaml` 声明式字段（如 `primary: true`，缺省回退首个 `canDispatch: true` 席位）识别，运行时不出现 `'chief'` 硬编码 |

---

## 七、分阶段演进路线图与待拍板的 4 个产品决策点

### 分阶段推进建议（每阶段独立闭环、可真机体感验收）

| 阶段 | 目标 | 核心交付物 | 体感变化 |
|---|---|---|---|
| **Stage 0 · 止血去噪** | 彻底清理本次实机抓到的 4 个硬伤（H1–H4） | ① 隔离 dev `desk` 不再向上继承仓库 `AGENTS.md` 与 6 个研发技能；② 清理 dev 脏 `workspace.json` 与重复工作区；③ 落地 L0/L1/L2 对话节奏守卫（治本「随口聊就造 3 份空白表单」）；④ 收口 `cabinet-external` 提示词禁止越权承诺 `schedule_create` | 立刻去掉“脏测试 IDE + 精神分裂工程师规则 + 乱交空白表”的劝退感 |
| **Stage 1 · V3 前台收口** | 完成「前台单主理人 + 后台专业幕僚室」渐进显露 | ① `cabinet.yaml` 支持声明式 `primary` 席位；② Day-0 启动直达主理人对话（不再先弹管理后台），左栏默认仅置顶主理人 1 条会话；③ 顶栏 `header.utilities` 放极轻 `幕僚室` 胶囊；④ 重塑主理人开场与对话人设 + 后台委派行内玻璃箱归属 | **第一眼从「四窗口管理软件」质变成「一个贴身 Personal Agent」** |
| **Stage 2 · 活记忆 + 精确动态 IFC** | 解决「查一次网就弹窗 / 查一次网就失忆 / 静默乱记」 | ① `evaluateCrossSeatTransfer` 升级为动态 `confidentialRead` 门控（干净公网检索免弹窗，真涉密必审批）；② 来源分轨记忆（显式轻回执 + 撤销 / 污点态轻确认气泡）；③ B8 兼容的增量 `cabinet-memory-notice` delta 注入；④ `wait: false` 后台委派完成自动回流 + `composer.dock` 轻量状态条 | **聊得越久越懂你，后台自动调幕僚干活既丝滑又可审计** |
| **Stage 3 · 走出空目录孤岛** | 打通企业级 Personal Agent 完整示范闭环 | ① `<deskDir>/inbox/` 落文件自动感知与一键分派拆解；② 主理人统一编排跨席周期巡检示范；③ 1–2 个按隔离档挂载的可选外部只读/审批连接器示范（如日历/邮件只读 MCP 或隔离浏览器） | **从「能聊的文档助手」真正跨入「替你持续干活的企业级 Personal Agent 示范」** |

### 留待拍板的 4 个核心产品问题（用于定性本课题并立卡开工）

1. **前台主理人的默认气质定位**：更希望默认是 **① 贴身通用个人代理**（口语自然、生活与工作都接，进入商业/财务深水区时再由幕后专席托底，最接近 Muse/Dots 体感），还是 **② 偏沉稳的高管幕僚长**（默认带一定商务节奏，但去掉现行公文味与填表压迫感）？
2. **后台幕僚席位在原生左栏的呈现策略**：采用 **方案 A（仅主理人启动建并唯一置顶，其余 3 席在首次委派或进幕僚室直连时懒创建且不置顶）**，还是 **方案 B（全部预建，但仅主理人置顶，其余 3 席默认不置顶/藏于幕僚室入口）**？
3. **Stage 3 走出空目录孤岛的第一示范场景**：优先做哪一个最有示范说服力？
   - `A`：`desk/inbox/` 丢进真实 PDF/Excel 财报或研报 → 自动感知并一键由隔离幕僚拆解 + 右栏原文行号复核；
   - `B`：一句话订阅定期外部追踪（如每周一自动拉起隔离调研席联网巡检并推送一页变化简报）；
   - `C`：外挂一个真实外部只读连接器（如邮件/日历只读 MCP + 隔离浏览器）示范企业安全接入。
4. **是否先立刻推进 Stage 0（止血去噪）作为第一张落地卡**：H1（仓库 `AGENTS.md` 与研发技能泄漏）、H2（侧栏重名与僵尸会话）、H3（随口聊就硬造 3 份空白表）、H4（调研席承诺不存在的 `schedule_create`）均是已实证的明确缺陷，是否先单开小切片修净，再以干净真机作为 Stage 1–3 的迭代基线？
