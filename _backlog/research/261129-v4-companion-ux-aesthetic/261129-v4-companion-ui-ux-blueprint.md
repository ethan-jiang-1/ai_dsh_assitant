---
topic: V4 DSH Web UI/UX 演进蓝图（对标 Meta Muse / OpenAI Dots / xAI Grok Bot）
intent: 拆解 Meta Muse、OpenAI Dots、xAI Grok Bot 三代 Always-On Personal Agent 的核心 UX/UI 思想，严格翻译到本仓 DSH Web 原生槽位，并配套 3 份可双击交互的 HTML 原型供用户上手对比定调
---

# V4 私人幕僚台 UI/UX 演进蓝图（DSH Web 翻译版）

> **前提边界**：我们的运行载体是 **DSH Web 原生环境**（单浏览器窗口：`ui-sidebar` 左栏 + `conversation.session` 主对话 + `conversation.view` 伴随页签 + `conversation.input.dock` / `conversation.input.left` + `conversation.hero.*` + `conversation.chat.assistant-actions` + `sidebar.panellist` + `sidebar.right` 抽屉 + `ui-theme` 令牌覆盖），**绝不改动 `vendor/dsh`**，也不照搬云端 VM、WhatsApp/Slack 外部通道或独立手机 App 壳子。
> 我们要吸收的是 **Meta Muse**、**OpenAI Dots**、**xAI Grok Bot** 在“让常驻 Agent 真正好用、可信、顺手”上的 **UX 思想与 UI 气质**，把它们精准落进 DSH Web。

---

## 1. 现状诊断：V3.5 与 2026 代常驻 Agent 的核心体验差距

V3.5 已经去掉了工程师壳子（移除了 `轨迹`/`Finder`/`DSH 本地构建`，跑通了同源分话题、输入栏 `快答/深想`、`记忆与日程`），但对照 **Muse / Dots / Grok Bot**，仍存在 **4 处结构性体感差距**：

1. **视觉与氛围仍偏“通用网页工具”**：纯冷白底 + 工程灰线 + 底部露出的 `142 tok/s · 缓存命中 89%` 遥测行 + `ui-chat` 默认 `transcriptView: detailed` 摊开工具调用，缺乏真正私人常驻 Agent 的专属氛围与呼吸感。
2. **安全与审批体验偏“后台管理”而非“当场安心拍板”**：我们的物理三档隔离与 Lite-IFC 写审批底子极强，但目前冲突/审批条仍夹在底部遥测行里，缺少 **Meta Muse Sentinel** 那种一眼看懂“做什么 / 动哪份数据 / 授权多久 / 是否含外部未信来源”的交互式确认卡。
3. **长程持续感不够鲜明**：左栏还是“一串会话列表”的心智，缺少 **OpenAI Dots** 那种“这是一个一直在替我守着长期目标的常驻实体、平时不打扰、只在关键决策点推一张 Decision Gate 卡、且随时可一键 Pause”的掌控感。
4. **多幕僚协同与 Routine 复用藏得太深**：我们的“主理人 + 隔离专席 + 定时日程 + Skills”内核极像 **xAI Grok Bot** 的“Chief of Staff + 具名 Bot 团队 + Routines”，但前台 `我的幕僚` 仍像 5 按钮 CRUD 配置表，没把“带队协作 + 常规流程一键复用”的爽感释放出来。

---

## 2. 三大标杆的 UX/UI 思想拆解与 DSH Web 精准翻译

