---
topic: clean-slate-long-term-options
intent: 彻底复盘 vendor/thirdparty 双选型与本仓演进跑偏根因，回到 P1-P3/O1-O6 初心，按三条正交架构轴展开不破不立的长远 Option 与资产留存清单
---

# 不破不立、从长远看：`vendor/thirdparty` 双选型彻底复盘与重立架构 Option

> **定案对齐说明（2026-11-27）**：本文为**第三阶段不破不立长远 Option 比选记录**（保留被淘汰的 Option 1 / 2 / 4 供后续 V1 复盘 note 留负知识）。最终拍板胜出方案为 **`Option 5 + 3`**，仓库治理拍板 **路线 B（同仓打 Tag 封存 V1 + 一次性硬切代）**；文中早期标为“待源码审计”的 `dsh-bot-mode`（子代理且冒用官方命名空间）、`dsh-yolo`（31k 行）、`dsh-personal-workbench`（114k 行）均已在终审中否决装包（仅按需抽取纯思路）。最终定案见 [README.md](README.md)、三份定案规格与总计划卡 [261127-v2-cabinet-epoch-cutover-plan.md](../../settled_issues/261127-v2-cabinet-epoch-cutover-plan.md)。
>
> 调研日期：2026-11-27
> 决策前提：**产品尚未发行，不将就、不背沉没成本、不短视**；先把**桌面端企业/高管 Personal Agent** 真正做对做通（IM 留待桌面跑通后接入），坚持**薄而可调、顺应 DSH 演进、不向错位重底座妥协**。

---

## 一、追本溯源：我们最初想做什么，又是怎么被两个 `vendor/thirdparty` 选型带偏的？

回头重读本仓根 [`README.md`](../../../README.md) 里的初心判据（`P1–P3` / `O1–O6`）：
- **P1（出厂可用基座）**：面对经营/管理难题，能拆解并给出可执行行动计划；
- **P2（跟人做几件事就学得进去）**：做 3 件同类事后，第 4 件不用再交代，按本人的标准、口径与模板做，且说得清出处；
- **P3（学到的东西管得住）**：人能看、能改、能删，学错了能被发现；
- **O1–O6（企业落地底线）**：拆得对说得清出处、办得成、知道自己不知道、越用越像本人、一条命令在企业机装好、数据不出企业边界且对外动作需本人过目。

再看我们当前 `vendor/thirdparty/` 里**仅有的两个外部钉存物**，恰恰把这两个核心地基全选偏了：

### 1. 选错一：`vendor/thirdparty/openviking/`（记忆底座选错）
- **当时动因**：9 月底觉得纯自建记忆“无感”，看中 OpenViking 42k★（主项目背书）的语义抽取与检索。
- **真实后果（一手证据见 `notes/implemented/2026-09-29-openviking-adoption-rfc.md`）**：
  - **部署与合规负担极重**：要装并维护独立 Python `openviking` server（AGPL-3.0）+ 云端 VLM/Embedding（还挑模型、需显式 `OPENVIKING_CLOUD_ACK`），单次抽取耗时 **10–19 分钟**且失败不回滚，直接背离 `O5`（一条命令装企业机）与 `O6`（纯本地边界）；
  - **治理侵略性逼出一圈防御代码**：OpenViking 插件无条件挂 `mcp__openviking__*` 写工具和同名技能，迫使本仓专门写 `ov-shield` 遮蔽盾、`tool-recall` 包装、`viki` HTTP 路由、`viki-panel.ts`（364 行）与 `ov-doctor` CLI；
  - **没打中 Personal Agent 记忆的真命题**：企业/高管记忆最要命的是 **① 零外部服务、人类可直接打开编辑/Git 回滚；② KV 前缀缓存友好（首读冻结 / `role: "user"` 增量注入）；③ 信息流与信任边界（高管机密不可外泄、外部消息不投毒）**。同时本仓自建的四室 + 6 工具（`assistant_memory/recall/research/knowledge/reflect/desk`）也越滚越像“知识库管理员后台”，而非无感默契的个人脑。

