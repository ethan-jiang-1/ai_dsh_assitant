---
status: 已定性
opened: 2026-11-27
---

# Personal Agent 生态对照、`Option 5 + 3` 定案与 V2 硬切代治理

> 状态：已定性 ｜ 立题：2026-11-27 ｜ 定性：2026-11-27
> 问题：诊断以 `dsh-superagent` + `openviking` 为底座做企业/高管 Personal Agent 的结构错位，确立不破不立的长远架构、生态轻插件借力边界与同仓历史噪声治理策略。
> 历史消费者：[docs/decisions.md](../../../../docs/decisions.md)（V2-D1 切代立项与落实）· [2026-11-28-v2-cabinet-epoch-cutover.md](../../../../notes/implemented/architecture/2026-11-28-v2-cabinet-epoch-cutover.md)
> 产出的卡：[261127-v2-cabinet-epoch-cutover-plan.md](../../settled_issues/261127-v2-cabinet-epoch-cutover-plan.md)
> 归档：2026-11-28（Phase 0–4 全阶段验收完成、收口卡已结案归档且提案已升格至 `notes/implemented/`）
> 结论：彻底弃用 `vendor/thirdparty/dsh-superagent` 与 `vendor/thirdparty/openviking`；从备选路线中拍定桌面先行的 **Option 5 + 3**（零耦合纯核 `cabinet-core/` + 保留外层包名 `packages/dsh-smart-assistant/` 升 `0.2.0` × **规矩硬守、席位可配可复制的原生根会话幕僚团**（默认 4 席高管示范编成）+ 三档物理能力预设拆散致命三要素 + 轻量本地文件脑 + **缺省有货、路径与内容全可调的干净工作台**），核心仅依赖 `vendor/dsh`（`0.2.1-rc.5`）发布闭包内置原生插件、零第三方包（内化 B1–B15 源码模式），实验性官方扩展与社区轻外挂全部按需独立加装；仓库治理坚定走 **路线 B（同仓打 Tag 封存 V1 → 一次性硬清场与构建/门禁瘦身 → 无菌 HEAD 重立 V2 骨架）**。
> 审查：agent — 已对照 `vendor/dsh` `0.2.1-rc.5` 真实源码、`awesome-dsh-plugin` ★★★ 源码卡/杠杆卡、34 个生态仓实测代码树、全仓 13.6 万行噪声盘点与两轮独立源码级复核校准，并已完整吸纳用户对 Q1/Q2/Q3 的最终拍板；全目录与总计划卡口径一致无冲突。

## 最终定案摘要（单一权威口径）

