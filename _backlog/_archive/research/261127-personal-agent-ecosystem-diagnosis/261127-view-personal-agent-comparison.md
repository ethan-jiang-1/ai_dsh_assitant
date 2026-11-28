---
topic: personal-agent-ecosystem-diagnosis
intent: 对照 DSH 生态 view_personal_agent 12 卡与本仓现状，诊断以 dsh-superagent 底座做企业内/高管 Personal Agent 的结构错位并提炼借鉴与路线分叉
---

# 生态对照与根因诊断：为什么用 `dsh-superagent` 做企业/高管 Personal Agent “味儿不对”

> **定案对齐说明（2026-11-27）**：本文为本轮研究的**第一阶段根因诊断过程记录**（保留原始生态对照与问题定位）。最终定案已收束至研究题 [README.md](README.md)（`status: 已定性`）与大手术总计划卡 [261127-v2-cabinet-epoch-cutover-plan.md](../../settled_issues/261127-v2-cabinet-epoch-cutover-plan.md)：彻底弃用 `dsh-superagent` 与 `openviking`，桌面先行采用 **`Option 5 + 3`**，并在当前仓执行 **仓库治理路线 B（同仓打 Tag 封存 V1 → 一次性硬清场与门禁瘦身 → 重立 V2 骨架）**；*注：本文 §五 中的早期“路线 A/B/C”为当时尚未清退 `dsh-superagent` 时的初版方向推演，与最终定案里的“仓库治理路线 B”不是同一编号概念，已由后续定案取代*。权威口径以 [261127-option-5-3-cabinet-blueprint.md](261127-option-5-3-cabinet-blueprint.md)、[261127-lightweight-plugins-borrow-catalog.md](261127-lightweight-plugins-borrow-catalog.md) 与 [261127-v2-epoch-cutover-governance.md](261127-v2-epoch-cutover-governance.md) 为准。
>
> 调研日期：2026-11-27
> 一手对照语料：外部生态摘要仓 `awesome-dsh-plugin/_digested/view_personal_agent/` 全部 12 张卡（9 张 DSH ★★★ 源码卡 + 3 张外部开源标杆 ★★ 参考卡，基线 `2026-11-27`）与兄弟专题 `awesome-dsh-plugin/_digested/view_proactive_agent/README.md`；以及本仓架构与历史合同（[docs/architecture.md](../../../../docs/architecture.md)、[docs/decisions.md](../../../../docs/decisions.md)、已退役 V1 `docs/contracts/ticket-runtime.md` 与 `docs/contracts/client-ui.md`）。

## 一、核心诊断：一句话说清“味儿不对”在哪

**我们拿了 `Proactive Agent`（工程工单派活系统）的骨架，去套 `Personal Agent`（个人/高管数字代理人）的皮。**

`view_personal_agent` 与 `view_proactive_agent` 在总览里直接点破了这两类系统的本质分野——而本仓（D24–D37）恰恰落在了两者错位拼装的夹缝里：

| 对比轴 | 真 Personal Agent（`view_personal_agent`） | Proactive Agent（`dsh-superagent` 范式） | 本仓 `dsh-smart-assistant` 现状 |
|---|---|---|---|
| **状态中心** | **人**：纵向个人记忆 + 持久设备/浏览器登录态 + 长期活着的多 Bot 名册 | **工单**：`Source → Policy/Mandate → Ticket → Ephemeral Worktree → Report` | **外壳像前者，内核是后者**：UI 展示 4 席团队，底层是 `tickets.db` + 用完即焚无态 `assistant-worker` + `<workspace>/deliverables/` 交付包 |
| **核心问题** | 24/7 常驻数字代理人如何跨设备/IM/App 安全地替**我**持续处理工作与生活？ | 外部谁有资格发起工单、凭什么 Mandate 放行、在哪隔离跑、干完回哪条线程？ | 试图把「高管随时委托与连续合作」硬塞进「派单 → 后台跑完写四节 README → 门禁核验 → Outbox 交卷 → 锁死结单」 |
| **安全主轴** | **出站防越权**：防私密记忆外泄（IFC）、凭据对 LLM 不可见（盲填）、防网页/邮件间接注入诱发外发/删除/支付、说话人分级围栏 | **入站准入与工单隔离**：Source 白名单、accept mode、Mandate 不可变、结单即锁 | 投入重兵在 **入站准入 + 8 层结单锁死 + 交付质量门禁**；对 **IFC 私密信息流、凭据盲填、跨渠道出站防注入** 仍偏薄 |
| **主交互场** | **人在哪，Agent 在哪**：IM（微信/飞书/企微/钉钉/QQ）+ 手机随身 + 桌面/Web 审阅与人机接管 | 外部事件源进工单，看板/原线程收报告 | 高度重度投入 **本地 DSH Web 魔改**（Stay-in-One 单主线、接管侧栏、滑层阅读器、Dots 工位），缺少 IM/移动高频触达与真实软件行动面 |