### 2. 选错二：`vendor/thirdparty/dsh-superagent/`（执行与协作底座选错）
- **当时动因**：11 月底复盘单会话过载后，想借官方 24k★ 原型实现“前台秒回 + 后台异步干活”。
- **真实后果**：
  - **范式基因完全错位**：`dsh-superagent` 属于 `view_proactive_agent`（面向 GitHub/Webhook/外部多源的工程工单流水线：`Source → Policy/Mandate → Ticket → Ephemeral Worktree → Report`），状态中心是**用完即焚的工单**，安全重心是**入站准入**；
  - **反客为主绑架了全部体验与代码量**：因为上游 `private: true` 不发 npm、生态零统一接口，我们只吃其纯状态机核，却被迫自建 6 表 `tickets.db` 运行时（`EffectsQueue / PersistentOutbox / WorkerSlots / DeliveryTracker / PulseStore / DeliverableExecutor / assistant-worker`）；随后为了遮掩这股“提单→外包交四节 README→结单锁死”的工单味，又整行禁用 DSH 原生 `ui-sidebar`，手写了近 4,000 行前端外壳（`product-sidebar.ts` 843 行、`home/container.ts` 979 行、`ambient-team-chrome.ts` 574 行、`outbox-chat-node.ts` 395 行、`mission-capsule.ts` 418 行）。

**一句话诊断**：
本仓 35,404 行代码里，有极高比例花在了**“驯服两个基因错配的重型第三方选型 + 给错位底座画外壳妆”**上；真正决定高管用 30 天后离不离开的核心能力（顺手的个人脑、主动节律、桌面的真实手眼、出站安全围栏）反而被挤到了边缘。

---

## 二、残酷但清醒的生态盘点：哪些该吃 DSH 原生、哪些社区可借、什么才是我们的真护城河？

把 `vendor/dsh` 源码 + `awesome-dsh-plugin` 13,136 条目录（58 张深度卡 + `_leverage/` 226 篇）全部摊平后，可以得出三条**1–2 年内不会被推翻的判断**：

### 判断 1：全生态没有“拿来就能用”的企业/高管 Personal Agent 现成底座
- **`Fei-Craft/DS-Bot`**（9.1k★ / 7.5 万月下载，Apache-2.0）：虽然是 DSH 个人 Agent 赛道唯一形成 D2 伴生环的根，但本体是 **44 万行纯 JS + 72 宿主模块**的巨型平台（禁用原生 `ui-settings-general`、改写 `web.searchProvider`、存在 Shell 读围栏缺口、第三方插件未沙箱化、`secrets.json` 默认明文），属于重底座而非“简单易调的插件”。
- **`BotHarness/DeepSeekBot`**（85 万行、199 不可逆迁移、带遥测）、**`AnyModelBot`**（独立宿主非插件、核心协作硬锁商业登录、默认 CUA 免审批）、**`MJ-CJM/DSH-Bot`**（三层 IFC 很硬，但 6.4 万行且硬拦所有外部 MCP 与 `run_code`、钉死 `rc.2`）、**`nanoMuse`**（非 E2EE 明文云同步）、**`dsh-world`**（绑 Windows + 非商用微信引擎）、**`dsh-Go`/`dsh-roost`**（AGPL + 手机侧载/绑 QQ）——**没有一个能直接承接企业高管桌面场景**。

### 判断 2：我们之前跳过了一整座 `vendor/dsh` 原生自带的“桌面个人助理金矿”
核验本仓钉住的 `vendor/dsh/packages/` 真实源码与 README 后发现，桌面个人 Agent 的一大半通用基础设施，**DSH 官方已经原生具备或正在实验孵化**：