1. **破旧定论**：`vendor/thirdparty/dsh-superagent`（工程工单派活范式）与 `vendor/thirdparty/openviking`（重型外置 Python 记忆服务）与企业/高管桌面 Personal Agent 基因错位，正式退场，不再迁就。
2. **胜出架构定论（从阶段三长远 5 条路线中选定 `Option 5 + 3`，桌面先行，暂不碰 IM；Q1–Q3 已由用户拍板）**：
   - **Q1 物理分层（已拍定）**：零 `@deepseek-ai/*` 依赖纯核 `cabinet-core/`（`private: true` workspace 包，护住未来接 IM 或升独立控制面的无损退路）+ **保留外层包名 `packages/dsh-smart-assistant/` 不变**（升 `0.2.0`，构建期由 Node `tsdown@^0.22.2` `deps.alwaysBundle` 自闭内联 `cabinet-core`，`typecheck` 改纯 `--noEmit` 不污染 `lib/`，Host 拆为通用 `cabinet-host` + Web 专有 `cabinet-roster` 保活 Headless，放还原生 `ui-sidebar`，自研核心控制在 ~2,500–3,500 行、前端 `<1,000` 行）；
   - **Q2 运行拓扑与席位抽象（已拍定）**：**固定规矩由代码硬守，具体席位由声明配置驱动**——首期提供开箱即用的 **4 席高管示范编成**（首席幕僚 / 机要秘书 / 调研与情报官 / 财务与数据官），但运行代码**零席位名/席位数硬编码**；任意用户可零代码改名、调整、复制/克隆或增删席位（安全克隆自动剥离私有记忆、凭据、旧 `sessionId` 与活跃日程）。**1 席 = 1 原生 DSH 根会话**（绝不用 Subagent），长会话走 **6 步幂等轮转协议**（先 `workspaceRegistry.create` 拿 `workspaceId` 建会话并 `rename` 锁席位名，迁日程做 camel→snake 与防 `not_future` 夹逼）；跨席协作由声明 `canDispatch: true` 的席位发起单跳请托 `cabinet_ask`（`dispatchId` 回执、经 `'session/event'` 遇 `approval/asked` 或 `ask_user_question` 即刻解绑防死锁、不抢用户焦点）；
   - **Q3 干净默认目录与可调工作区拓扑（已拍定）**：采用**「缺省有货、全程可调的拓扑 α」**——首次启动自动在 `<cabinetHome>/`（默认 `<dshHome>/cabinet/`）与干净工作台 `<deskDir>/`（默认 `<cabinetHome>/desk/`，无工程 `AGENTS.md` 免疫 BUG-003）种子初始化示范名册与起步目录（绝不覆盖用户已有文件）；用户既可在配置（`dataDir`/`deskDir`）也可在 Cabinet 面板调用宿主 `ctx.uiWorkspace.pickDirectory()`（远端 `browse` 降级 `listDirectory` + 手填框）随时更换干净工作台路径（运行中变更自动走安全校验 + 6 步幂等轮转无损迁日程，若指向含工程 `AGENTS.md`/`.git` 目录则温和提醒），并按席位显式授权外部业务文件夹；产品包默认禁用 4 个内置编程预设（`standard`/`ptc`/`minimal`/`cordis`）与全局 `tool-working-directory` 防误选或 `cd` 绕过三档隔离；
   - **安全架构**：三档物理能力预设（`cabinet-general` / `cabinet-external` / `cabinet-sealed`）首先靠各预设 `plugins:` 物理不挂载拆散**致命三要素**（`external` 无 `bash`/无 `tool-session-query`，靠只读 `read_document` 精读研报；`sealed` 无 `web`/浏览器且默认不挂通用 `bash`，以无网 `cabinet_calc` 或 Linux/macOS OS 断网沙箱隔离），再在 Host 层统一挂纯同步共享 `checkHardGuard`（`'tools/pre-execute'` 最前端 + `ctx.tools.guard` 双防线，`realpathSync` + 会话 `cwd` 缓存，全覆盖 `read`/`read_image`/`write`/`edit`/`glob`/`grep`/`working_directory`/`present`/`verify_deliverable`/`read_document`/`cabinet_calc`/`mcp__*`，硬拒凭据、`external` 越权读 `<dshHome>/sessions/`/机密目录及 `file://` URL，且沿 `parentSession` 覆盖子代理）+ `'tools/pre-execute'` 本地化审批 + `'tools/post-execute'` 本轮写预算提醒与即刻纠偏；全部安全法则按席位声明属性生效，绝不写死席位名。
3. **生态复用与借力定论（三层账本）**：
   - **~80% 吃 `vendor/dsh`（`0.2.1-rc.5`）宿主发布闭包内置能力**：`ui-sidebar`/`ui-workspace`/`ui-sidebar-right` 原生槽位、`dsh-schedule`/`dsh-tool-schedule`、`dsh-office-to-pdf`（`web-app` 内置右栏预览 Host 服务，绝不写进预设 `plugins:`）、`dsh-tool-web`、`dsh-file-reference-local`、`session-query-sqlite`、`user-approval`、`credentials`、`subagent`（无需先升级即可开工，预埋 4 条 `0.2.1→0.2.2` 跨版本护栏 + 1 条禁 `ctx.agents.resume()` 铁律）；`@deepseek-ai/dsh-skill-office` 非 `web-app` 闭包必选项，仅按需供具备受限执行能力的席位选用并避让 Desktop 内置 `desktop-office`；
   - **核心 4 支柱 0 第三方包、0 实验包硬依赖，只借思路**：内化经源码核验的 **B1–B15 共 15 处百行级机制**（`dispatchId` 关联、禁 `agents.resume()`、48 行中文 2-gram 词法检索、102 行无工具防注入复盘与活跃态空闲触发、每会话冻结 Hot Memory 快照、`MEMORY.md` 同步拦 `write`+`edit` 增长、外部污染封顶、记忆冲突冻结队列、109 行五条件 `WriteApprover` 拒 `bash`、单轮写预算门、直线审批管道与三段式拒绝文案）；
   - **外围按需独立加装（不装时核心 100% 正常）**：官方可选实验扩展成对浏览器包 `@deepseek-ai/dsh-browser-use` + `@deepseek-ai/dsh-experimental-browser-use-playwright-mcp`（配独立可选 overlay + `isolate: { browserUse: true }` 独占给 `cabinet-external`，**硬锁 `--isolated` 空白实例严禁 `attach` 日用浏览器**）与 `@deepseek-ai/dsh-experimental-voice-input-bundle`（顶层 `dsh plugin add`）；社区可选极轻外挂 `@nagi-ovo/dsh-visualize`（BSD-3-Clause, 0 依赖）、`dsh-plugin-notify-sounds`（MIT, 0 依赖）与远期 `@eduwork/dsh-mail`（MulanPSL-2.0 AND MIT）。