---

## 二、六个具体的“拧巴点”（结构错位拆解）

### 1. 「一次性外包交卷」取代了「长期共事的幕僚关系」
- 本仓的 4 席团队（首席幕僚 / 调研专家 / 决策幕僚 / 数据核验员）在交互上模仿了 Dots / Grok Bot 的团队心智，但底层本质是 **4 份静态 Worker Pack + 短命工单会话**：每次委派新建工单、派生无历史上下文的后台 Worker、要求落盘 `<workspace>/deliverables/<date>-<slug>/README.md`、结单后 `isTicketLive=false` 立即锁死。
- 生态里跑出真实采用的多 Bot 平台（`Fei-Craft/DS-Bot` 9,110★ / 7.5 万月下载、`BotHarness/DeepSeekBot`、`modelflare-ai/AnyModelBot`、`MJ-CJM/DSH-Bot`）的共同抽象是：**1 个 Bot = 1 个长期活着的持久身份（根会话/Orchestrator + 专属记忆 + 专属登录态/技能）**。高管找自己的“财务幕僚”或“战略研究员”，期待的是它记得上周聊到哪、手头顺着旧上下文继续推，而不是每次重新开一张工单交一份固定四节结构的报告。

### 2. 行动面停留在「本地写 Markdown」，缺少企业/高管的「手和眼」
- 本仓后台 Worker 的工具面主要是 `fs` + `shell` + `web` + 只读记忆/知识。它既没有**持久化登录态浏览器**（进不去企业 OA、BI、邮箱、飞书文档、内网系统），也没有**企业应用连接器**（日历、邮件、IM、审批流、文档库），也没有**桌面/手机操控或人机接管**。
- 这使得它实际上更像一个**「本地研究与文档生成流水线」**，而不是能帮企业内个人/高管真实处理日常事务（收发/起草邮件、查日历排会、盯飞书/企微群消息、进内部系统拉数核对、替人追待办）的 Personal Agent。

### 3. 交互全押注在「本地 DSH Web 窗口」，脱离了高管真实的工作动线
- 本仓在 DSH Web 端投入了大量精力做减法与重构（禁 6 处宿主 UI、接管左侧栏、做 Stay-in-One 主对话、滑层行号阅读器、Dots 工位抽屉）。
- 但高管和企业内核心岗位大部分时间并不守在 `localhost` 的 DSH Web 页面里，而在**飞书 / 企微 / 微信 / 钉钉 / 手机端**。在生态样本中：
  - `dsh-roost` 仅 55★ 却有 **22,012** npm 月下载，说明「嵌进日常高频 IM」是极强刚需；
  - `DS-Bot`（8 渠道 IM + 手机 E2EE）、`AnyModelBot`（微信/飞书审批卡片）、`nanoMuse`（跨设备 `@Mac` + 手机端审批定时任务）均把 **IM / 移动端**做成一等入口，把 Web/桌面端定位为「长文审阅 + 配置管理 + 人机接管屏」。