| 桌面刚需能力 | `vendor/dsh` 原生已有包（零第三方依赖） | 社区极简高含金量参照（轻、MIT/Apache-2.0） |
|---|---|---|
| **定时唤醒与时间节律** | `@deepseek-ai/dsh-schedule` + `@deepseek-ai/dsh-tool-schedule`（持久化定时任务，到期直接 follow-up 唤醒原会话；本仓 `preset-assistant` 居然一直没挂） | `MYCF711/dsh-session-superagent` 证明“默认 `inline` 唤醒当前会话”比完整 Ticket 引擎轻 10 倍 |
| **浏览器手眼（OA/BI/邮件网页/内部系统）** | `@deepseek-ai/dsh-browser-use` + `@deepseek-ai/dsh-experimental-browser-use-playwright-mcp` / `chrome-devtools-mcp`（支持 `launch` 独立实例，**也支持 `attach` 接入用户已有带登录态的 Chrome**） | `DS-Bot` 的浏览器硬拒 `payment` 交人；`CopilotKit/OpenBot` 的“Take the wheel”人机接管 |
| **Office / PDF 办公文档（高管高频刚需）** | `@deepseek-ai/dsh-office-to-pdf`（LibreOffice kit）+ `@deepseek-ai/dsh-skill-office` + 原生右栏 `client-ui-sidebar-documentpreview` | `dsh-deepread`（5k 行，长 PDF/文章分段提炼并原生托管进 `ctx.jobs`） |
| **语音输入（高管桌面动口不动手）** | `@deepseek-ai/dsh-experimental-voice-input-bundle`（纯本地 SenseVoice，零云端出网） | — |
| **本机桌面软件操控** | `@deepseek-ai/dsh-computer-use` seam + 实验 `cua-driver` | `@anionex/dsh-computer-use`（仅 1 依赖 `zod`，macOS AX 优先、后台操控不抢鼠标光标、`stateHash` 防误点、182 测试） |
| **多角色 / 持久分身** | 原生 `ctx.subagents`（`spawn`/`fork` continuable subagent）+ 官方实验 `@deepseek-ai/dsh-experimental-agent-team`（Lead + 具名持久 teammate + inbox 直接消息 + CAS 任务板，**全落原生会话日志、零 SQLite、KV Cache 友好**） | `zenghaili0901/dsh-bot-mode`（1 具名 Bot = 1 持久 continuable subagent，待源码审计）；`NanmiCoder/dsh-agent-teams`（3.1k★，但追 4 代私有 symbol 维护贵） |
| **本地记忆（替换 OpenViking）** | `session-query-sqlite`（翻原始会话证据）+ `agent-instructions` | `dsh-engramory`（0 依赖、0 工具、纯 Markdown + `MEMORY.md` 索引上限 `tools.guard` 硬拒 + `role: "user"` 增量注入保 KV 缓存）；`dsh-memento`（0 runtime dep、5.5k 行 SQLite + `ctx.memory` + 写审批 + 按会话冻结快照） |
| **凭据引用与问人授权** | `@deepseek-ai/dsh-credentials` + `credentials-local` + `authorization` | `nanoMuse` 本地回环代理注入 OAuth；`DeepSeekBot` `secret_http`/`secret_cli`；`n8n-io/nod` 盲填 Vault |
| **交互式展示 / 承诺追踪** | 原生 `tool-present` + `tool-todo` | `@changfenhuang/dsh-genui`（按需 Skill 渲染交互卡片/图表）；`hanshanyike/dsh-yolo` / `Dely0/dsh-personal-workbench`（承诺与日历任务看板，待源码审计） |

### 判断 3：1–2 年后不会贬值、真正属于我们的「不可替代护城河」只有三样
未来 12–24 个月，聊天气泡、侧栏、通用记忆、浏览器、语音、通用 subagent 全部会被 DSH 上游和社区卷平；真正**上游通用 Coding Harness 永远不会替企业/高管做深、而我们手里已握有半张牌的护城河**是：

1. **「懂高管、越用越像本人、学得住也管得住」的个人认知与方法论体系（P1–P3 / O4）**：极简可读、可审计、保 KV 缓存的个人脑（`SOUL / USER / MEMORY` + 可演进专业技能 + 👎 纠错闭环），不靠重后台治理税；
2. **「拿去开董事会不丢人」的严肃交付确定性护栏（O1–O3）**：算术硬校验 + 引用行号溯源审阅 + “知道自己不知道”红线 + 人手锁死最终拍板权（全网 12 个 `view_personal_agent` 项目里几乎为零的差异化壁垒）；
3. **「企业高管敢把真账号、真业务交给它」的个人级出站安全围栏（O6 + 生态最大蓝海）**：凭据不进 LLM 上下文（代理/盲填）+ 上下文隔离的出站审批门（借鉴 `n8n-io/nod`，审批器不看网页/邮件正文防间接提示注入）+ 隐私信息流边界（IFC）+ 彻底本地主权零遥测。