| 维度 | 方案 A：借鉴 **Meta Muse** | 方案 B：借鉴 **OpenAI Dots** | 方案 C：借鉴 **xAI Grok Bot** |
|---|---|---|---|
| **核心 UX 思想** | **“反 AI 软件感”生活化陪伴 + Sentinel 信任确认卡** | **常驻专属实体 + 例外管理（Management by Exception）+ 一键 Pause** | **实体优先（具名 Bot 团队）+ 幕僚长带队协同 + Routines 常规流程** |
| **第一眼 UI 气质** | 柔和温润、极低科技压迫感（暖米白 + 柔和雾蓝/鼠尾草绿、大圆角、轻盈卡片、去遥测） | 极简克制的高级白/暖灰（ChatGPT 现代留白美学、清晰几何色标、清爽决策卡、零多余装饰） | 利落高对比暗夜驾驶舱（深黑曜石 `#09090B` + 精准青绿/琥珀态色、高效率信息密度、支持切浅色） |
| **左栏心智翻译（`ui-sidebar` + `sidebar.panellist`）** | 极简生活导航（`私人助理` / `我的记事与偏好` / `我的幕僚`），把复杂概念藏到最轻 | 左栏置顶**专属常驻实体卡**（`@私人主理人 · 持续守护中` + 呼吸态 + 快捷 Pause），下方才是临时话题与专席 | **团队花名册优先**：清晰呈现 `幕僚长` + 旗下具名专席头像与实时状态灯（`待命` / `核算中` / `断网隔离`） |
| **安全/审批/冲突体验（`conversation.input.dock`）** | **Sentinel 确认卡**：清楚回答 3 问（动作 / 影响数据 / 授权范围：仅此一次·本会话·长期）+ 读写视觉分离 + 外部来源警示标 | **Decision Handoff 决策闸口卡**：只在遇到关键分歧或里程碑时轻轻推到输入框上方，1 键批准 / 改方向 / 暂缓 | **执行预览与接管闸口**：展示幕僚长派单轨迹、专席执行步骤、原文行号依据与一键接管/通过 |
| **对话流与伴随视图（`conversation.view`）** | 轻生成式卡片流（预算对照卡、进度里程碑卡直接嵌在对话里）+ 右栏清爽阅读 | `持续目标与动态`（Standing Goals + Activity Feed）+ `规则与边界`（自主可读 vs 需确认开关） | `协作流与交付`（幕僚长 → 专席交接轨 + 成果卡）+ `Routines 常规流程`（把日程与 Skill 变成可开关/试跑的日常套路） |
| **最适合哪类使用感受** | 想要“轻松、有温度、像真正在帮我过日子且安全感拉满”的日常私人助理 | 想要“极简克制、像一位靠谱的常驻项目经理、平时安静推进只在我该拍板时叫我” | 想要“手握一支各司其职的精英幕僚小队、分工明晰、高频套路一键自动化”的老板/管理者 |

---

## 2.5 背后怎么处理：零重复造轮子，充分吃透 DSH 官方基线闭包原生能力

好体验必须有扎实机制托底，但**绝不能在 `cabinet-core` 里重复造 DSH 已经内置的轮子**。经实查 `vendor/dsh/apps/{web,cli}/package.json` 基线闭包与 `vendor/dsh/packages/` 源码，三家背后的核心处理机制几乎都能直接落在 **DSH 原生服务 + 我们薄层差异化内核** 上（100% 通过 Gate 8 闭包检查，零实验依赖，零改动 `vendor/dsh`）：

| 借鉴对象 | 对方背后的核心处理机制 | DSH 基线闭包已有原生引擎（零造轮子直接复用） | 本仓 `cabinet-core` / `dsh-smart-assistant` 只补的薄层 |
|---|---|---|---|
| **Meta Muse** | **Sentinel 读写分离确认卡 + 方案评审 + 轻生成式交付卡片 + 来源污点追踪** | ① `ctx.approval`（`@deepseek-ai/dsh-user-approval` + `ui-approval`，暴露 `conversation.approval.detail` 自定义详情槽位）；② `@deepseek-ai/dsh-plan-mode` + `ui-plan`（方案评审卡 + 侧栏预览）；③ `tool-present` + `ui-deliverables`（交付物卡片与可点击原文引用）；④ `tool-ask-user` + `ui-user-questions`（结构化交互确认） | 在现有 `cabinet-core/src/ifc/`（`TaintTracker` + `WriteApproverState`）补**作用域记忆（`once / session / permanent`）与 `local-trusted / web-tainted` 来源签**，直接挂进原生 `conversation.approval.detail` 与 `conversation.input.dock`，不造第二套审批框架 |
| **OpenAI Dots** | **Standing Goals 持久目标 + 多轮自主推进 + Pause/Disarm 暂停恢复 + 例外决策闸口** | ① **`@deepseek-ai/dsh-goal` + `dsh-goal-round-driver` + `dsh-tool-goal` + `dsh-command-goal`**（事件溯源的同会话持久目标、防竞态多轮自治驱动、内置 Pause/Disarm 生命周期）；② **`ui-goal`**（原生 `GoalBar` 停靠在输入框正上方）；③ `ctx.schedule`（跨天定时提醒与原会话回投） | 在 `cordis.patch.yml` 的 `preset-cabinet-general` 中直接编排 DSH 原生 `goal` 插件组合（仅给主理人档，保持专席轻量隔离），并增加 1 个轻量 Host 暂停开关联动 `DeskInboxWatcher`；**不自造 `goals.json` 影子引擎** |
| **xAI Grok Bot** | **幕僚长带队协同 + 具名专职 Bot + 可复用常规流程 Routines + 后台编排** | ① **`@deepseek-ai/dsh-schedule` + `tool-schedule`**（宿主机持久化定时任务）；② **`@deepseek-ai/dsh-skill-filesystem`**（可复用自然语言套路）；③ **`@deepseek-ai/dsh-commands`**（原生 `/` 快捷命令注册）；④ **`@deepseek-ai/dsh-workflow-ptc` + `ui-workflow-run`**（原生沙箱编排与嵌套过程节点）；⑤ **`@deepseek-ai/dsh-jobs-local` + `ui-jobs`**（后台任务注册表） | 复用我们已有的 `cabinet-roster`（声明式三档隔离专席 + `cabinet_ask` 异步并行队列）与 `DeskInboxWatcher`，把原生 `schedule + skills + commands` 在前端统一呈现为「常规流程 Routines」一键开关与试跑，并在 `DispatchRecord` 补充步骤摘要字段 |