### 4. 安全边界建错了重心，且全生态共有的「DSH 沙箱不拦读」隐患尚未面对
- 我们目前建得很扎实的是：**`SafeBoundaryFs`、8 层父链 `ToolGuard`、结单锁死、`Readiness/Citations/Arithmetic` 确定性核验门禁**。这些解决的是“后台工单不乱写、报告不瞎算”。
- 但企业内 / 高管场景真正一票否决的安全红线，在 12 张卡里反复出现，集中在四处：
  1. **信息流控制（IFC）与多说话人围栏**：高管的私密信息（薪酬、人事、战略、私人安排）绝对不能被群聊、外部 IM 或跨 Bot 协作带出去（参考 `MJ-CJM/DSH-Bot` 三层 IFC + `forgetEpoch`、`dsh-roost` 6 级说话人动态工具剪枝、`DS-Bot` 强制将 `im:`/`api:` 外部消息剔出记忆回顾）。
  2. **凭据盲填（Credential Isolation）**：对接企业邮箱/OA/API/登录态时，密钥与 OAuth Token 绝不能进 LLM 上下文或会话日志（参考 `DeepSeekBot` 的 `ask_secret` + `secret_http`/`secret_cli`、`nanoMuse` 本地回环代理注入、`n8n-io/nod` 盲填 Vault）。
  3. **抗间接提示注入的出站审批**：当 Agent 开始读外部网页、邮件、群消息并具备外发/写入能力时，单靠模型自觉挡不住提示注入（参考 `n8n-io/nod` **上下文隔离 Checker**——评审器绝不看原始网页/邮件正文，只看主人指令 + 结构化动作元数据；`AnyModelBot` 对 `delete`/`send` 全档禁止“总是允许”；`CopilotKit/OpenBot` 区分定时触发与真人触发的 fail-closed CEL 策略网关；`nanoMuse` 的 HMAC-SHA256 审批票据）。
  4. **DSH 原生沙箱“只拦写不拦读”的跨平台硬墙**：`DS-Bot`、`AnyModelBot`、`DeepSeekBot`、`MJ-CJM/DSH-Bot` 四家在源码里全部撞上了同一堵墙——在 macOS / Windows / Docker Landlock 下，Shell 命令无法在 OS 层被禁止读取宿主的密钥、数据库或私密记忆；只有原生 Linux `bwrap`（或独立容器/MicroVM）才能真正补上读围栏。

### 5. 记忆系统偏「管理员人工治理后台」，而非「无感沉淀 + 缓存友好 + 防投毒」
- 本仓的四室（`memory / research / skills / knowledge` + `curate` + `draft→stable` 人审 + 6 个自有工具）设计工整，但偏向让用户维护一个知识治理库；
- 生态已收敛出的 Personal Agent 记忆实践更轻量也更抗实战：
  - **事实文件协议收敛**：`SOUL.md` / `MEMORY.md` / `USER.md`（或跨 Bot 共享 `about-me.json`），可用 Git 版本化回滚（`DeepSeekBot`）；
  - **首读冻结快照保前缀 KV 缓存**（`DS-Bot`、`DeepSeekBot`、`dsh-world`、`dsh-roost`），回合内不改系统提示，改在夜间/离线单次批量整理（Dreaming / Consolidate），白天零额外总结开销；
  - **信任边界内置进记忆管线**：只从主人消息学习，外部来源只读不进长期记忆（`DS-Bot`、`n8n-io/nod`）。

### 6. 缺少「时间节律」与「人机接管」，主动性被压成了被动的 `Pulse` 草稿
- 本仓的 `PulseStore` 已区分 `routine` 与 `ambient`（默认 `observe`），思路是对的，但在缺少外部事件源（邮件/日程/IM/企业系统）与可靠唤醒闭环的情况下，它基本是空转的；
- 生态里 `dsh-world` 的持久闹钟（落盘直到会话日志确认 `messageId`）+ 23:00 夜间自我复盘、`CopilotKit/OpenBot` 的 **Take the wheel 人机同屏接管**（接管期间直接拒绝而非排队 Bot 动作，避免竞态），才是 24/7 常驻代理人的关键体感。

---