---

## 三、先解耦三个正交决策轴，再看清 5 条真正的长远 Option

不要把不同层次的决定搅成一锅粥。决定本产品未来 2 年命运的，其实是**三个正交选择**：
1. **与 DSH 的关系**（薄原生 Bundle 不碰外壳 vs 策展 Profile 拼社区插件 vs 零耦合纯核留独立控制面退路）；
2. **桌面交互骨架**（单一贴身首席总管 + 按需原生分身 vs 3–4 个长期具名私人幕僚）；
3. **外部依赖姿态**（清零 `thirdparty` 只借思路 + 吃 DSH 原生 vs 换装极简社区单点插件 vs 站队 `DS-Bot` 大底座）。

按这三条轴组合，收敛出 **5 条真正互斥、各有清晰利弊的战略 Option**：

### Option 1：「彻底清零 `thirdparty` + 回归极简原生单主脑」（最轻盈、最抗升级）
- **破**：彻底移除 `vendor/thirdparty/dsh-superagent`、`vendor/thirdparty/openviking`、`tickets.db`、`operating-ledger`、自绘左侧栏（放还原生 `ui-sidebar`）与 6 工具四室重后台。
- **立（总代码从 3.5 万行砍到 ~5,000–8,000 行）**：
  - **外壳与通用能力 100% 吃 DSH 原生**：原生 Web/Desktop 壳 + 原生 `dsh-tool-schedule`（定时唤醒原会话）+ 原生 `browser-use`（含 `attach` 已有登录态浏览器）+ 原生 `office-to-pdf` / `skill-office` + 原生 `voice-input-bundle` + 原生 `credentials` + 原生 `subagent` / 实验 `agent-team`；
  - **极简本地个人脑（借 `engramory` + `dsh-world` 精华自写 <1,000 行）**：`SOUL.md` + `USER.md` + `MEMORY.md`（索引上限 `tools.guard` 硬拒绝 + `role: "user"` 增量注入保 KV 缓存 + 承诺/待办轻账本 + 夜间/按需整理 + 零外部 DB）；
  - **保留我们的三件护城河**：管理/职业技能库 + 确定性算术/引用核验工具与行号溯源右栏 Tab + 个人级出站安全门（写/删/发分级确认 + 凭据代理引用 + 私密标签）。
- **优缺点**：
  - ✅ 最简单、最容易微调、零第三方供应链债、跟 DSH 宿主升级几乎无摩擦（遵守 `_leverage/leverage-reshape-product` 不改表层外壳铁律）；符合 `_leverage/leverage-agent-collaboration` 第一法则（默认单 Agent，有明确买点才拉原生分身）；
  - ❌ 形态上是“1 个极聪明的贴身首席总管”，缺少“左侧一排多个长期具名幕僚联系人”的直观卖点。

### Option 2：「清零旧 `thirdparty` + 策展 Profile 发行版（精选 2–3 个简单社区插件拼装）」
- **破**：撤掉 `dsh-superagent` 与 `openviking`，也不自己把记忆、承诺看板、桌面操控从零全写一遍。
- **立**：利用 DSH 的 dedicated `assistant` profile 组合能力，按槽位接入**源码审计过、MIT/Apache-2.0、零重外部服务的轻量单点插件**：
  - 记忆槽：`dsh-engramory`（0 依赖 Markdown）或 `dsh-memento`（0 runtime dep SQLite + `ctx.memory` + 写审批）；
  - 承诺/日程槽：原生 `dsh-tool-schedule` +（源码审计通过后）评估 `hanshanyike/dsh-yolo` 或 `Dely0/dsh-personal-workbench`；
  - 桌面手眼槽：原生 `browser-use` + macOS 下可选 `@anionex/dsh-computer-use`（仅 1 依赖 `zod`）+ 可选 `dsh-deepread`；
  - **本仓只写最薄的 20% 差异化包**：高管方法论技能 + 算术/引用核验 + 行号溯源 + 统一出站安全围栏。