4. **仓库治理与消噪定论（路线 B · 同仓硬切代）**：
   - 留在当前仓库，绝不走新旧长期共存的渐进泥潭；
   - 先跑 Phase 0 双轨验真（仓内 dev home + 干净 tarball 安装 + `cabinet-sealed` 断网实测），随后打历史锚点 Tag（`archive/v1-pre-cabinet-pivot`）永久封存 V1 全部 13.6 万行现场；
   - 先救宝并即时剥离 V1 死引用（含 `delivery/reader.ts`、`packs/`、`safety/`、`source-linked-reader.ts`、`reader-model.ts`、`markdown-safe.ts`、`chrome/{runtime,i18n,theme}.ts`、精简 `home/types.ts` 与清洗后技能），再一次性物理清除 V1 遗留（`vendor/thirdparty/*`、旧运行时/定制外壳、`src/host/product/`、旧测试/快照/探针、HEAD 中的 136 篇旧过程 note 与 291 篇旧 `_backlog/_archive`），同步改造 `checks/release/*`、`setup.sh`/`bootstrap.mjs`（含旧 `selectedDefault: assistant` 剥离）与 `build-freshness.mjs`（双端 `tsdown` 字节比对），只留 1 份浓缩 V1 负知识复盘 + Tag 考古指针，并把 77 条 10,400 行旧门禁瘦身回 ~16 条高价值铁门（含 `lib/` 自闭扫描与 `archive/*` Tag 豁免）。

## 材料

> 读法：**前 3 份为最终定案权威规格**（相互完全对齐、零冲突，已完整吸纳至执行总计划卡 [261127-v2-cabinet-epoch-cutover-plan.md](../../settled_issues/261127-v2-cabinet-epoch-cutover-plan.md)），**后 3 份为前期诊断与方案淘汰过程记录**（仅作历史推理与负知识溯源，不得替代前 3 份现行定案）。
> 术语消歧：最终定案中的 **`Option 5 + 3`** 专指过程记录 3（`clean-slate-long-term-options`）的 Option 5（零耦合纯核 + 极薄适配）× Option 3（长期具名幕僚团），而非过程记录 2 中的旧 Option 5（原地减法）；最终定案中的 **路线 B** 专指定案规格 3（`v2-epoch-cutover-governance`）的仓库治理策略（同仓打 Tag 封存 V1 + 一次性硬切代），而非过程记录 1 中早期的产品路线 B。

| 定位 | 文件 | 作用 | 日期 |
|---|---|---|---|
| **定案规格 1（架构蓝图）** | [261127-option-5-3-cabinet-blueprint.md](261127-option-5-3-cabinet-blueprint.md) | 最终定案 `Option 5 + 3` 完整架构蓝图：原生根会话拓扑 α、三档能力预设与读路径防护、4 席分工、6 步轮转与防死锁协办、窄右栏 UI 与三层复用账本 | 2026-11-27 |
| **定案规格 2（借力全录）** | [261127-lightweight-plugins-borrow-catalog.md](261127-lightweight-plugins-borrow-catalog.md) | 源码实测 34 个生态候选插件与杠杆样本，确立「外围可选外挂 / 核心只借 B1–B15 / 实测避坑 12 类」三桶裁决与 `0.2.1→0.2.2` 跨版本护栏 | 2026-11-27 |
| **定案规格 3（治理切代）** | [261127-v2-epoch-cutover-governance.md](261127-v2-epoch-cutover-governance.md) | 量化盘点全仓 13.6 万行历史噪声与 77 条门禁耦合面，确立路线 B（打 Tag 封存 V1 → 一次性硬清场、构建改造与门禁瘦身 → 无菌 HEAD 重立 V2）留拆清单与 16 条目标门禁 | 2026-11-27 |
| 过程记录（根因诊断） | [261127-view-personal-agent-comparison.md](261127-view-personal-agent-comparison.md) | 精读 `view_personal_agent` 12 张卡并与本仓现状逐轴对照，锁定 6 处结构错位与 12 样本企业/高管适配评估 | 2026-11-27 |
| 过程记录（桌面初选） | [261127-desktop-first-options.md](261127-desktop-first-options.md) | 聚焦桌面优先（暂不碰 IM）的代码体量复盘与首轮 5 条调整方案比选（过渡方案已由最终定案取代） | 2026-11-27 |
| 过程记录（长远比选） | [261127-clean-slate-long-term-options.md](261127-clean-slate-long-term-options.md) | 彻底复盘 `vendor/thirdparty/` 双选型与 P1–P3/O1–O6 初心，按三条正交轴展开 5 条长远 Option 与资产破留清单（最终胜出：`Option 5 + 3`） | 2026-11-27 |