## 三、`view_personal_agent` 12 张卡的企业内 / 高管场景分档评估

**结论先行：12 个项目里没有一个是“直接拿来就能给企业内/高管用”的现成品，但它们把 Personal Agent 的每一块拼图都用源码探出了真边界与暗坑。**

### A. 最接近“企业内/高管个人 Agent 底座”的 4 张 DSH 源码卡

| 项目 | 声量 / 许可 | 对企业/高管场景最值得看什么 | 为什么不能直接套用（实测硬伤） |
|---|---|---|---|
| **`Fei-Craft/DS-Bot`** | **9,110★** / npm **75,869/月** / Apache-2.0 | **DSH 生态绝对头部底座**：1 Bot = 1 原生 DSH 会话；8 渠道 IM（含企微/飞书/钉钉/微信）；每 Bot 独立 Playwright 浏览器且**硬拒支付交人**；外部 IM 剔出记忆回顾；手机 E2EE 剥离 `alwaysAllow`；**已长出 7+ 库内 D2 伴生插件环** | Shell 读围栏缺口（词法检查挡不住脚本穿越）；第三方插件未沙箱化；`secrets.json` 默认明文；依赖公网中继 `relay.dsbot.app`；偏个人重度用户，缺企业级严肃交付核验与合规审计 |
| **`modelflare-ai/AnyModelBot`** | **5,006★** / MIT（私有独立宿主） | **产品化与连接器最贴近中国职场**：开箱即用桌面/NAS 安装包；内置飞书/腾讯文档/语雀/高德/Notion/GitHub 等 10 类连接器；微信/飞书 `y 1234` 审批；应用调用分 4 级（`delete`/`send` 全档禁“总是允许”）；原生 Linux `bwrap --tmpfs` 强读围栏 + `/proc` 防自批 | 反客为主内嵌旧版 `dsh@0.2.1-rc.4` 不是 DSH 插件；Bot 互聊/预算/服务端压缩硬锁 Modelflare 商业登录；**默认 CUA 免审批**；macOS/Win 无 `bwrap` 且本地凭据全明文 |
| **`BotHarness/DeepSeekBot`（Tobs）** | **1,076★** / MIT | **凭据代填 + 可审计记忆 + 团队权限最全**：每 Bot 独立 Git 记忆仓（可 diff 回滚）+ 首读冻结保缓存；`ask_secret` + `secret_http`/`secret_cli` 对 LLM 不可见凭据代填；Team 20 项 RBAC；Orchestrator + 并发 Assignment 架构 | 过于沉重（85 万行代码、44 个 RC 依赖、5 份 pnpm patch、199 个单向不可逆 SQLite 迁移）；非 Linux 下 Team/凭据 OS 隔离退化；默认开启遥测并依赖作者外部域名 |
| **`MJ-CJM/DSH-Bot`（`dsh-botgroup`）** | **100★** / npm 1,854/月 / MIT | **全生态安全工程含金量最高**：三层信息流控制（会话污点追踪 + 内存一次性 `OnceGrant` + 群外发纯文本人工审核防 Markdown 隐写）+ `forgetEpoch` 强遗忘 + 零模型群根防提示注入 + TLA+ 形式化验证；诚实 fail-closed | 极度封闭：硬拦所有未审计外部 MCP 与 `run_code`；14 条 peer 严格钉死 `rc.2`；无 IM 渠道、无独立浏览器、两项核心能力处于硬关闭态 |

### B. 外部高星开源标杆 3 卡（补齐企业/高管最缺的控制面与出站安全）