- **优缺点**：
  - ✅ 杠杆最高，哪块单点插件社区出了更好的直接替换槽位；
  - ❌ **长远最大软肋在供应链与安全割裂**：多个第三方作者升级节奏不同、peer 钉版容易撞车，且不同插件间无法共享统一的隐私分级（IFC）与凭据边界。

### Option 3：「彻底清零 `thirdparty` + 自研轻量“长期私人幕僚团”」（真·Dots/Grok Bot 企业高管版）
- **破**：同样彻底撤掉 `dsh-superagent` 与 `openviking`，不再用短命工单假装团队。
- **立**：确立“高管在桌面上养着 3–4 个长期活着的专职幕僚（首席幕僚 / 调研专家 / 财务与数据官 / 日程与承诺秘书）”为核心心智：
  - **底层极轻**：不用 SQLite 工单引擎，直接用 DSH 原生 **1 幕僚 = 1 持久会话 / `continuable subagent`**（吸收 `DS-Bot` 的原生会话映射 + `dsh-bot-mode` 的极简设计 + 官方 `experimental-agent-team` 的日志持久化思想）；
  - **记忆与安全**：共享只读 `USER.md`（高管个人画像与标准），各幕僚持有独立工作上下文与窄工具白名单（按角色授予 `browser-use` / `schedule` / 算术核验），跨幕僚传递与对外输出过**轻型 IFC 边界检查**（借鉴 `MJ-CJM/DSH-Bot` 核心思路，但不封死外部工具）；
  - **桌面能力**：同样 100% 复用 DSH 原生 `schedule` / `browser-use` / `office-to-pdf` / `voice-input` + 我们的确定性核验与溯源审阅。
- **优缺点**：
  - ✅ 产品辨识度最高、最贴合企业高管“带班子”心智，且未来接飞书/企微时天然一一映射为专职机器人/群角色；
  - ❌ 比 Option 1 多维护一层薄的“幕僚名册 + 角色切换 + 跨角色记忆隔离”，须严控克制、绝不滑向另一个 40 万行 `DS-Bot`。

### Option 4：「彻底换锚——站队 `Fei-Craft/DS-Bot` 纯插件版，转型为高管 D2 伴生垂直层」
- **破**：承认通用多 Bot + 三层记忆 + 独立浏览器 + 审批 + 未来 8 渠道 IM 底座已经被 `DS-Bot`（9.1k★ / 7.5 万月下载，Apache-2.0）在 DSH 生态跑成事实头部，放弃自建底座。
- **立**：在桌面 profile 装 `ds-bot` 纯插件版（暂不开 IM），把本仓彻底拆薄成 `DS-Bot` 的 D2 伴生插件（类似库内 `dsh-bot-board` / `dsh-reflex`），只交付高管技能包、确定性算术/引用核验、行号溯源与企业合规审计。
- **优缺点**：
  - ✅ 最快获得成熟多 Bot + 独立浏览器桌面体验，将来接 IM 零重写；
  - ❌ **违背“简单易调”与“长远主权”**：`DS-Bot` 是 44 万行纯 JS 巨型底座（侵入宿主设置、Shell 读围栏未闭环、自身还在 7 周高速变动期），产品体验与安全底线受制于上游，极难微调。

### Option 5（长远最优架构纪律）：「零 DSH 耦合纯核 + 极薄 DSH 桌面适配层（短期走 Option 1 或 3，长远无痛可升独立控制面 / BYO-Harness）」
- **为什么长远看必须把这一层想透**：
  - 精读 `view_personal_agent` 12 张卡后，有一堵**所有 DSH 同进程插件都撞上的物理硬墙**：**DSH 原生沙箱只拦写不拦读**（`DS-Bot`、`AnyModelBot`、`DeepSeekBot`、`MJ-CJM/DSH-Bot` 全部在源码里自承 macOS/Windows 下 Shell 读宿主密钥/私密记忆靠 DSH 原生沙箱挡不住）；同时如果产品 1–2 年后真走到企业级商业落地，极可能需要**独立安全控制面**（密钥 Vault + 上下文隔离 Checker + 容器/MicroVM 读隔离 + 通过 ACP/SDK 同时驾驭 DSH / Claude Code / Codex，对标 `n8n-io/nod` + `OpenMausBot`）。
  - 但**今天直接重写一个独立 Electron 宿主（纯独立外壳路线）太重、太慢**，会让你陷入造壳泥潭，拖慢在桌面上把高管真实体验调顺的节奏。