> **核心工程结论**：DSH 底座本身就是一套高度成熟的 Agent Operating System。V4 最聪明、最稳妥的落地路径是 **「引擎 80% 吃透 DSH 原生闭包（`dsh-goal` / `dsh-plan-mode` / `ctx.approval` / `ctx.schedule` / `dsh-skill` / `ui-deliverables` / `ui-theme` / `ui-chat`）+ 20% 发挥本仓不可替代的私人幕僚护城河（三档物理隔离 + 声明式幕僚团 + 文件脑冲突治理 + Lite-IFC 污点与确定性核算）」**。

---

## 3. DSH Web 原生可落地能力核实（零改 `vendor/dsh`）

以下 6 项均为 `vendor/dsh`（`dsh-v0.2.1-rc.5`）已源码核实的官方客户端能力，**无论最终选方案 A、B、C 或融合版，均可 100% 在本仓落地**：

1. **全局主题换肤**：`ui-theme` 原生提供 `ctx.theme.overrideTokens('dsh-smart-assistant', { ... })` 与 `ctx.theme.register(...)`（`packages/client/ui-theme/src/client/index.ts:336-378`），支持 `{ light, dark }` 全局覆盖左栏、主画布、卡片、边框与品牌色。
2. **输入框正上方交互托盘**：`conversation.input.dock`（`ConversationContent.tsx:168`）与原生 `TodoDock`/`QueueDock` 同层，**同时覆盖 Day-0 空屏与活跃会话**，完美承接 Sentinel 确认卡 / Dots Decision Gate / Grok Bot 派单轨。
3. **对话流与底栏遥测减噪**：`cordis.patch.yml` 支持直接配置 `ui-chat` 的 `transcriptView: 'standard' | 'compact'` 与 `performanceUsage: 'compact'`（`ui-chat/src/chat-settings.ts:24,47`），原生隐去 `tok/s` 与展开工具噪音。
4. **开屏徽标与首屏舞台**：`conversation.hero.brand.mark` 替换默认蓝鲸徽标（`EmptyHero.tsx:148`），`conversation.hero.options` 承接问候、当前目标/规则低语与快速起手卡片。
5. **每条回复下方轻动作**：`conversation.chat.assistant-actions`（`TurnTailNodeView.tsx:56`）支持在回复下方增加 `✦ 记住这条` / `转交专席` 等一键动作。
6. **右栏溯源阅读抽屉**：沿用并美化现有 `sidebar.right.pane.tab` 溯源阅读器，配合对话内引用胶囊实现零跳转查阅原文行号。

*(诚实记录 1 处上游边界：`EmptyHero.tsx:154` 的 `hero.headline` 文案不接受 `locale.register` 同命名空间覆写，本仓以 `hero.brand.mark` + `hero.options` 承接品牌与个人问候，不碰 `vendor/dsh`。)*

---

## 4. 三份可交互 HTML 原型清单（双击直接体验对比）

三份原型全部位于本目录，**零外网依赖、可直接双击打开**，内置底部快捷切换条可在 A / B / C 之间 1 键横跳对比，且均支持真实点击交互（发消息、切 `快答/深想`、点将专席触发后台进度、处理确认卡/冲突、开关暂停/Routine、点击引用打开右栏溯源、切换明暗主题）：