| 项目 | 声量 / 许可 | 对我们最具杠杆的可抄机制 | 边界 |
|---|---|---|---|
| **`n8n-io/nod`** | 4,158★ / **纯 Apache-2.0** | **出站安全金标准**：① 三容器零共享（Workspace 与 Browser 零共享挂载，密钥不出服务端）；② **上下文隔离 Checker**（评审写/外发动作时绝不看网页或邮件原文，彻底切断间接提示注入）；③ 盲填 Vault + 六元组支付绑定；④ 三层费用/预算闸门 | 绑死 Pi runtime，不接 DSH；适合拆架构抄机制 |
| **`CopilotKit/OpenBot`** | 13,733★ / 前端 MIT + 后端镜像专有 | **企业级产品抽象与控制面范本**：① 8 原语信息架构（`Conversations / Routines / Memory / Skills / Apps / Computer / Approvals / Activity`）；② fail-closed CEL 策略网关（**区分定时 Routine 与真人触发**）+ 先写不可篡改审计再执行；③ **Take the wheel 人机接管**（接管期拒绝而非排队 Bot 动作）；④ Teach-a-Bot 录屏建技能 | 核心服务端镜像闭源带心跳，不能分叉复用，只借设计 |
| **`milind-soni/OpenMausBot`** | **28,403★** / Apache-2.0（含专有 `enterprise/`） | ① **Playbook 白名单安全导入**（导入团队预设绝不带入模型/审批档/凭据/激活定时任务）；② Per-Turn `bwrap` 沙箱；③ 只读费用 Sentinel；④ 原生 `customAcp` 零代码挂 DSH 为引擎 | 独立 Electron 全栈应用；个人 Bot 默认 `Full access` |

### C. 其余 5 张 DSH 源码卡（单点机制可借，整体不对口企业/高管主场景）

| 项目 | 声量 / 许可 | 可单点借鉴的机制 | 不对口企业/高管主场景的原因 |
|---|---|---|---|
| **`dsh-roost`** | 55★ / **22,012 月下载** / AGPL-3.0 | 6 级说话人动态工具剪枝（绕开 DSH `tools.restrict` 未知工具抛错坑）；零外部 DB 夜间单次整理三层记忆；工具内二次验 `caller()` | 绑死 QQ 开放平台 + 独立外部内核 + 1.8 万行单文件 + AGPL 强传染 + 群 `confirmGate` 未验回复者 |
| **`nanoMuse`** | 3,740★ / GPL-3.0 | **HMAC-SHA256 绑定参数的审批票据**（彻底防 LLM 伪造 `confirmed: true`）；**本地回环代理出站注入 MCP OAuth/API Key**（会话日志零明文） | **中继非 E2EE 且默认明文云同步**（企业/高管一票否决）；IM 渠道不在桌面 DSH 版里；钉死旧版 `0.2.0-rc.2`；GPL-3.0 |
| **`dsh-Go`** | **33,066★** / APK ~10 万/版 / AGPL-3.0 | 外置原生层 `SafetyGate`（运行在 LLM 之外硬拒金融 App/自身界面/密码框，任务忙时禁止放宽规则）；真 `Noise_IK` E2EE 远控电脑 | 偏个人极客安卓侧载 + 266 份上游补丁债 + 安卓不可关 DAU 遥测心跳 + AGPL；企业高管多用 iOS 且难接受侧载 |
| **`DSH-Android`** | 1,097★ / Apache-2.0 | 静态能力描述保前缀缓存；零 LLM 监听触发器；`FLAG_SECURE` 自动交人；外发随机节流 | 仅安卓侧载 + 默认 `PermissionPreset.Full` 且 `sensitive` 读取未按文档询问 |
| **`dsh-world`** | 454★ / 顶层 MIT（**内置微信引擎非商用许可**） | 持久闹钟落盘直到日志出现 `messageId`；无工具压缩；UAC 不落盘 + 双按 `Esc` 急停 | 强绑 Windows；微信靠 DLL 注入且子模块明确禁商用；无说话人隔离与本地路由鉴权 |

---

## 四、本仓的真实家底：别把真优势也倒掉了

在反思“味儿不对”的同时，对照这 12 张卡也能看清我们自己手里的**三张稀缺牌**——这些恰恰是上述 12 个项目普遍没做深、但企业内/高管真正在意的东西：

