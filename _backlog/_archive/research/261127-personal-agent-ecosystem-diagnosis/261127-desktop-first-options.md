---
topic: desktop-first-personal-agent-options
intent: 在去掉 IM 约束、坚持桌面先行与简单易调 DSH 插件的前提下，盘点原生能力与生态轻量插件并给出 5 条可比选的调整方案
---

# 桌面先行 × 简单易调 DSH 插件：反思本仓包袱与 5 条调整 Option

> **定案对齐说明（2026-11-27）**：本文为**第二阶段桌面优先初选推演记录**（保留代码体量复盘与首轮比选过程）。最终决定已收束为：**彻底弃用 `dsh-superagent` 与 `openviking` + 采用阶段三的 `Option 5 + 3` + 仓库治理路线 B（同仓硬切代）**；*注：本文 §二 中的“Option 5（本仓原地减法）”已否决淘汰，最终定案里的 **`Option 5 + 3`** 指的是 [261127-clean-slate-long-term-options.md](261127-clean-slate-long-term-options.md) 中的 Option 5（零耦合纯核 + 极薄适配）× Option 3（长期具名幕僚团）*；文中保留旧工单底座的过渡方案及部分未经源码审计的社区插件初选均已由最终定案取代。权威口径见 [README.md](README.md)、[261127-option-5-3-cabinet-blueprint.md](261127-option-5-3-cabinet-blueprint.md)、[261127-lightweight-plugins-borrow-catalog.md](261127-lightweight-plugins-borrow-catalog.md)、[261127-v2-epoch-cutover-governance.md](261127-v2-epoch-cutover-governance.md) 及总计划卡 [261127-v2-cabinet-epoch-cutover-plan.md](../../settled_issues/261127-v2-cabinet-epoch-cutover-plan.md)。
>
> 调研日期：2026-11-27
> 约束收紧（本轮明确前提）：
> 1. **先不考虑 IM / 手机多端**——先把桌面端个人 Agent 的真实体验做通，做通后再考虑往外接 IM；
> 2. **尽量依赖简单、薄、容易调整的 DSH 原生能力与社区插件**——拒绝 40 万～85 万行级的巨无霸底座绑定，也不在桌面期背负过重的自研基础设施。

---

## 一、再深一层反省：剥掉 IM 之后，我们到底背了哪两块最重的“错位包袱”？

对照本仓现行代码体量（`packages/dsh-smart-assistant/src/` 共 **35,404 行**）与 `vendor/dsh/packages/` 实际自带的原生能力，一旦明确“先在桌面把事做通”，两个最扎眼的反差立刻暴露出来：

### 反差 1：把为「外部多源异步派单」设计的 `dsh-superagent`，硬塞进了「单人桌面连续工作」
- 本仓目前维护了一整套重型票据运行时：`dsh-superagent` 域核 + `tickets.db` 6 张表 + `EffectsQueue`（370 行）+ `PersistentOutbox` + `WorkerSlots` + `DeliveryTracker` + `PulseStore` + `DeliverableExecutor`（399 行）+ `engine.ts`（905 行）+ `worker.ts`（463 行）+ 独立 `assistant-worker` 预设。
- 这套引擎解决的是「GitHub / 飞书 / 多人来信 → 准入裁决 → 后台无态 Worker 隔离跑 → 交卷回原线程」的 **Proactive 吞吐问题**；但在**单人桌面场景**里，它成了纯摩擦税：
  - 每次派活都强行切出无记忆短命 Worker，要求落盘 `<workspace>/deliverables/<date>-<slug>/README.md`，结单即锁死；
  - 结果人想跟幕僚“顺着刚才那件事继续推进”，体验却像在给外包团队反复提工单。