- **Option 5 的解法——用清晰边界同时拿走“当下的快”和“长远的对”**：
  1. **今天立刻做减法**：彻底移除 `vendor/thirdparty/dsh-superagent` 与 `openviking`、`operating-ledger` 和自绘左侧栏，**先在 DSH 原生桌面壳里按 Option 1（单主脑）或 Option 3（轻量幕僚团）把桌面体验做通**；
  2. **从重建第一天起死守“两层物理分离”**：
     - **纯核层（`core/`，100% 零 `@deepseek-ai/*` 依赖，可独立单测与发布）**：
       1. 个人大脑文件协议（`SOUL.md / USER.md / MEMORY.md` + 信任/隐私标签 + 夜间整理）；
       2. 承诺与节律纯域模型；
       3. 确定性交付核验核（算术/引用/Readiness + 行号溯源模型）；
       4. 个人级出站安全策略核（4 级动作分类 + 上下文隔离审批规则 + 凭据引用契约 + IFC 规则）；
       5. 标准化高管方法论技能库（`SKILL.md`）。
     - **DSH 桌面薄适配层（`adapter-dsh/`，严格压在 <2,500 行）**：只做最薄的 Cordis 绑定——挂进 DSH 原生壳、原生 `tool-schedule`、原生 `browser-use`、原生 `office-to-pdf`、原生 `credentials`、原生 `subagent`/`agent-team`，**不重写 `ui-sidebar`、不写私有数据库绑死业务态**。
  3. **未来的双向进退自由**：
     - 桌面做通后，若 DSH 原生演进（桌面端 + 读围栏沙箱 + IM 契约）满足企业需求 → 继续轻装加薄 IM 桥；
     - 若长远需要独立企业桌面、容器/MicroVM 读围栏或多引擎（ACP） → 剥掉 `<2,500` 行 DSH 适配层，把 5 块纯核原封不动装进独立控制面，**核心资产 100% 零返工**。

---

## 四、一屏横向对比与本仓现有资产“破 / 留 / 改”清单

### 1. 五条 Option 对比

| Option | `vendor/thirdparty` 处理 | 桌面调顺速度 | 简单 / 易调整 | 企业安全天花板 | 2 年生命力 | 一句话评价 |
|---|---|---:|---:|---:|---:|---|
| **1. 极简原生核（单主脑）** | 彻底清零两项 | ★★★★★ | ★★★★★ | ★★★☆ | ★★★★ | **最轻快、最快找回“真个人助理味儿”** |
| **2. 社区小插件拼装 Profile** | 清零旧两项，严选 2–3 小插件 | ★★★★☆ | ★★★★☆ | ★★☆☆（跨插件难统一 IFC） | ★★★☆ | **短期省力，但长远吃多作者供应链与安全割裂税** |
| **3. 轻量私人幕僚团（持久多 Bot）** | 彻底清零两项 | ★★★★ | ★★★★ | ★★★★（带角色 IFC） | ★★★★☆ | **产品辨识度最高，最贴“高管带班子”心智** |
| **4. 站队 `DS-Bot` 做 D2 伴生** | 换绑 `DS-Bot`（44 万行） | ★★★★ | ★☆☆☆☆ | ★★★☆ | ★★★☆ | **失去交互与安全主权，违背简单易调** |
| **5. 零耦合纯核 + 极薄 DSH 适配（1/3 起步 → 可升独立控制面）** | 彻底清零两项 | ★★★★★ | ★★★★★ | ★★★★ → ★★★★★ | ★★★★★ | **不短视的最优架构：当下最轻，长远不锁死** |

### 2. 本仓现有 35,404 行代码的“破 / 留 / 改”清单