1. **[proto-a-meta-muse.html](proto-a-meta-muse.html)** — **Meta Muse 味**（柔和“反 AI 软件感” + Sentinel 三问分级确认卡 + 轻生成式对话卡片）
2. **[proto-b-openai-dots.html](proto-b-openai-dots.html)** — **OpenAI Dots 味**（极简常驻实体 `@私人主理人` + 持续目标进度 + 例外拍板卡 & 一键 Pause + 自主/确认规则边界）
3. **[proto-c-xai-grokbot.html](proto-c-xai-grokbot.html)** — **xAI Grok Bot 味**（幕僚长统筹 + 具名专职 Bot 团队花名册 + 协同交接轨 + Routines 可复用常规流程 + 暗夜极简高对比，**已拍板作为 V4 基准原型**）

---

## 5. 最终拍板口径与统一路线裁决（2026-11-29 定案）

用户在浏览器逐一实审上述 3 份可交互 HTML 原型后，正式拍板统一 V4 路线口径，并立项转入 Goal-Driven 实施收口卡 [261129-v4-grokbot-ux-and-native-routines.md](../../issues/261129-v4-grokbot-ux-and-native-routines.md)：

1. **前台 UI/UX 选型：采用方案 C（xAI Grok Bot 味）为基底，且强制交付「明 / 暗双套同等精致」主题**
   - 浏览器环境兼具白天办公与夜间深思场景，通过 DSH 原生 `ctx.theme.overrideTokens('dsh-smart-assistant', { ... })` 同时提供 **清爽高对比浅色昼境（`#F8F9FB` / `#F1F3F6` / `#FFFFFF` / 锐利墨蓝 `#0284C7` & 碧绿 `#059669`）** 与 **沉静黑曜石夜境（`#09090B` / `#0E0E12` / `#141419` / 冰青 `#38BDF8` & 翡翠 `#10B981`）**，原生跟随系统或设置中的浅色/深色开关。
   - 取消底部工程遥测噪音（`ui-chat` 改为 `transcriptView: 'standard'` + `performanceUsage: 'compact'`），将冲突裁决、后台委派进度与新到收件箱升格至输入框正上方的 **`conversation.input.dock`** 纤细漂浮托盘。
   - 突出“幕僚长（Chief of Staff）+ 具名隔离专席团队”的利落分工体验：对话流与伴随页签直观展示 **结构化协同交接轨（Handoff Rail）**，输入栏提供分段式 `⚡ 快答 | 🧠 深想` 与 `🤝 协同：自动 / 派给 <专席> [隔离签]`，每条回复下方支持一键 **`✦ 记住这条`**。
2. **底层运行机制选型：以 Grok Bot 协同与 Routines 为骨，100% 吃透 DSH 官方基线闭包原生能力（零重复造轮子、零改 `vendor/dsh`）**
   - **Routines 常规流程引擎**：不自造影子调度器，直接基于 DSH 原生 **`ctx.schedule`（`@deepseek-ai/dsh-schedule`）+ `dsh-skill-filesystem` + `ctx.commands`（`@deepseek-ai/dsh-commands`，注册 `/routine` 命令）+ `DeskInboxWatcher`** 构建极薄声明式 Routine 视图与一键试跑入口（支持定时触发、桌台新文件事件触发、手动试跑）。
   - **结构化多幕僚交接轨**：扩展现有 `cabinet-core` 的 `DispatchRecord` 增加 `steps[]` 步骤摘要与交付物指针，通过 `cabinet-roster` 既有 `session/event` 实时驱动前端交接轨，同时吸收 Meta Muse 污点透明理念，保留 `local-trusted / web-tainted` 来源提示。
   - **原生持久目标加持（复用 Dots 之长）**：在 `preset-cabinet-general` 中编排 DSH 基线闭包原生 **`@deepseek-ai/dsh-goal` + `dsh-goal-round-driver` + `dsh-tool-goal` + `dsh-command-goal`**（客户端原生 `ui-goal` 自动在 `conversation.input.dock` 呈现 `GoalBar`），让主理人同时具备周期性 Routine 与单次长程多轮推进能力。
3. **不变的工程底线**：绝不触碰 `vendor/dsh`（Gate 5）、绝不禁用原生 `ui-sidebar`（Gate 3）、零示范席位 ID 硬编码（Gate 1）、三档物理隔离纹丝不动（Gate 4）、客户端公共卡片/样式原语先重构去重并严守模块化行数门禁（Gate 7b）。