### 反差 2：自己重写了最重的前端壳，却跳过了 DSH 原生自带的“桌面个人助理核心积木”
- 本仓客户端仅 `home/container.ts`（979 行）+ `chrome/product-sidebar.ts`（843 行）+ `client/index.ts`（674 行）+ `chat/ambient-team-chrome.ts`（574 行）+ `overlay/mission-capsule.ts`（418 行）+ `chat/outbox-chat-node.ts`（395 行）就近 **4,000 行**，还整行禁用了原生 `ui-sidebar`、`ui-goal`、`ui-plan`、`ui-trajectory`、`ui-sidebar-terminal`；同时仓里还背着 `operating-ledger` 历史只读代码（1,112 行）与可选的 `viki`/OpenViking 层。
- 反观 `vendor/dsh/packages/` **原生现成就有**、而我们的 `preset-assistant` 居然没挂或绕开了的桌面刚需积木：

| 桌面 Personal Agent 核心环节 | `vendor/dsh` 原生已有（零自研） | 社区极简可参考/可复用插件（轻、易调） | 本仓现状 |
|---|---|---|---|
| **定时唤醒 / 日常节律** | `@deepseek-ai/dsh-schedule` + `@deepseek-ai/dsh-tool-schedule`（`schedule_create/list/update/delete`，重启持久，到期直接以 follow-up 唤醒原会话） | `MYCF711/dsh-session-superagent`（证明了“只用 `Agent.followup()` 唤醒当前会话”就能把主动性缩到极薄） | `preset-assistant` **根本没挂 `tool-schedule`**，反而自研了 `PulseStore` |
| **长期记忆（可读/可调/保缓存）** | `session-query-sqlite`（翻原话历史）+ `agent-instructions` | `dsh-engramory`（0 依赖、0 工具、纯 Markdown + `MEMORY.md` 索引硬上限 + `role: "user"` 增量注入保 KV 缓存）；`dsh-memento`（0 runtime dep、5.5k 行 SQLite + `ctx.memory` + 按会话冻结快照） | 17 文件 `domain/home` + 四室 + 6 个工具 + Viki 面板（偏知识治理后台，且 `digest` 每次写记忆都在变） |
| **桌面“手和眼”（浏览器 / 本机软件 / 语音）** | `browser-use`（实验包自带 Playwright MCP / Chrome DevTools MCP）、`computer-use`、`voice-input-bundle`（SenseVoice 语音输入） | `@anionex/dsh-computer-use`（仅 1 个依赖 `zod`，macOS AX 优先、后台操控不抢鼠标、182 测试）；`dsh-deepread`（5k 行，长 PDF/文章分段精读托管进原生 `ctx.jobs`） | 仅 `fs + shell + web`，完全没有浏览器操作、桌面软件操控或语音输入 |
| **持久专职分身 / 多角色** | 原生 **continuable subagent**（`ctx.subagents`）+ 实验包 `agent-team` | `zenghaili0901/dsh-bot-mode`（每个具名 Bot = 1 个持久 continuable subagent 会话）；`NanmiCoder/dsh-agent-teams`（1.7 万行，零 DB，原生 continuable subagent + 磁盘 `team.json`） | 用 `dsh-superagent` 短命无态 Worker 假装 4 席长期团队 |
| **承诺 / 日程 / 待办闭环** | 原生 `tool-todo` + `tool-schedule` | `hanshanyike/dsh-yolo`（52★，对话抽承诺 → 跨会话提醒与可审计看板）；`Dely0/dsh-personal-workbench`（47★，本地日历 + 层级任务 + AI 推进人验收） | 历史 `operating-ledger` 已废弃，当前只有被动待办或重型工单 |
| **凭据隔离** | `@deepseek-ai/dsh-credentials` + `credentials-local` + `authorization`（配置只写引用名、支持问人取凭据） | `nanoMuse` 本地回环代理注入 OAuth；`DeepSeekBot` `secret_http`/`secret_cli` | 仅有 `CredentialSentinel` 占位封装，尚未接外部工具 |

---

## 二、聚焦「纯桌面 × 简单易调」的 5 条 Option

下面 5 条路线按**“改动轻重 & 复杂度”从轻到重**排列，全部剔除 IM 干扰，只看如何在桌面上先把“企业/高管 Personal Agent 的味儿”调对：