| 现有资产 | 结论 | 理由 |
|---|---|---|
| `vendor/thirdparty/dsh-superagent/` + `domain/tickets/` + `host/ticket-engine/` + `preset-assistant-worker` | **破（彻底移除）** | 工单基因错配，是“味儿不对”的首要根源；改用 DSH 原生 `continuable subagent` / `agent-team` |
| `vendor/thirdparty/openviking/` + `host/viki/` + `agent/ov-shield/` + `agent/tool-recall/` + `viki-panel.ts` | **破（彻底移除）** | 重外部服务 + 防御债，违背本地主权与一键企业安装 |
| `domain/operating/` + `host/operating-ledger/`（1,112 行） | **破（彻底清零）** | 已退役的历史只读残余 |
| `product-sidebar.ts`（843 行）+ `home/container.ts`（979 行）+ `ambient-team-chrome` + `outbox-chat-node` + `mission-capsule` + 禁 `ui-sidebar` | **破（大幅瘦身，放还原生壳）** | 不再和 DSH 外壳肉搏，只保留极轻的溯源阅读器与个人脑检查页 |
| `domain/home/` 四室 + 6 个 `assistant_*` 工具 | **改（大幅瘦身重构）** | 收口为 `SOUL / USER / MEMORY` + 可选 `skills`；借鉴 `engramory` 改用索引上限守卫 + `role: "user"` 增量注入保 KV 缓存，砍掉工具噪音 |
| `domain/delivery/`（算术/引用/Readiness 确定性核验）+ `SafeBoundaryFs` + `SourceLinkedReader` 溯源模型 | **留（升格为纯核王牌）** | 全生态最稀缺的严肃高管交付壁垒 |
| `presets/assistant/skills/`（16 个职业/管理技能）+ `SOUL.md` + 行为评测思路 | **留（核心灵魂）** | 去掉其中的工单派活话术，继续围绕 P1–P3/O1–O4 打磨 |

---

## 五、不盲目动手：真正拍板前最值钱的 2 个关键判断 + 3 项低成本实证

### 先拍板两个核心问题（答案直接定出 Option 5 的阶段 1 是走 1 还是走 3）
1. **桌面形态口味**：在电脑桌面上，你更想要 **「1 个懂我、会定闹钟、能控浏览器/读 Office、关键活能拉分身并做硬核验的贴身首席总管」（Option 5 + 1）**，还是 **「桌面上长期养着 3–4 个各有专长的具名幕僚联系人」（Option 5 + 3）**？
2. **原生 vs 社区小插件边界**：对于记忆、承诺看板、桌面操控这几块，我们是坚持 **「能吃 DSH 官方原生就吃原生，缺的自己写极简纯核（借 `engramory`/`n8n-io/nod` 思路，绝不装第三方包）」**，还是愿意在 `dsh-engramory` / `@anionex/dsh-computer-use` / `dsh-yolo` 中经过源码审计后直接组合 1–2 个轻量社区包（带入 Option 2 的部分元素）？

### 拍板前只需花 1 天做完的 3 项一手实证（零改动当前主代码）
1. **实测 `vendor/dsh` 原生桌面四件套**：在隔离 dev profile 里直接挂上原生 `dsh-tool-schedule` + `browser-use-playwright-mcp`（测 `attach` 已有 Chrome 登录态）+ `office-to-pdf`/`skill-office` + `voice-input-bundle`（以及视需要测 `experimental-agent-team`），确认它们在当前 pin（或升至 `0.2.2-rc.x`）上的真实稳定度；
2. **源码快审 3 个轻量生态候选**：若考虑 Option 2/3，浅读 `hanshanyike/dsh-yolo`、`Dely0/dsh-personal-workbench`、`zenghaili0901/dsh-bot-mode` 的真实源码与依赖（不凭 YAML 描述下结论），决定“借思路”还是“过准入表装包”；
3. **跑一次干净桌面体感验证**：用 3 个你最真实的高管桌面日常任务（① 随口交办一条下周承诺并定提醒；② 进真实网页或读一份长 PDF/Excel 做经营拆解与数字核验；③ 隔天回来接着上周上下文继续推进）在隔离实验 profile 里真跑一遍——**手感对了，再立 `notes/proposed/` 重建方案正式动刀破立**。