1. **严肃决策交付的确定性核验闭环**：`Readiness / Citations / Memo / Arithmetic` 宿主确定性门禁 + 双栏行号溯源阅读器（`SourceLinkedReader`）。生态 12 张卡全在卷“多 Bot 聊天、IM 接入、操控浏览器/手机”，几乎没有一家为“高管拿去开会的数字不能算错、结论能点回原始证据行”建立确定性护栏。
2. **彻底的本地主权与企业合规洁净度**：零遥测、零云端明文同步、零强传染许可（AGPL/GPL）、零非商用引擎暗坑、零 `vendor/dsh` 魔改补丁债。
3. **干净的 DSH Bundle 工程纪律**：严格遵循 DSH 原生组合与门禁测试，可升级性远好于钉死旧 RC 或背负上百份 diff 的项目。

---

## 五、三条战略演进路线（供拍板，不构成实施授权）

基于以上诊断，后续不应在“继续精细打磨 DSH Web 壳 + 往 `tickets.db` 塞更多功能”的惯性里滑行，而应先在三条根本路线上做出取舍：

### 路线 A：大方承认并极致化「Super-Agent 驱动的高管研究与决策幕僚」（收窄定位，不再硬扮通用 Personal Agent）
- **定位**：不做 24/7 生活/全能 Personal Agent，明确就是**「企业/高管的严肃研究与决策交付中枢」**——让 `dsh-superagent` 回到它最擅长的工单与交付主场。
- **补什么**：补齐 **企业级多源入站**（飞书/企微/邮件进工单、结果回原对话）+ **企业内部只读数据连接器/凭据代理** + 保持我们的确定性核验与溯源阅读器王牌。
- **舍什么**：不强行假装“4 个长期活着的 Bot 联系人”，不再把本地 DSH Web 做成仿 Dots 社交工作台。
- **适合前提**：如果核心价值就是“帮高管/核心岗位把复杂调研、测算、备忘录做得极准、可溯源、可追责”。

### 路线 B：真正转向「企业内 / 高管 Personal Agent」架构，把 `dsh-superagent` 降级为后台重活引擎之一
- **定位**：状态中心从 `Ticket` 切回 **「人 + 长期专职幕僚 + 真实工作渠道与系统」**。
- **怎么重构**：
  1. **前景与关系层**：从“单主线派临时工单”转向 **长期持久化身份（个人主助理 + 可选长期专职 Bot）**，记忆采用「首读冻结快照 + 夜间批量整理 + 外部来源防投毒」；
  2. **触达与行动面**：把 **飞书/企微（或团队真实主 IM）** 抬升为一等交互与审批入口；补上 **凭据盲填/代理注入** 与 **企业连接器 / 托管持久化浏览器（含人机接管）**；
  3. **安全底座重排**：引入 **IFC 私密信息流边界**（私聊/高管机密不可流入群聊或外部）、**上下文隔离的出站审批门禁**（写/发/删硬锁），并正视 Linux `bwrap`/容器级读围栏；
  4. **`dsh-superagent` 归位**：不再绑架所有交互，只作为“高管明确要求做一份深度调研/核算交付包”时调用的**重活交付流水线**。
- **适合前提**：如果目标真的是“高管每天从早到晚离不开的数字副手”。

### 路线 C：拥抱 `DS-Bot`（或 ACP/MCP 协议）生态，不重复造 Personal Agent 底座，只做「企业/高管垂直层」
- **观察**：`Fei-Craft/DS-Bot`（Apache-2.0，9,110★ / 7.5 万月下载）在 DSH 生态内已经跑通多 Bot + 8 渠道 IM + 浏览器 + 手机 E2EE，并已形成真实的 D2 伴生插件环。
- **做法**：评估将本仓的独门优势——**确定性交付核验（Worker Pack + Readiness/Arithmetic 门禁）、行号溯源阅读器、企业级 IFC/盲填合规层**——作为 `DS-Bot` 的 D2 伴生扩展（或兼容其运行契约的企业发行版），把通用多 Bot / IM / 手机 / 浏览器底座交给开源社区主干维护。
- **风险**：需要评估 `DS-Bot` 自身的架构稳定度（7 周冲到 0.4.0、44 万行纯 JS、安全读围栏尚未闭环）与上游耦合风险。