### Option 1：极简原生核（“薄 Bundle + 原生积木”，砍掉 `superagent` 与自绘侧栏）
- **形态**：把本仓瘦身成一个极干净的 DSH bundle（目标 3,000–6,000 行代码），**不再接管 `ui-sidebar`，不再维护 `tickets.db` 与 `assistant-worker`**。
- **桌面组合**：
  - **前台外壳**：直接使用 DSH 原生桌面/Web 壳（保留原生多会话、原生搜索、原生设置，顶多挂极少量不侵入的右栏 tab / 品牌色）；
  - **记忆层（二选一）**：① 借鉴/采用 `dsh-engramory` 极简协议（`SOUL.md` + `USER.md` + `MEMORY.md` 200 行硬上限 + `role: "user"` 注入保前缀缓存，零冗余工具，人用 Finder/编辑器随时改）；或 ② 保留本仓 `assistant-memory` 但砍成单一 Markdown 记忆根（删掉 `research` 房、`operating-ledger`、`viki`）；
  - **主动节律**：直接挂原生 `@deepseek-ai/dsh-tool-schedule`（晨报、周报提醒、会前准备全部定时唤醒原会话）；
  - **桌面的手**：按需挂原生 `browser-use`（Playwright/CDP 操作网页）+ 可选语音输入；
  - **保留我们的稀缺资产**：只把 **策展职业技能 + 确定性核验工具（算术/引用校验）+ 行号溯源预览** 保留为独立轻量工具/预览页。
- **味儿像什么**：一个极轻快、透明、随时可调的**“超级个人首席助理”**（1 个聪明主脑 + 原生 subagent 分身），没有任何“填工单/等交卷”的官僚感。
- **优点**：最符合“简单、容易调整”；代码量砍掉 80%+；跟 DSH 宿主升级几乎零摩擦；以后接 IM 时底座干净。
- **代价**：不是“多 Bot 联系人名册”形态；重度长任务少了后台并发排队与 Outbox 卡片。

### Option 2：模块化桌面个人工作台（“薄主包 + 按需拼装 3–4 个简单单点插件”）
- **形态**：在 Option 1 基础上，按“个人助理四件套”明确拆分成**彼此解耦的简单插件组合**，每块用现成简单插件或极薄自研实现，不把一切揉死在一个巨型包里：
  1. **记忆插件**：`dsh-engramory`（或 `dsh-memento`，均零运行时依赖）或瘦身版 `assistant-memory`；
  2. **承诺与日程插件**：原生 `dsh-tool-schedule` + 评估/借鉴 `hanshanyike/dsh-yolo`（对话抽承诺→跨会话看板与提醒）或 `Dely0/dsh-personal-workbench`（本地日历+层级任务+人验收）；
  3. **桌面操作插件**：原生 `browser-use-playwright-mcp`（企业 Web/OA/BI/邮件网页版）+ macOS 下按需配 `@anionex/dsh-computer-use`（后台 AX 操控本地 App 不抢鼠标）；
  4. **高管交付与精读插件**：可选 `dsh-deepread`（长 PDF/研报精读）+ **我们自己的薄交付核验插件**（Worker Pack 技能 + 算术/引用确定性核验 + 行号溯源阅读器）。
- **味儿像什么**：**“真能在桌面上替高管干实事的个人副手”**——能记承诺、到点提醒、进浏览器/本地软件查数、精读长文档、算账有硬核验。
- **优点**：每一块能力都简单、透明、可单独替换（哪块不好用换哪块，不用动全局）；真正补齐了本仓最缺的“桌面行动面”和“承诺闭环”。
- **代价**：需要做一次轻量实测，确认各社区插件在当前 DSH pin（`0.2.1-rc.5` / 升 `0.2.2-rc.x`）上的 peer 兼容与界面不打架；UI 视觉不如单包一体化精致。

### Option 3：轻量“桌面多 Bot 幕僚团”（原生 Continuable Subagent 替代 `superagent` 工单）
- **形态**：保留你想要的“高管手下有 3–4 个长期专职幕僚（首席幕僚 / 调研专家 / 财务与数据官 / 行业观察员）”体验，但**彻底拔掉 `dsh-superagent` 工单引擎**，改用 DSH 原生 **continuable subagent**（或轻会话路由）做持久幕僚。
- **技术参照**：
  - `zenghaili0901/dsh-bot-mode` 的极简模型：**1 个具名 Bot = 1 个持久 continuable subagent 会话**（跨轮保留记忆、独立人设与工具白名单）；
  - `NanmiCoder/dsh-agent-teams` 的调度简化版：**磁盘 JSON（零 SQLite、零 EffectsQueue）+ `agent/status` 事件驱动**，但规避它依赖私有 symbol 的维护坑，只走公开 API；
  - 叠加我们已有的 **4 角色技能 + 确定性算术/引用门禁 + 行号溯源阅读器**，再加上原生 `tool-schedule` 与 `browser-use`。
- **味儿像什么**：纯桌面、轻量版的 **Dots / Grok Bot 私人幕僚团**——你可以直接找“财务幕僚”顺着上周那张表继续算，也可以让“首席幕僚”叫调研专家查完直接把带溯源的结论递回来，全程没有“建票/结单/写四节 README”的机械感。
- **优点**：既满足“多专职幕僚”心智，又比 `DS-Bot`（44 万行）和本仓 `tickets.db` 轻一个数量级，完全自主可控、好调整。
- **代价**：需要自己写一层薄的“Bot 名册 + 共享只读 `USER.md` / 私有 `MEMORY.md` 边界”管理代码（约 2,000–4,000 行），但远简单于票据引擎。

### Option 4：直接用 `Fei-Craft/DS-Bot` 纯插件版当桌面底座，我们只做薄 D2 垂直伴生插件
- **形态**：不配 IM、不用 Electron/Docker，只把 `ds-bot` 当普通 DSH 插件装进桌面 profile——直接白嫖它的「多 Bot 名册 + 1 Bot = 1 原生会话 + 三层防投毒记忆 + 每 Bot 独立 Playwright 浏览器禁支付 + 审批卡 + `dsh-bot-toggle` 切回经典界面」。
- **我们自己只写什么**：把本仓剥离成 1–2 个极薄的 D2 伴生插件（像库里的 `dsh-bot-board` / `dsh-reflex`），只承载**高管领域技能包 + 算术/引用确定性核验门禁 + 行号溯源阅读器**。
- **味儿像什么**：直接站在目前 DSH 个人 Agent 赛道最高星/最高下载的现成工作台上做“高管专业版外挂”。
- **优点**：桌面多 Bot + 独立浏览器 + 记忆立刻可用，研发投入最小；将来想开 IM 时零重写。
- **代价（与本轮诉求的硬张力）**：**违反“简单、容易调整”**。`DS-Bot` 本体 44 万行纯 JS、72 个宿主模块、强钉 `0.2.2-rc.5`、禁用原生 `ui-settings-general` 并改写 `web.searchProvider`，它不是“简单插件”，一旦交互习惯或企业安全策略与它冲突，你几乎无法微调其内部行为。

### Option 5：本仓原地“减法手术”（把 `superagent` 退居二线，保资产渐进纠偏）
- **形态**：不动仓库主结构，而是做四刀减法与补位：
  1. **给 `assistant_desk` 退居二线**：日常对话、轻研究、日程提醒全在主对话直接跑（挂上原生 `tool-schedule` + `browser-use`），只在用户明确要“出一份正式交付包”时才触发 `tickets.db`；
  2. **清场死代码与过重外壳**：删掉 `operating-ledger`（1,112 行）与内嵌 `viki` 耦合；评估恢复原生 `ui-sidebar`，去掉最沉重的自绘侧栏与双套导航；
  3. **记忆减负**：把四室 6 工具收口为“首读冻结 + 增量注入 + 夜间/按需整理”，减少白天模型工具噪音；
  4. **补齐桌面行动面与出站护栏**：接入原生 `browser-use` + `credentials` 引用代理 + 写/外发硬确认门。
- **优点**：现有 77 项门禁、测试与代码资产损耗最小，风险最平滑。
- **代价**：仓库仍背着 `superagent-core` 与 `tickets.db` 的历史重量，调起来依然比 Option 1/2/3 笨重，容易陷入“既像工单系统又像个人助理”的半调子状态。

---

## 三、一屏横向对比（按你的两个约束打分）

| Option | 核心底座 | 简单 / 易调整程度 | 桌面 Personal Agent 味儿 | 复用本仓最值钱资产（核验/溯源/技能） | 未来接 IM 的演进难度 | 一句话结论 |
|---|---|---|---|---|---|---|
| **Option 1：极简原生核** | DSH 原生壳 + `tool-schedule` + 极薄记忆 | ★★★★★（最轻） | ★★★★（单主脑极顺滑） | ★★★★★ | ★★★★（干净，未来挂薄桥即可） | **最快找回“个人助理味儿”的最小切口** |
| **Option 2：模块化桌面拼装** | Option 1 + 承诺看板 + `browser-use` / `computer-use` / `deepread` | ★★★★☆（每块独立可换） | ★★★★★（有记性、有日程、真有手眼） | ★★★★★ | ★★★★ | **最务实的“桌面上先把事真正做通”方案** |
| **Option 3：轻量桌面多 Bot** | 原生 `continuable subagent` + 磁盘 JSON 名册 + 核验 | ★★★☆☆（中等薄自研） | ★★★★★（真·私人幕僚团） | ★★★★★ | ★★★☆ | **最适合坚持“多专职幕僚”心智且拒绝工单重壳** |
| **Option 4：`DS-Bot` 插件底座 + D2 伴生** | `Fei-Craft/DS-Bot`（44 万行） | ★☆☆☆☆（重、难改内部） | ★★★★☆（现成成熟） | ★★★☆（受限于宿主契约） | ★★★★★（自带 8 渠道） | **省事但最不符合“简单易调”，适合先装来试用找体感** |
| **Option 5：本仓原地减法** | 保留 `superagent` 退居二线 + 删旧面 | ★★☆☆☆（历史包袱重） | ★★★☆☆（容易半调子） | ★★★★★ | ★★★☆ | **沉没成本最舍不得放时的折中路，不推荐作首选** |

---

## 四、务实建议：先做一次 1 天低成本“桌面体感实验”，再定终局架构

与其在纸面上直接二选一拍脑袋大重构，利用 DSH 原生 profile 隔离（**零改动当前主代码**），可以先用一天做个极便宜的体感对照：

1. **先把 `Option 1 + 2` 的核心积木在干净的实验 profile 里拼一遍真跑起来**：
   - DSH 原生 Web 壳 + 我们的 `assistant` 人设与职业技能 + 原生 `dsh-tool-schedule` + 原生 `browser-use`（Playwright/CDP）+ 极薄记忆（对比 `dsh-engramory` 风格 vs 我们瘦身记忆）+ 可选 `dsh-yolo` / `@anionex/dsh-computer-use`；
   - 用 3 个你真实的日常高管桌面任务跑一遍（例如：① 晨间梳理待办与随口记一条下周承诺并定提醒；② 打开网页/本地材料做一次深度调研并核验数字；③ 隔天回来接着上周话题继续推进）；
2. **顺手在隔离 profile 里体验一次 `dsh-bot-mode` 或 `DS-Bot` 纯插件模式**：不是为了直接绑死它，而是亲手摸 15 分钟，立刻能回答一个最关键的产品口味问题——**你在桌面上到底更想要「1 个极聪明、能调分身、带桌面手眼和日程的贴身总管（Option 1/2）」，还是「左侧一排 3–4 个长期具名联系人幕僚（Option 3）」？**
3. **体感拍板后再动仓内代码**：
   - 如果选 **“1 个贴身总管 + 桌面手眼与承诺闭环”** → 走 **Option 2**（大幅瘦身本仓，剥离 `superagent` 重壳或降成可选交付子包，保留核心技能 + 算术/引用核验 + 溯源阅读器）；
   - 如果选 **“左侧一排长期具名幕僚”** → 走 **Option 3**（用原生 `continuable subagent` 替换 `tickets.db` 短命 Worker，保留 4 角色 + 核验 + 溯源）。
