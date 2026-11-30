---
status: 已结
opened: 2026-11-27
---

# 收口卡：V2 大手术总计划 —— 同仓 Git 硬切代（路线 B）与 `Option 5 + 3` 高管幕僚团重建

> 立卡：2026-11-27 ｜ 状态：已结 ｜ 类型：Feature ｜ 毕业：做现在 ｜ 去向：implemented ｜ 审查：agent ｜ 可关闭：是 ｜ 结案：2026-11-28

**问题与期望结果：** V1 围绕 `vendor/thirdparty/openviking` 与 `vendor/thirdparty/dsh-superagent` 演化出 13.6 万行代码/测试/门禁/文档与工单范式，与“企业/高管桌面 Personal Agent”初心（`P1–P3` / `O1–O6`）结构错位且噪声严重。本计划旨在**借助 Git 封存 V1 后执行一次性同仓硬清场（路线 B）**，并在无菌工作面上按 **`Option 5 + 3`** 重建极薄、可控、防泄密的桌面个人幕僚团。
**当前情况：** Phase 0–4 全阶段均已完成验收闭环，提案已改写升格为正式决定笔记 [2026-11-28-v2-cabinet-epoch-cutover.md](../../../notes/implemented/architecture/2026-11-28-v2-cabinet-epoch-cutover.md)，`v2/cabinet-pivot` 全套锚点提交快进合入 `master`，本卡与 `261127` 研究专题同步归档。
**未决问题：** 无（12 条验收标准均获实跑证据，具体实测指标与体量核算见正式决定笔记）。
**下一步：** 已结案归档；后续新需求按新 issue 立卡推进。

---

## 切片台账（跨对话交接唯一进度源）

| 阶段 / 切片 | 状态 | 关键证据与跨对话交接备忘 |
|---|---|---|
| **Phase 0：双轨隔离实机验真** | **已完成（GO）** | 16/17 通过（全产物在 `.gitignore` 的 `runtime/tmp/v2-spike/`，见 `runtime/tmp/v2-spike/phase0-report.json`）：三档预设物理工具隔离、动态第 5 席克隆、`checkHardGuardSync` 9/9、CDP 原生侧栏 5 席+5 头像 0 报错、`cabinet_calc` + macOS `sandbox-exec (deny network*)` 直连 `1.1.1.1` `EPERM`、6 步轮转+换 `deskDir` 无损搬家、成对 `browser-use` 隔离挂载出 24 工具（其余 4 席 0 工具）、`voice-input-bundle` 独立挂载、`skill-office` Electron 守卫、轨道 B 17 核心包全在发布闭包内且干净 Web + Headless 真跑返回 `OK` 零 pending。**唯一未在 spike 折腾项**：跨进程重启冷唤醒因临时手写伪造 `assistant/message` 触碰 v4 冷盘校验未深究，Phase 2 走正规原生轮次验收。 |
| **Phase 1：封存 V1 + 救宝 + 硬清场 + 门禁瘦身** | **已完成** | 附注 Tag `archive/v1-pre-cabinet-pivot`（`cab70554`）+ 工作分支 `v2/cabinet-pivot`（锚点 `6cb1d74d`）；新建零 DSH 依赖纯核 `packages/cabinet-core/`（抢救 `safety/` + `verify/`），剥离去耦 `SourceLinkedReader`/`reader-model`/`markdown-safe`/`chrome/*` 并留最小合法入口桩，清洗 12 篇高管纯英文技能、清出 4 篇旧四室技能；一次性 `git rm` 移除 `vendor/thirdparty/*`、旧运行时/自绘外壳/测试快照/探针与 427 篇 V1 历史文档（留浓缩复盘 `notes/rejected/architecture/2026-11-27-v1-pivot.md`）；升级双端 `tsdown` 自闭内联构建、`--noEmit` typecheck、16 条 V2 精兵门禁与 V2 文档主干。 |
| **Phase 2（S1）：`cabinet-core` + 极薄宿主骨架** | **已完成** | 零 DSH 依赖纯核补齐 `roster/`（639 L：严格白名单 `cabinet.yaml` + `expectedRevision` 乐观锁与同步原子写 + `cloneSeatSafe` + `validateDeskDir` + 6 种日程 camel→snake/`+5s` 夹逼与 6 步轮转状态机）、`brain/`（1,068 L：幂等种子不覆盖用户文件 + 中文 2-gram 词法召回仅注摘要 + 200 行/25 KB `write`+`edit` 同步守卫与 75%/90% 预警 + 承诺账本去重/软取消 + `conflicts.json` 冲突冻结 + 无工具防污染复盘与会话冻结快照）、`ifc/`（925 L：纯同步 `checkHardGuardSync` 含 `browser_run_code_unsafe`/软链/省略 path/凭据/外联读围栏 + 子代理污点继承与跨席 Lite-IFC + 5 条件 `WriteApprover` 拒 `bash` + 单轮写预算门 + 侧文件审计 + 离线 `node:vm` `cabinet_calc`）与 `verify/` B15 增强（页码/行号引用锚点、脏源指纹、纯只读零依赖 `read_document`）；宿主适配层 `src/host/` 共 1,618 L（通用 `cabinet-host` + Web 专有 `cabinet-roster` + 4 席示范模板 `seeds/default-showcase/`，双防线挂载 + `session_recall` 走内置 `ctx.sessionQuery` + `cabinet_ask` 监听 `'session/event'` 遇 `approval/asked`/`ask_user_question` 即刻解绑防死锁 + 单飞 `reconcileSeats`）；修正 `tsdown` 去掉 `dts.eager` 使构建降至 ~1.2s。**全绿证据**：`pnpm check` 全绿（`typecheck` 0 错、`build` 1.3s、`test` 12 套件 49/49 通过、`verify` 17/17 通过）；`pnpm export-dist` 14/14 通过（49 项、7 个 `lib/` 文件 0 `cabinet-core` 残留）；隔离 dev home `pnpm start --fresh` CDP preflight 绿灯且自动绑定 4 席示范根会话（`cabinet.yaml` `revision: 2`）；`dev-task` Headless 实机单轮返回 `OK`（exit 0，零 pending）。 |
| **Phase 3（S2）：极薄原生桌面 UI（<1,000 行）** | **已完成** | 认证路由 `src/host/cabinet-routes.ts`（挂在 Web 专有 `cabinet-roster` 内 `ctx.connection.fetch.register`，Headless 零影响；未认证 401、路径穿越 403、200 行上限 422）；整个 `src/client/` 严格收口在 **953 行**（`<1,000` 行，零 DOM 魔改、零示范席位硬编码），100% 消费原生槽位：① `sidebar.session.row.leading` 动态头像徽章（自动让位原生状态灯）、② `sidebar.session.row.hover` 职责/档位/目录/日程卡 + `sidebar.workspaces.session.menu.item`「开启新篇章」6 步轮转菜单、③ `sidebar.panellist` + `main[key='cabinet']`「幕僚与档案」全功能管理面板（席位增删改/安全克隆/停启用/授权目录 + `ctx.uiWorkspace.pickDirectory()` 与远端 `listDirectory()` 降级换 `deskDir` + 文件脑直编 + `conflicts.json` 二选一裁决 + 只读 `ifc-approvals.jsonl` 流水）、④ 两阶段右栏 `SourceLinkedReader`（`ctx.sidebarRightTabs.register` + keyed `sidebar.right.pane.tab` + 窄栏双 Tab「核验结论与事实」↔「算术表与原文行号」+ P1-2 先 `openSession` 后 `openTab` 跨面板接力）。**全绿证据**：`pnpm check` 全绿（14 套件 53/53 测试 + 17/17 门禁）；`pnpm export-dist` 14/14（17 具体 peer，7 `lib/` 文件 0 泄漏）；真机无头 Chrome CDP 端到端全绿（`幕僚与档案` → 4 席卡片 → 点击交付物两步切回会话并展开右栏 `SourceLinkedReader` → 点击引用高亮 `L2: rev,1300` → 控制台 0 错 / 0 异常）；干净 tarball 隔离 profile 兼容冒烟通过 3 款可选轻外挂（`@deepseek-ai/dsh-experimental-voice-input-bundle`、`@nagi-ovo/dsh-visualize@0.1.10`、`dsh-plugin-notify-sounds@1.9.7`）独立加装无冲突、卸载零残留。 |
| **Phase 4：3 剧本真机验收 + 干净发包 + 合入 `master`** | **已完成** | 隔离 `dev` Web + 真实 DeepSeek LLM + 无头 Chrome CDP 跑通全部 3 个高管桌面剧本（剧本 1 `research` 软链/凭据硬拒零弹窗 + `read_document` + `chief` Lite-IFC 审批与侧文件审计；剧本 2 `finance` 离线 `cabinet_calc` `net=420`/`hasFetch=false` + `verify_deliverable` `VERIFIED OK` + 右栏 `SourceLinkedReader` 高亮 `L2: revenue,1420`；剧本 3 `secretary` 定时提醒不打扰 + Chrome 冲突裁决 + 安全克隆第 5 席 `legal-counsel` + 换 `deskDir` 6 步轮转无损迁日程且浏览器 0 报错）；`pnpm export-dist`（14/14）、`pnpm release-smoke` 全绿、`bootstrap.mjs` 干净安装 / 旧 `selectedDefault: assistant` 与预 0.2.0 块升级剥离 / `--cleanup-legacy` 清理全绿；完成文档语义漂移清理、提案升格至 `notes/implemented/architecture/2026-11-28-v2-cabinet-epoch-cutover.md`、`v2/cabinet-pivot` 快进合入 `master` 并归档本卡与 `261127` 研究专题。 |

### Phase 0 实机捞出的 6 条必守平台契约（Phase 1–2 编码铁律）

1. **`@deepseek-ai/dsh-tool-session-query` 不在 `base`/`web-app`/`headless`/`cli` 任何发布闭包内**：Phase 2 **严禁**在核心 `cabinet-general` 预设 `plugins:` 里引用 `@deepseek-ai/dsh-tool-session-query`；改为在 `cabinet-host` 内直接基于 `dsh-base` 内置 `ctx.sessionQuery`（配合 `cordis.patch.yml` 覆写 `session-query-sqlite` `openAt: first-search`）注册受控 `session_recall` 工具（仅挂 `cabinet-general` 并顺带打外源污点）。
2. **`ui-workspace` 会隐藏空白会话（`turnBoundary.lastTurn === 0`）**：新创建且未发生过轮次的会话即使置顶与重命名也会被原生侧栏隐藏，且**绝不可绕过 `agent-loop` 手工往 JSONL 伪造 `assistant/message`**（会破坏 v4 冷盘反序列化恢复）。Phase 2/3 须走正规路径（如通过 `Cabinet` 主面板提供各席直达入口，首次真实对话后自动常驻原生侧栏，或验证 DSH 官方合法初始化轮次机制）。
3. **`tsdown@^0.22.2` 内联 `cabinet-core` `.d.ts` 精确写法**：Node 端配置须显式指定 `tsconfig: './tsconfig.json'`、`dts: { eager: true, resolve: ['cabinet-core'] }` 与 `deps: { alwaysBundle: ['cabinet-core'], neverBundle: [/^@deepseek-ai\//, /^node:/, 'yaml'] }`（Phase 0 实测 503ms 完结，Gate ⑫ 扫描 `lib/` 零 `cabinet-core` 残留）。
4. **`ctx.schedule` 两处必填契约**：`schedule.create` 必填非空 `title`（6 步轮转转换函数必透传 `record.title`）；`schedule.delete` 必须同时传 `{ sessionId, id }`（漏传 `sessionId` 会静默返回 `schedule_not_found` 导致旧会话归档报活跃日程错误）。
5. **预设子插件与 `defineTool` 必填项**：`@deepseek-ai/dsh-tool-fs-search` 必填 `config: { sampleOverCapGlobResults: false }`、`@deepseek-ai/dsh-tool-todo` 必填 `config: { allowParallelInProgress: true }`、`defineTool` 必填 `output: { schema: { type: 'object', additionalProperties: false, ... }, render }`、`agent/created` 事件回调签名为 `({ agent, source, signal })` 对象解构。
6. **Playwright MCP 暴露 `mcp__playwright-mcp__browser_run_code_unsafe`**：Phase 2 `checkHardGuard` 对 `mcp__*` 浏览器工具除硬拒 `file://` 与未授权上传外，一并默认硬拒 `mcp__playwright-mcp__browser_run_code_unsafe`。

---

## 外部结果三要素

- **触发条件**：用户在桌面端启动 `pnpm start`（或将发行版装入 dedicated `assistant` profile）打开 DSH Web/Desktop 工作台，直接与自己的长期具名幕僚共事，并按需自定义席位编成与工作目录。
- **用户得到什么**：
  1. **原生清爽且可自由定制的桌面幕僚团**：放还原生 `ui-sidebar` / `ui-workspace`，开箱即用默认置顶 **4 席高管示范编成**（首席幕僚 / 机要秘书 / 调研与情报官 / 财务与数据官），1 席 = 1 原生 DSH 根会话，保留原生未读蓝点、待审批橙点、定时时钟标与全文搜索；**更核心的是“定好规矩、不写死席位”**——用户可零代码随时改名、调整、安全克隆或扩充任意数量与职能的新席位；
  2. **缺省有货、全程可调的干净工作台**：首次启动在默认干净目录 `<dshHome>/cabinet/desk/` 自动种出开箱起步结构与示范名册（无工程 `AGENTS.md` 串台，且包升级永不覆盖用户修改）；用户既可在配置或面板借宿主 `ctx.uiWorkspace.pickDirectory()`（远端 `browse` 降级 `listDirectory` + 手填框）随时更换干净目录（自动 6 步无损搬家与迁日程），也能按席位显式授权外部业务项目文件夹；
  3. **物理拆散致命三要素的安全边界（对任意自定义席位自动生效）**：固定 3 档能力模板（`general`/`external`/`sealed`）由代码硬守、Host 层全局禁用 `tool-working-directory`——`external` 物理无 `bash`、无 `session-query`，纯同步 `checkHardGuard`（`realpathSync` 归一）硬拒 `read`/`read_image`/`glob`/`grep`/`present`/`read_document`/`mcp__*` 越权访问 `<dshHome>/sessions/`、凭据、`confidential/`、其他幕僚目录及 `file://` URL（可选浏览器仅限 `--isolated` 空白实例，严禁以 `attach` 模式接入用户日用已登录浏览器）；`sealed` 物理无外网工具且默认不挂通用 `bash`/`pwsh`（改用本地无网确定性算术工具 `cabinet_calc`，可选 OS 断网沙箱仅限 Linux/macOS 显式开启，非断网平台禁裸 Shell）；声明 `canDispatch: true` 的协调席发起跨密级请托必经 Lite-IFC 本地化审批卡且支持子代理污点继承；外部内容不污染长期记忆、冲突冻结交人二选一；
  4. **严肃交付、持续节律与无噪 V2 仓库**：共享确定性算术与引用核验（`verify_deliverable` + 受围栏保护的只读文档提取工具 `read_document` + 右栏窄宽自适应 `SourceLinkedReader` 行号溯源）；日程席用原生 `dsh-schedule` 管承诺与晨报且绝不插话；HEAD 中零 `openviking`/`dsh-superagent`/`tickets` 尸体，`cabinet-core` 100% 零 DSH 依赖并自闭内联进 `packages/dsh-smart-assistant/`，干净 profile 零缺失依赖启动。
- **完成条件**：Phase 0–4 全部落盘并满足文末 `## 验收标准` 全部 12 条硬指标，3 个真实高管桌面剧本（含席位克隆与工作台目录变更验证）真机跑通，V1 完整保留于 `archive/v1-pre-cabinet-pivot` Git Tag，新仓 `pnpm check` 与干净 tarball 安装冒烟全绿。

---

## 一、大手术总原则（六条不可破的红线）

1. **双轨先验真、后动刀**：Phase 0 既在仓内 dev home 验组合，也在不含 workspace link 的干净临时 profile 跑 tarball 安装验真，彻底杜绝 monorepo 依赖泄漏造成的“假绿”。
2. **先救宝、再爆破、绝不新旧共存**：Phase 1 先打 Git 附注 Tag `archive/v1-pre-cabinet-pivot` 永久存史并把 V1 黄金资产原地抢救解耦，再一次性物理清除旧代码/旧测试/旧快照/旧过程文档并把 77 条门禁瘦身为 ~16 条精兵门禁，拿到全绿 V2 无菌地基后才写新业务代码。
3. **专用分支护航，步步留提交锚点**：所有 Phase 1–4 改动在独立分支 `v2/cabinet-pivot` 按阶段落锚点 Commit，每步可回退，全部验收通过后再快进合入 `master`。
4. **核心零第三方包 + 零实验包硬耦合 + 纯核零 DSH 依赖**：核心 4 支柱全部自控（内化 B1–B15 源码模式），`browser-use` / `voice-input-bundle` / `dsh-visualize` / `notify-sounds` 全部列为**可选外挂**绝不硬塞核心依赖闭包；`cabinet-core` 零 `@deepseek-ai/*` import 且打包产物 `lib/` 零残留裸导入由机器门禁硬守。
5. **严守 4 条 DSH 跨版本护栏 + 1 条防拆会话铁律**：枚举活跃会话只用 `ctx.agents.list()`（禁 `roots()`）；冷唤醒走 `sessionController`（禁 `ctx.agents.resume()`）；自定义消息走 v4 `MessageSourceMap` 声明合并；**绝不向 DSH 会话 JSONL 写自定义事件**；绝不调 `ctx.settings.register()`。
6. **所有安全守卫挂在 Host 层且双防线落位**：共享纯函数 `checkHardGuard` 在 `'tools/pre-execute'` 最前端与 `ctx.tools.guard` 双重挂载（避免先弹审批卡再被 guard 拒），并沿 `session.header.parentSession` 覆盖子代理。

---

## 二、已拍定的 3 处核心结构决策（Q1–Q3 定案规格）

| 编号 | 决策点 | 用户拍定定案 | 核心工程规格与落地约束 |
|---|---|---|---|
| **Q1** | **包目录与分发包名** | **已拍定：双包并行 + 保留外层 `packages/dsh-smart-assistant/` 包名不变**（升 `0.2.0`，瘦身为 `<2,500` 行薄适配层）+ 内部零依赖纯核 `cabinet-core/`（`private: true`） | 保留外层包名零改 `setup.sh` / `export-dist.mjs` / `bootstrap.mjs` 外部锚点；Phase 1.4 同步切 Node `tsdown@^0.22.2`（零 `import 'tsdown'` 纯对象导出 + `deps: { alwaysBundle: ['cabinet-core'], neverBundle: [/^@deepseek-ai\//, /^node:/, 'yaml'] }` + `dts: true`）、`typecheck` 改纯 `--noEmit` 不污染 `lib/`、`checks/gates/build-freshness.mjs` 改双端 `tsdown` scratch 字节比对，Gate ⑫ 静态扫描 `lib/**/*.{js,d.ts}` 严禁残留 `cabinet-core` 导入 |
| **Q2** | **席位抽象与首期编成** | **已拍定：首期立齐 4 席示范编成 × 彻底抽象为「规矩硬守、席位可配可复制」示范架构** | ① **规矩由代码硬守**：固定 3 档安全能力模板（`general` / `external` / `sealed`）、Host 级双防线纯同步 `checkHardGuard`、Lite-IFC、`canDispatch` 单跳请托与 6 步轮转协议只认席位声明字段（`preset`/`clearance`/`canDispatch`/`canConsult`/`authorizedDirs`），**运行时代码零席位名与席位数硬编码**（门禁硬守）；<br>② **席位由配置/目录模板驱动**：4 席高管编成（首席/秘书/调研/财务）作为 `seeds/default-showcase/` 首次种子模板落盘至 `<cabinetHome>/`，不同用户可零代码自由改名、调整、安全克隆或增删席位；安全克隆自动剥离私有记忆、凭据、旧 `sessionId` 与活跃日程，升级包永不覆盖用户修改 |
| **Q3** | **干净工作台目录可调性 & 编程预设** | **已拍定：「缺省有货、路径与内容全可调」的拓扑 α + 默认禁用 4 个内置编程预设** | ① **默认干净且开箱有货**：首次启动自动在 `<cabinetHome>/`（默认 `<dshHome>/cabinet/`）与 `<deskDir>/`（默认 `<cabinetHome>/desk/`，无工程 `AGENTS.md` 免疫 BUG-003）幂等种出示范 4 席名册、引导 `USER.md` 及 `desk/{README.md,deliverables/,inbox/}`，不覆盖已有文件；<br>② **目录本身随时可调**：装机/配置层支持 `config.dataDir` 与 `config.deskDir`；**运行中亦可在 Cabinet 面板注入宿主 `uiWorkspace` 服务调 `ctx.uiWorkspace.pickDirectory()`（远端/SSH `browse` 不可用时降级 `ctx.uiWorkspace.listDirectory()` + 手填路径框，绝不在 `cordis.patch.yml` 重复挂目录选择器包）随时更换 `deskDir`**，系统执行安全校验（禁指向插件源码包/`sessions/`/凭据目录；若含工程 `AGENTS.md`/`.git` 则温和警示）并复用 **6 步幂等轮转协议** 无损重建根会话与迁移全部活跃日程；<br>③ **外部业务目录与编程预设**：业务目录按席位显式授权（B12 `WriteApprover` 仅放行显式读写目录 `write`/`edit`）且原生侧栏 `Add Workspace`/`New Session` 全保留；产品包默认将内置 `preset-standard`/`ptc`/`minimal`/`cordis` 及全局 `tool-working-directory` 置 `disabled: true` 防误选或 `cd` 绕过隔离（记入覆盖台账，开发者随时可 patch 恢复） |

---

## 三、五阶段外科手术路线图（Phase 0 → Phase 4）

### Phase 0：双轨隔离实机验真（1 天 · 零改动仓内现行代码）

- **目标**：同时在 **轨道 A（仓内隔离 dev home `runtime/tmp/v2-spike/`）** 与 **轨道 B（不含仓根 `node_modules` 泄漏的干净临时 profile）** 实测 6 项核心前提，彻底消除“仓内假绿、发包崩盘、沙箱漏网”风险。
- **6 项必测验真**：
  1. **3 档预设 + 动态多席根会话并存 + 自定义目录验证**：同一 Web 实例加载 `cabinet-general` / `cabinet-external` / `cabinet-sealed` 3 份 `@deepseek-ai/dsh-agent-preset`，且 Host 层禁用 `tool-working-directory`，验证各预设按 `plugins:` 列表物理隔离工具（`external` 无 `bash`/无 `tool-session-query`，`sealed` 无 `web`/默认无通用 `bash`）；验证经 `workspaceRegistry.create(deskDir)` + `sessionController.create({ workspaceId, agentPreset })` + `sessionController.rename` 创建的 4 个示范根会话（及临时新增第 5 席）置顶在原生 `ui-sidebar` 工作区且不被首句改名，`sidebar.session.row.leading` 渲染头像、有未读/待审批时自动让位红蓝点；
  2. **`cabinet-sealed` 无网确定性算术与 OS 断网实测（P0-1）**：验证 `cabinet-sealed` 下本地确定性算术工具 `cabinet_calc` 正常读授权目录表格并产出精确计算结果，同时外联请求（如访问 `https://example.com`）被物理阻断；若选测 Linux/macOS 隔离断网 Shell 包装器，实测外联必败且本地脚本可用；
  3. **原生 `dsh-tool-schedule` 冷唤醒**：在 `secretary` 根会话设 1 分钟提醒，释放会话活跃态后验证宿主按时冷唤醒并投递，侧栏亮时钟与未读点；
  4. **可选 `browser-use` 成对隔离挂载与安全边界验真（P0-3）**：确认未安装浏览器扩展时 `cabinet-external` 靠内置 `@deepseek-ai/dsh-tool-web` 100% 正常启动不报错；在独立可选 overlay 的 `isolate: { browserUse: true }` 组内**成对安装并挂载 `@deepseek-ai/dsh-browser-use` + `@deepseek-ai/dsh-experimental-browser-use-playwright-mcp`**（强制 `mode: 'launch'` `--isolated` 空白实例，严禁 `mode: 'attach'`）给 `cabinet-external` 时，不触发 `Preset services require isolate realms: browserUse` 或永久 `waiting for browserUse`，且其余 3 席不可见浏览器工具；
  5. **右栏 Office 预览、`skill-office` 闭包避让与语音可选 bundle 验真（P0-2）**：确认 `web-app` 内置 Host 服务 `@deepseek-ai/dsh-office-to-pdf` 仅作为右栏预览服务运行（绝不写进预设 `plugins:`）；在轨道 B 干净 profile 实测 `@deepseek-ai/dsh-skill-office` 可解析性与 Desktop（`process.versions.electron !== undefined`）避让条件；确认 `@deepseek-ai/dsh-experimental-voice-input-bundle` 通过顶层 `dsh plugin add` 方式独立加装生效（绝不写进核心 `cordis.patch.yml`）；
  6. **干净 profile tarball + Headless `dev-task` 闭环验真**：跑一次临时 `pnpm pack` → 干净 profile `dsh plugin add <tgz>` → `--dump-config`，确认无仓根 workspace link 兜底时 0 缺失依赖、0 broken 预设，并验证拆分为 `cabinet-host` + Web 专有 `cabinet-roster` 后 `dev-task` 无头启动无 pending。
- **Go / No-Go 分叉口**：全绿即留 `0.2.1-rc.5` 进 Phase 1；若命中上游已在 `0.2.2-rc.5` 修复的缺陷，则先单做一次 `pnpm sync-dsh` 升级并复跑 Phase 0，不带伤动刀。
- **回退成本**：0（全部实验产物位于 `.gitignore` 的 `runtime/tmp/v2-spike/`）。

---

### Phase 1：Git 封存 V1 + 同仓硬清场 + 构建与门禁大瘦身（Epoch Cutover）

> **核心纪律**：本阶段**只做治理、救宝、清场与构建/门禁地基重建，不写 V2 业务功能**；结束时必须拿到一个 0 历史噪声、`pnpm check` 全绿的 V2 无菌地基 Commit。

#### 步骤 1.1 · 正式提案与 V1 封存锚点
1. 在 `notes/proposed/` 提交正式重建提案卡并获用户批准；
2. 确认当前 `master` 工作区洁净，打 Git 附注标签永久封存 V1 完整现场：
   `git tag -a archive/v1-pre-cabinet-pivot -m "Archive V1 (openviking + dsh-superagent + 35k custom shell) before V2 Option 5+3 epoch cutover"`
   *（注：现行 V1 慢速门禁 `tagVersionProblems` 会把所有 Tag 当发布版本号校验，打该归档 Tag 后知悉此项即可，Phase 1.4 重立 V2 门禁时显式豁免 `archive/*`。）*
3. 从该锚点切出工作分支 `v2/cabinet-pivot` 开始手术。

#### 步骤 1.2 · 黄金资产原地抢救并即时剥离 V1 死依赖（先救宝，再清场）
在 `git rm` 旧代码前，先把确认留存的金块提取整理并解除全部 V1 耦合，保证清场后 `pnpm typecheck` 立刻能过：
1. **迁入纯核 `cabinet-core/`（`verify/` 与 `safety/`，0 `@deepseek-ai/*` 依赖）**：
   - `packages/dsh-smart-assistant/src/domain/delivery/reader.ts`（**必救**：安全读取与 `:L14-L16` 行号范围解析核心，内联 `DELIVERABLES_ROOT` / `README_NAME` 脱钩 `executor.ts`）；
   - `packages/dsh-smart-assistant/src/domain/packs/arithmetic-gate.ts`、`citations.ts`、`memo-gate.ts`；
   - `packages/dsh-smart-assistant/src/domain/packs/decision-memo.ts`、`research-synthesis.ts`、`data-workspace-ops.ts`（**同步剥离旧 `WorkerPack` 类型外壳**，仅留纯审查准则常量与核验器关联）；
   - `packages/dsh-smart-assistant/src/domain/safety/fs.ts`、`paths.ts`、`parse.ts`、`result.ts`。
2. **保留在适配层客户端雏形（并同步剥离 V1 死引用，补齐底层被依赖模块与 Phase 1 过渡桩）**：
   - `packages/dsh-smart-assistant/src/client/home/reader-model.ts`（剥离对 `domain/packs/roles.ts`、`domain/supervision/board.ts`、`host/supervision-remote/` 的导入及旧 `buildWorkstationViewProps` 工位抽屉逻辑）；
   - `packages/dsh-smart-assistant/src/client/home/source-linked-reader.ts`（剥离对旧 `team-strip`、旧工单底栏「退回改 v2 / 认可归档」的硬编码，仅留极薄纯展示模型、样式 token 与 React 运行时桥）；
   - `packages/dsh-smart-assistant/src/client/hub/markdown-safe.ts`；
   - **底层被依赖公共模块与类型**：保留 `src/client/chrome/runtime.ts`、`src/client/chrome/i18n.ts`（剔除旧四席硬编码后保留双语辅助）、`src/client/chrome/theme.ts`（注入 `--dsha-*` 亮暗语义色变量）与精简后的 `src/client/home/types.ts`（仅留 `V4SourceLinkedReader` 相关纯展示类型）；
   - **Phase 1 最小合法入口桩**：保留极简空壳 `src/index.ts` 与 `src/client/index.ts`（使清场后未写 Phase 2/3 业务代码时 `pnpm typecheck` 与 `pnpm build` 仍 100% 绿灯）。
3. **筛选清洗高管技能库**（`packages/dsh-smart-assistant/presets/assistant/skills/`）：
   - 保留高管核心业务方法论技能（`action-plan`、`decision-routing`、`finance-compliance`、`management-breakdown`、`market-sizing`、`morning-brief`、`project-economics`、`work-delivery`、`first-conversation`、`self-reflection`、`memory-hygiene`、`session-recall`），逐篇剔除旧四室工具名与工单话术；
   - 淘汰绑死旧四室/旧桌面流的 `home-curation`、`knowledge-craft`、`research-backlog`、`desk-daily-brief`。

#### 步骤 1.3 · 一次性物理清除 V1 遗留（HEAD 消噪）
按表逐目录 `git rm`，绝不留僵尸代码或悬空启动器：

| 清理面 | 精确清除与同步更新清单 |
|---|---|
| **`vendor/thirdparty/`** | `git submodule deinit` + `git rm` 移除 `vendor/thirdparty/dsh-superagent` 与 `vendor/thirdparty/openviking`；清理 `.gitmodules` 对应条目；删 `tsconfig.superagent.json`；清理根 `package.json`（同步去掉 `typecheck` 里的 `tsconfig.superagent.json` 并接入 `pnpm --filter cabinet-core run typecheck`，删 `product-smoke` 等死脚本）与包 `package.json` 中的 `dsh-superagent`、`ov-trial-rt`、`ov-doctor` 等死入口 |
| **旧运行时与定制外壳** | **除步骤 1.2 明确抢救的金块与最小入口桩之外，`packages/dsh-smart-assistant/src/` 其余全部 V1 目录与文件一次性 `git rm`**（含 `domain/{tickets,viki,operating,supervision,rooms,memory,research,knowledge,home,migration,product,maintenance,skills,surface}`、`domain/delivery/executor.ts`、`domain/packs/{pipeline,registry,roles,types}.ts`、`host/{ticket-engine,ticket-desk-remote,supervision-remote,operating-ledger,viki,rooms-route,knowledge-approve-remote,product}`、旧四室 host、`agent/ov-shield` 与旧 6 工具、`cli/`、`dev/`、以及全部自绘外壳 `client/{chrome/product-sidebar,home/container,chat/ambient-team-chrome,chat/outbox-chat-node,overlay/mission-capsule,rooms,proactive,supervision,product}`），同时清理 `bin/ov-doctor.mjs` 等旧 CLI 入口，不留半截僵尸代码 |
| **启动器、发布验包与旧 Profile 升级脚手架同步** | 同步改造 `packages/dsh-smart-assistant/bootstrap.mjs`（更新 `--dump-config` 行名断言为 V2 `cabinet-host`/`cabinet-roster`/`default: cabinet-general`；升级 `stripPresetSelection` 在安装/升级时自动剥离已退役的 `selectedDefault: assistant`，卸载 `--cleanup-legacy` 同时清理 `assistant` 与 `cabinet-{general,external,sealed}`）、`tools/dev/setup.sh`（`reset_dev_profile_patch` 同步剥离旧 `selectedDefault: assistant`）、`tools/dev/overlays/profile-patch-headless.yml`（Web 专有行 `cabinet-roster` 显式置 `disabled: true`）、`tools/release/export-dist.mjs` 与 **`checks/release/*`**（适配 `publish-shape.mjs`、`handoff-scan.mjs`、`release-smoke.mjs` 至 V2 形状与手册，移除绑定旧 `assistant-product` 锁屏门的 `product-smoke.mjs` / `product-native-smoke.mjs` 等死脚本）；删除 `tools/dev/openviking-up.sh`、`tools/dev/overlays/profile-patch-ov.yml`、`tools/experiments/openviking/`、`tools/maintenance/viki-cleanup.mjs`、`tools/maintenance/domain-lint-baseline.mjs`；清洗 `tools/dev/dsh.mjs`、`tools/dev/prepare.sh` 残留 V1 分支 |
| **旧测试/快照/探针** | 仅保留抢救资产对应的纯核单测与通用 dev/release 冒烟骨架；删除全部绑定旧 `viki`/`tickets`/`product-sidebar` 的 `tests/`、`snapshots/` 与 `probes/` |
| **历史记忆物理瘦身** | 将 81 篇 V1 `notes/implemented/`、55 篇 `notes/archived/`、291 篇 `_backlog/_archive/` 全部 `git rm` 移出 HEAD；新建 1 份浓缩负知识总览 `notes/rejected/<2026-11-27-v1-pivot>.md`（~200 行）；在 `notes/README.md` 与 `_backlog/_archive/README.md` 写明 `git show archive/v1-pre-cabinet-pivot:...` 考古命令 |

#### 步骤 1.4 · 重建 V2 构建管线、精兵门禁（77→~16 条）与极简文档骨架
1. **构建管线彻底理顺（根除历史 `lib/` 覆盖与 `build-freshness` 假红隐患）**：
   - `packages/dsh-smart-assistant` 的 `typecheck` 改为纯 `--noEmit` 检查，根 `package.json` `typecheck` 同步加上 `pnpm --filter cabinet-core run typecheck` 并移除 `tsconfig.superagent.json`，**彻底消除 `pnpm typecheck` 覆盖污染 `lib/` 的历史顽疾**；
   - 新增 Node 端 `tsdown@^0.22.2` 配置（取代旧 `tsdown.core.config.ts`，保持零 `import 'tsdown'` 纯对象导出以兼容 pnpm 严格布局）：统一打包全部 Host/Agent/Bin 导出入口，显式配置 `deps: { alwaysBundle: ['cabinet-core'], neverBundle: [/^@deepseek-ai\//, /^node:/, 'yaml'] }` 与 `dts: true` 将 `cabinet-core` 代码与 `.d.ts` 完整自闭内联进 `lib/`；浏览器端沿用 `tsdown.config.ts` IIFE classic-script 打包；
   - **同步升级 `checks/gates/build-freshness.mjs`**：淘汰依赖 `.tsbuildinfo` 的 `tsc -b tsconfig.json --dry`，改为 **Node `tsdown` 与 Browser `tsdown` 双端向 `runtime/tmp/` scratch 重建并与 `lib/` 逐字节比对**；
2. **重立 16 条 V2 精兵门禁（`<2,000` 行）**：
   - 详见 [路线 B 治理切代](../research/261127-personal-agent-ecosystem-diagnosis/261127-v2-epoch-cutover-governance.md) §三.4，重点上线：
     - **`cabinet-core` 零 `@deepseek-ai/*` 依赖 + 零席位名硬编码门**（静态扫运行时核心代码严禁出现 `chief`/`secretary`/`research`/`finance` 硬编码，示范名称仅住 `seeds/default-showcase/`）；
     - **发布包自闭门（升级）**：不仅扫 `src/` 相对路径越界，且静态扫描 `lib/**/*.{js,d.ts}` 严禁残留任何 `cabinet-core` 导入/导出说明符；
     - **版本 Tag 一致性门（升级）**：只校验 semver 发布 Tag（`/^\d+\.\d+\.\d+/`），**显式豁免 `archive/*` 历史封存命名空间**；
     - **4 条跨版本护栏门** + **三档能力预设物理隔离门** + **严禁禁用 `ui-sidebar` 门**；
3. **文档 V2 基线**：重写根 `AGENTS.md`、`README.md`、`docs/architecture.md`、`docs/decisions.md`（V2 纪元 + V1 D1–D37 折叠溯源表）与 4 份薄合同（含 `docs/contracts/product.md` 覆盖台账登记 4 个内置编程预设禁用项）；
4. **Phase 1 验收锚点**：
   - `git grep -iE 'openviking|dsh-superagent|tickets\.db|product-sidebar|operating-ledger' -- packages/ tests/ checks/ docs/` 返回 **0 命中**；
   - `pnpm typecheck && pnpm build && pnpm test && pnpm verify` **100% 全绿**；
   - 提交锚点：`chore(v2): epoch cutover — archive v1, drop thirdparty, slim gates to v2 foundation`。

---

### Phase 2：垂直切片 S1 —— `cabinet-core` 纯核 + DSH 极薄宿主骨架

- **交付物 A：`cabinet-core` 纯核（目标 ~1,400–1,800 行，0 `@deepseek-ai/*` 依赖，0 席位名硬编码）**
  - `roster/`：声明式席位契约（`id`/`displayName`/`preset`/`clearance`/`canDispatch`/`canConsult`/`authorizedDirs`/`skills`/`currentSessionId`）+ `cabinet.yaml` schema 严格字段白名单校验 + `expectedRevision` 乐观并发锁 + 原子写（损坏大声报错绝不用空表覆盖）+ **安全克隆纯函数**（只拷贝人设/模板/技能/建议节律，强制剥离私有记忆、凭据、`sessionId` 与活跃日程）+ 可调 `dataDir`/`deskDir` 路径校验（禁插件源码/`sessions/`/凭据目录，含工程 `AGENTS.md`/`.git` 返回温和警告）+ 6 种日程 `kind` 的 camelCase→snake_case 映射与临界过期一次性提醒防 `not_future` 夹逼纯函数 + 长会话与更换 `deskDir` 通用 6 步轮转状态机（B1）；
  - `brain/`：幂等种子初始化器（首次缺席时由 `seeds/default-showcase/` 种出示范 4 席与 `desk/{README.md,deliverables/,inbox/}`，绝不覆盖用户修改）+ 4 室文件脑读写（`USER.md`、`shared/MEMORY.md`、`commitments.md`、`conflicts.json`、`confidential/`、`advisors/<seatId>/{SOUL,MEMORY,topics}`）+ **48 行纯 JS 中文 2-gram 词法召回**（只返摘要行，B6）+ **200 行/25 KB 增长守卫（纯同步同时覆盖 `write` 与 `edit`：对 `edit` 同步读盘模拟替换后校验净收缩或未超限，P2-2）** 与 75%/90% 预警（B7）+ **102 行无工具防注入复盘 prompt**（B6）+ 外部污染封顶与冲突冻结队列（B7/B10）+ 承诺带原话/来源 session 锚点与同轮幂等去重（B4）；
  - `ifc/`：三档静态密级 + 会话污点跟踪（`untrustedInput` / `confidentialRead`，支持子代理按 `parentSession` 向上追溯）+ **纯同步共享函数 `checkHardGuard`**（满足 `ToolGuard` 同步签名约束；读取 Host 同步缓存的各会话固定 `cwd` 并在省略 `path` 时默认按该 `cwd` 校验；所有路径经同步 `realpathSync` / 最近存在祖先解析真实路径后比对，杜绝软链穿透；全覆盖 `read` / `read_image` / `write` / `edit` / `glob` / `grep` / `working_directory` / `present` / `verify_deliverable` / `read_document` / `cabinet_calc` 及 `mcp__*` 浏览器工具；全席硬拒 `<dshHome>/.credentials*`、`~/.ssh`、`~/.aws`、`~/.gnupg` 与 `mcp__*` 的 `file:` URL / 未授权上传路径；对 `cabinet-external` 硬拒读 `<dshHome>/sessions/`、`confidential/`、其他幕僚目录及未显式授权外部路径）+ 跨界审批裁决 + 直线审批管道 + 单轮持久化写三档预算门（B13）+ 三段式拒绝文案 `[拒绝原因 / 影响范围 / 怎么改]` + 外部数据边界包裹与外发 `unknown` 禁重试规范（B11/B13/B14）；
  - `verify/`：整合抢救的 `delivery/reader.ts`、`arithmetic-gate`、`citations`（增强页码/章节锚点）、`memo-gate`、`SafeBoundaryFs` 与源文件脏变更检查（B15）。
- **交付物 B：极薄 DSH 桌面适配层宿主半（`packages/dsh-smart-assistant/`，目标 ~1,100–1,500 行）**
  - `cordis.patch.yml`：
    - **Host 拆为两行保活 Headless（P1-4）**：通用核 `cabinet-host`（支持 `config.dataDir` 与可选 `config.deskDir`，承载文件脑 + `checkHardGuard` 双防线 + `verify_deliverable` + `read_document` + `cabinet_calc`，Web 与 `dev-task` Headless 皆可独立激活）+ Web 专有行 `cabinet-roster`（`inject: ['sessionController', 'workspaceRegistry', 'schedule']` 承载根会话绑定、6 步轮转与 `cabinet_ask`，在 `tools/dev/overlays/profile-patch-headless.yml` 中显式置 `disabled: true`）；
    - **全局禁用 `tool-working-directory` 与内置 4 编程预设**（记入覆盖台账）；**绝不在 `cordis.patch.yml` 中重复挂载目录选择器包（已由 `web-app` 的 `directory-picker-auto` 动态托管）或将 `office-to-pdf` 冒充工具写进预设 `plugins:`（它已是 `web-app` 自带右栏预览 Host 服务）**；`@deepseek-ai/dsh-skill-office` 不作无条件核心行（仅在具备受限本地执行能力的席位按需启用并带 `disabled: !!js "process.versions.electron !== undefined"` 避让 Desktop `desktop-office`）；
    - **3 档物理预设**（`cabinet-general` / `cabinet-external` / `cabinet-sealed`，默认 `cabinet-general`）：
      - **`cabinet-external`**：挂载 `tool-web`、`read_document`（纯只读受围栏保护的文档提取工具，支持无 Shell 精读研报并输出页码/行号）与 `verify_deliverable`；物理不挂 `tool-bash`、`tool-pwsh`、`tool-session-query`；`tool-subagent` 严禁配置 `agentPreset`/`allowedAgentPresets`；浏览器能力按独立可选 overlay 在 `isolate: { browserUse: true }` 组内**成对挂载 `@deepseek-ai/dsh-browser-use` + `@deepseek-ai/dsh-experimental-browser-use-playwright-mcp`** 且**硬锁 `mode: 'launch'`（`--isolated` 空白实例，严禁 `attach` 日用浏览器）**；
      - **`cabinet-sealed`**：挂载 `fs`、`read_document`、`verify_deliverable` 与**默认无网确定性本地算术/表格工具 `cabinet_calc`**（受限 Node `vm` 或剥离网络/代理的受控执行，仅读写授权目录与 `<deskDir>/deliverables/`）；**物理不挂 `tool-web`、不挂浏览器、不挂跨库 `tool-session-query`、默认不挂通用 `tool-bash`/`tool-pwsh`**（因 DSH 原生 `sandbox-local` 全平台均不断网！若 Linux/macOS 确需本地 CLI/Python 核算，须在 `isolate: { shell: true, sandbox: true }` 内配置断网 `runnerCommand` + `runnerFailureSignatures`——Linux 直传 `bwrap --unshare-net`，macOS 经薄包装脚本把 bwrap 参数转译为 `sandbox-exec` `(deny network*)`；Windows 等无内核断网平台保持禁用裸 Shell 或逐条审批且不宣称物理断网）；`tool-subagent` 严禁切出预设；
      - **`cabinet-general`**：挂载 `fs`、`tool-schedule`、`read_document`、`verify_deliverable`、由 `cabinet-host` 基于内置 `ctx.sessionQuery`（`openAt: first-search`）注册的受控 `session_recall`（不引入非闭包的 `@deepseek-ai/dsh-tool-session-query`，且对外部源结果自动打污点），以及仅对声明 `canDispatch: true` 的协调席动态挂载的 `cabinet_ask`；
  - `seeds/default-showcase/`：开箱示范模板（4 席高管编成 `chief`/`secretary`/`research`/`finance` 的 `SOUL.md` 与名册骨架 + `USER.md` 模板 + `desk/` 起步文件）；
  - `host/roster-bridge.ts`（挂于 Web 专有 `cabinet-roster` 行）：
    - 数据驱动 1 席 = 1 原生根会话绑定（建于 `<deskDir>/`，默认 `<cabinetHome>/desk/`），用 `ctx.agents.list()` 查活跃态、**走 `sessionController` 安全冷唤醒（禁 `ctx.agents.resume()`，B2；显式处理 `resolveAgent(sessionId)` 的 `{ agent } | { error }` 联合返回与意外归档会话）**；
    - **`cabinet_ask` 按声明单跳与防死锁（P1-1 + P1-4）**：经 `agent.ctx.tools.register` 仅挂载在声明 `canDispatch: true` 的席位作用域且校验 `canConsult` 权限；自定义消息源 `kind` 在 v4 `MessageSourceMap` 声明合并中**交叉 `& ContextFormed`**；携带唯一 `dispatchId` 精确关联回执（B1）；投递前完善 `busy` 判定（`running` / 未决 `approval/asked` / 未决 `ask_user_question` / 非空 `inbox` → 返回结构化 `busy_with_user`）；`wait: true` 期间经 **`ctx.on('session/event', ...)` 同时监听目标会话的 `approval/asked` 与 `tool/call`（`name === 'ask_user_question'`）待决交互**，任一触发或超过 `90s` **即刻返回 `{ status: 'awaiting_principal_in_advisor_session', to, sessionId, reason }`**（保留后台继续执行与 `dispatchId` 追踪），由发起席提示高管点击左侧栏亮橙点幕僚处理，彻底消灭前台盲等死锁；
    - **6 步幂等会话轮转 & `deskDir` 无损搬家协议（P1-1 + Q3）**：① 先幂等调 `const ws = await ctx.workspaceRegistry.create(targetDeskDir)` 拿到 `ws.id` → 调 `sessionController.create({ workspaceId: ws.id, agentPreset })`（绝不同时传 `workspaceId` 与 `cwd`）→ 立即调 `sessionController.rename({ sessionId: newId, title: seat.displayName })` 锁定席位名（防 `session-title-first-prompt-llm` 首句改名），并将轮转前复盘摘要写入 `MEMORY.md` → ② `workspaceRegistry.pinSession(newId)` 置顶 → ③ `ctx.schedule.list({ sessionId: oldId })` 读取周期与未触发一次性日程，经纯转换函数将 6 种 `kind` 从 camelCase 转为 `schedule.create` 所需 snake_case（`after` 转为绝对 `at: record.scheduledAt` 避免重置倒计时；若一次性 `scheduledAt <= now + 2_000ms` 自动顺延夹逼至 `now + 5_000ms` 防 `not_future` 抛错）并逐条重建 → ④ 确认落盘后逐条 `ctx.schedule.delete` 清空旧会话日程 → ⑤ 乐观并发锁 + `tmp + rename` 原子更新 `cabinet.yaml`（同步更新 `deskDir` 与 `currentSessionId`）→ ⑥ `workspaceRegistry.archiveSession(oldId)` 安全归档（无活跃日程零报错，历史全文保留于 `session-query-sqlite`）；
  - `host/ifc-hooks.ts`：
    - **Host 级统一注册 + 子代理追溯 + 同步 `cwd` 缓存（P0-3）**：拦截钩子全部注册在 Host 层而非单会话 `agent.ctx`，同步维护各活跃 `sessionId` 的固定 `cwd` 缓存（源自 `session.header.cwd`），通过 `exec.agent` 反查席位声明（若 `origin === 'subagent'` 则沿 `session.header.parentSession` 向上继承根幕僚密级与污点）；
    - **双重挂载消除误弹窗**：纯同步共享函数 `checkHardGuard` **既在 `'tools/pre-execute'` 最前端返回 `deny`（早于任何 `ask` 弹窗），又同时注册进 `ctx.tools.guard(checkHardGuard)`（不可推翻同步兜底）**；运行时若调用 `tools.restrict` 兜底，必先与 `ctx.tools.schemas(agent)` 求交避免 unknown tool 抛异常；
    - **多根写放行与预算门**：内化 109 行五条件 `WriteApprover`（仅放行该席位显式授权读写目录的 `write`/`edit`，`bash` 永不自动放行，B12）+ `'tools/post-execute'` 本轮写预算提醒与即刻纠偏（B13，绝不用 `agent.inject()`）；
  - `host/brain-hooks.ts`：`ctx.systemPrompt` 每会话冻结一次 Hot Memory 快照吃满 Prompt Cache（B8）+ 子代理跳过记忆渲染（B6）+ **后台防污染记忆巩固改为三大活跃时机触发（P2-1：① 6 步轮转归档旧会话前、② 日程席每日晚间收口任务、③ 轮次结束后的空闲防抖定时器且仅当 `ctx.fiber.state === FiberState.ACTIVE` 时才发无工具复盘 LLM 请求；`agent/disposed` 仅借 `ctx.effect` 排空已在途落盘写，绝不在关机态新发网络请求）** + v4 `MessageSourceMap`（交叉 `& ContextFormed`）声明合并；
  - `host/verify-tool.ts`：注册 `verify_deliverable`、受围栏保护的纯只读 `read_document`（面向 `.pdf`/`.docx`/`.xlsx`/`.pptx` 提取带页码/行号文本）与面向 `cabinet-sealed` 的无网确定性算术工具 `cabinet_calc`（按预设档自动挂载，不写死席位名）。
- **S1 验真与提交锚点**：
  - `cabinet-core` 全量单元 + 对抗单测（中文 2-gram、污染封顶、冲突冻结、`MEMORY.md` 同时拦 `write`+`edit` 增长、幂等种子不覆盖已有文件、席位安全克隆剥离私有状态、`deskDir` 路径越界拦截与 `AGENTS.md` 警示、纯同步 `checkHardGuard` 防 `working_directory`/省略 `path`/软链穿透/`read_image`/`mcp__*` `file://`、子代理沿 `parentSession` 继承密级与污点、`WriteApprover` 拒 `bash`、重复升权不去重、`checkHardGuard` 先于 `ask` 生效、6 步轮转 camel→snake 转换与 `not_future` 夹逼、`cabinet_ask` 经 `'session/event'` 遇 `approval/asked` 或 `ask_user_question` 即刻解绑、`cabinet_calc` 断网确定性算术）；
  - 隔离 dev home `pnpm start` 与 `pnpm dsh --profile dev-task` 双真机冒烟 + `pnpm check` 全绿，提交 S1 锚点。

---

### Phase 3：垂直切片 S2 —— 极薄原生桌面 UI（<1,000 行）+ 可选轻外挂验证

- **原则**：100% 消费 `vendor/dsh` 原生槽位，**零 DOM 魔改**，总客户端源码严格控制在 `<1,000` 行。
- **4 处原生槽位贡献**：
  1. `sidebar.session.row.leading`（~40 行）：按名册配置动态渲染各活跃幕僚头像与色标，有运行/未读/待审批时自动让位给原生指示灯；
  2. `sidebar.session.row.hover` + `sidebar.workspaces.session.menu.item`（~120 行）：悬停卡显示席位职责/隔离档/下次日程，原生 `...` 菜单挂「开启新篇章（触发 6 步轮转）」；
  3. `sidebar.panellist` + 主面板「幕僚与档案（Cabinet）」（~450 行）：一屏看全部席位状态、一键直达、**可视化管理席位（新增 / 安全克隆 / 重命名 / 调档 / 停用）** + **注入宿主 `uiWorkspace` 服务调 `ctx.uiWorkspace.pickDirectory()`（远端/SSH `browse` 不可用时降级 `ctx.uiWorkspace.listDirectory()` + 路径手填框）调整干净工作台 `deskDir`（一键无损迁日程搬家）及按席位管理显式授权业务目录** + 直编 `USER.md` / `MEMORY.md` / `commitments.md` + **可视化裁决 `conflicts.json` 冲突二选一** + 只读查看 `ifc-approvals.jsonl` 审计流水；
  4. 右栏 `SourceLinkedReader`（~350 行，**P1-2 两阶段注册 + 窄栏适配**）：严格按 `ui-sidebar-right` 契约先 `ctx.sidebarRightTabs.register(...)` 再注册 session 级 keyed slot `sidebar.right.pane.tab`；针对原生右栏 ~360px 窄宽采用**上下分段或顶部双 Tab（「核验结论与事实」↔「算术表与原文行号」）**，支持利用右栏展开/宽屏视图；且因主区域打开全局面板（`activePanelId !== null`）时宿主强制隐藏右栏，从 `Cabinet` 总览页点击某交付物溯源时须**先调 `ctx.uiWorkspace.openSession(seatSessionId)` 切回对应幕僚会话，再调 `ctx.sidebarRight.openTab(...)` 展开阅读器**。
- **可选体验外挂兼容性冒烟（独立于核心，随时可拔）**：
  - 在隔离 profile 验证 `@nagi-ovo/dsh-visualize`（仅放行 `sealed`/`general`）、`dsh-plugin-notify-sounds` 与 `@deepseek-ai/dsh-experimental-voice-input-bundle` 作为独立插件加装无冲突、卸载零残留。
- **S2 验真与提交锚点**：客户端单测 + CDP 预检无控制台报错 + `pnpm check` 全绿，提交 S2 锚点。

---

### Phase 4：3 个真实高管桌面剧本验收 + 干净环境分发闭环 + 收口

- **3 个端到端真机剧本验收（真跑 LLM + 桌面交互）**：
  1. **剧本 1 · 跨席调研与防泄密**：在首席会话输入虚构高管机密背景，请托调研官上网查竞品 → 验证命中 Lite-IFC 弹原生审批卡（展示摘要+哈希、无永久允许）；调研官尝试省略 `path` 搜索、读 `<dshHome>/sessions/` / `read_image` / 软链 / 凭据文件（或选装隔离浏览器访问 `file://`）均被纯同步 `checkHardGuard` 当场硬拒（且不误弹审批卡）；调研官派生的子代理同样继承读围栏；通过只读 `read_document` 精读研报交付带页码/行号溯源证据包且模拟网页注入无法沉淀进长期记忆；
  2. **剧本 2 · 严肃经营核算、无网算术与审批防死锁**：将外部业务文件夹中的本地 CSV/Excel 授权给财务官做敏感性与 ROI 测算，由首席通过 `cabinet_ask({ wait: true })` 触发一次需财务官人工确认（审批或 `ask_user_question`）的动作 → 验证首席不盲等死锁、立刻提示高管切去亮橙点的财务官点一次确认；财务官无外网工具且经 `cabinet_calc`（或 OS 断网沙箱）硬算并验证外联被物理阻断、通过 `verify_deliverable` 零算术误差、右栏窄宽 Tab 清晰对照原文行号核验（从 `Cabinet` 总览页点击可平滑先切会话再开右栏）；
  3. **剧本 3 · 承诺不插话、席位克隆、工作台换目录与 6 步轮转**：随口对秘书交代 2 项待办并设近期定时提醒，切去其他席位工作；给出一条与旧偏好矛盾的新要求；通过面板安全克隆 1 个新自定义席位（如「法务顾问」选 `sealed`）并借 `ctx.uiWorkspace.pickDirectory()` 更换干净工作台 `deskDir` 到新目录（触发 6 步轮转） → 验证提醒只进秘书席绝不打断专业会话、矛盾冻结进 `conflicts.json` 等人二选一、克隆席零代码立刻生效且未带入原席私有记忆、更换 `deskDir` 后全部活跃席位按新 `workspaceId` 建会话且锁住席位名不被首句改写、周期与临界一次性日程零丢失、旧会话干净归档且历史仍可搜。
- **干净环境分发闭环**：跑 `pnpm export-dist` + `bootstrap.mjs` 干净 `assistant` profile（及模拟旧 `selectedDefault: assistant` 升级与 `--cleanup-legacy`）安装冒烟，验证 `lib/` 零残留 `cabinet-core` 导入、零外部实验包缺失崩溃、一条命令安装绿灯通过。
- **收口合流**：补齐 `notes/implemented/` V2 正式决定 note，把 `v2/cabinet-pivot` 快进合入 `master`，归档本收口卡与 `261127` 研究专题。

---

## 验收标准

1. **V1 历史完整可追溯**：Git 附注标签 `archive/v1-pre-cabinet-pivot` 存在且可完整检出切代前全部 V1 代码、文档、门禁与历史笔记；V2 版本 Tag 门禁显式豁免 `archive/*`。
2. **HEAD 历史噪声清零**：除 `notes/rejected/` 浓缩复盘与本轮 `_backlog/` 外，`git grep -iE 'openviking|dsh-superagent|tickets\.db|product-sidebar|operating-ledger' -- packages/ tests/ checks/ docs/` 命中数为 **0**；`vendor/thirdparty/` 已彻底清空。
3. **代码与门禁体量硬上限**：
   - `cabinet-core` + `packages/dsh-smart-assistant/` 薄适配层总自研核心源码（不含测试与技能/种子文本）控制在 **≤ 4,000 行**（其中前端客户端 **≤ 1,200 行**）；
   - `checks/` 门禁体系从 77 条 10,400 行瘦身至 **≤ 20 条、≤ 2,500 行** 且全绿通过。
4. **纯核独立、零席位硬编码与发布产物自闭**：机械门禁实证 `cabinet-core` 零 `@deepseek-ai/*` 导入、运行时核心代码零示范席位 ID 硬编码；保留外层 `packages/dsh-smart-assistant/` 包名不变；`pnpm typecheck` 绝不污染 `lib/`、`checks/gates/build-freshness.mjs` 通过双端 `tsdown` scratch 字节比对、`lib/**/*.{js,d.ts}` 零残留 `cabinet-core` 说明符；核心 `cordis.patch.yml` 零引用宿主发布依赖闭包之外的实验包、不重复挂载 `directory-picker`、不将 `office-to-pdf` 写进预设 `plugins:`；Headless `dev-task` 无 pending 启动。
5. **三要素与读/网路径物理隔离硬验证（对任意自定义席位生效）**：测试 + 真机实测证明全局 `tool-working-directory` 已禁用；`cabinet-external` 无 `bash`、无 `tool-session-query`，纯同步 `checkHardGuard`（`realpathSync` + 会话 `cwd` 缓存）覆盖 `read`/`read_image`/`write`/`edit`/`glob`/`grep`/`working_directory`/`present`/`verify_deliverable`/`read_document`/`mcp__*`，硬拒 `<dshHome>/sessions/` / 凭据 / `confidential/` / 其他幕僚目录 / 软链逃逸 / `file://` URL（可选浏览器仅限 `--isolated` 空白实例，禁 `attach`）；`cabinet-sealed` 无 `web`/浏览器且默认不挂通用 `bash`（以无网 `cabinet_calc` 或 Linux/macOS OS 断网沙箱实证外联物理阻断）；`cabinet_ask` 仅按 `canDispatch: true` 声明挂载（严格 `hop=1`）；三档子代理禁止切预设并沿 `parentSession` 继承密级与污点。
6. **四条安全、防疲劳与防死锁硬机制通过**：
   - 纯同步 `checkHardGuard` 在 `'tools/pre-execute'` 最前端与 `ctx.tools.guard` 双挂，硬拒动作绝不先弹审批卡；
   - 跨密级 `cabinet_ask` 必弹原生审批卡；`wait: true` 经 `'session/event'` 遇目标幕僚 `approval/asked` 或 `ask_user_question` 即刻返回结构化提醒不盲等死锁；
   - `WriteApprover` 仅放行显式授权读写目录的 `write`/`edit`，对 `bash` 100% 拒绝自动放行；单轮写操作超阈值触发提醒与确认；
   - 外部网页回合不自动写长期记忆、记忆矛盾必进冲突冻结队列、`MEMORY.md` 200 行/25 KB 增长硬拒同时覆盖 `write` 与 `edit`、后台巩固仅在活跃态空闲/轮转/晚间日程触发而关机态零新发 LLM 请求。
7. **4 条 DSH 跨版本护栏 + 防拆会话铁律通过**：机械门禁实证全仓零 `agents.roots()`、零 `agents.resume()`、零 `settings.register()`、零自定义会话 JSONL 事件写入，自定义注入消息走 v4 `MessageSourceMap`（交叉 `& ContextFormed`）。
8. **席位可配置/安全克隆与 6 步轮转/换目录无损验证**：支持零代码新增、重命名、安全克隆（不带入私有记忆/凭据/旧会话/活跃日程）与停用席位；执行「开启新篇章」或「更换干净工作台 `deskDir`」后按 `workspaceId` 建会话并 `rename` 锁席位名、置顶展示、6 种日程 camel→snake 无损迁移（含临界过期一次性任务防 `not_future`）、旧会话零报错归档且旧历史可检索。
9. **缺省有货、可调干净工作台与原生体验完整**：首次启动幂等种出示范 4 席与 `desk/` 起步结构且绝不覆盖已有修改；`dataDir`/`deskDir` 支持配置与面板经 `ctx.uiWorkspace.pickDirectory()`（远端降级 `listDirectory`）更换，对插件源码/凭据目录硬拦截、对含工程 `AGENTS.md` 目录温和警示（BUG-003 免疫）；`ui-sidebar` 未被禁用，活跃席位原生根会话置顶展示；右栏 `SourceLinkedReader` 按两阶段契约注册、在 ~360px 窄宽下可读无挤压且从全局 `Cabinet` 面板点击可自动切回会话再展右栏。
10. **可选外挂拔插无副作用**：`@nagi-ovo/dsh-visualize`、`dsh-plugin-notify-sounds`、`@deepseek-ai/dsh-experimental-voice-input-bundle` 与成对可选浏览器扩展（`dsh-browser-use` + `dsh-experimental-browser-use-playwright-mcp` `--isolated`）装入可用、不装时核心 100% 正常。
11. **3 个真实高管桌面剧本全部通过**：跨席防泄密与文档精读、严肃经营核算（无网算术）与防死锁、承诺不插话 + 席位克隆 + 换目录 6 步轮转三剧本均在隔离 dev home 真机录得通过证据。
12. **构建、测试、门禁与干净环境分发全绿**：`pnpm typecheck && pnpm build && pnpm test && pnpm verify` 与 `pnpm export-dist` + `bootstrap.mjs` 干净 `assistant` profile（含旧 `selectedDefault: assistant` 平滑升级与 `--cleanup-legacy`）安装冒烟全绿。

---

## 风险矩阵与回退机制

| 风险 | 发生阶段 | 影响 | 预防与精确回退手段 |
|---|---|---|---|
| **R1**：仓内 monorepo link 掩盖缺失依赖（“仓内绿、发包崩”） | Phase 0 / 4 | 干净 profile 无法启动 | **Phase 0 强制跑双轨验真**（含 `pnpm pack` + 干净临时 profile 安装与 `dev-task` 无头冒烟）+ 核心零硬编码实验包/非闭包包 + 双端 `tsdown` 新鲜度与 Gate ⑫ 扫 `lib/` |
| **R2**：`cabinet-external` 借 `working_directory`、`read_image`、软链或 `browser-use` 绕过读围栏；或 `cabinet-sealed` 借原生 `bash-sandbox` 外联公网 | Phase 0 / 2 | 致命三要素重新合体 | 禁用 `tool-working-directory`；纯同步 `checkHardGuard`（`realpathSync` + 会话 `cwd` 缓存）全覆盖所有读/写/搜/`mcp__*`（拒 `file://`）；可选浏览器禁 `attach` 仅 `--isolated`；`cabinet-sealed` 默认无通用 `bash` 改用无网 `cabinet_calc`（或 OS 断网沙箱）并在 Phase 0 实测断网 |
| **R3**：先弹审批卡后被 `guard` 拒、`cabinet_ask(wait:true)` 遇审批/提问死锁，或从总览页点右栏阅读器被宿主隐藏 | Phase 2 / 3 | 严重体验故障 | 纯同步 `checkHardGuard` 双挂（`pre-execute` 最前 + `tools.guard`）+ `cabinet_ask` 经 `'session/event'` 监听 `approval/asked` 与 `ask_user_question` 即刻解绑 + 总览页点核验先 `openSession` 再 `openTab` |
| **R4**：会话轮转误删日程、会话掉进 `Ungrouped`、首句把席位名改掉或一次性提醒抛 `not_future` | Phase 2 | 秘书日程蒸发或侧栏错乱 | 严格执行升级后 6 步顺序协议（先 `workspaceRegistry.create` 拿 `workspaceId` 建会话并 `rename` 锁名 → 6 种 `kind` camel→snake 转换并对临界过期 `+5s` 夹逼重建 → 确认落盘清旧日程 → 安全 `archiveSession`） |
| **R5**：Phase 1 硬清场遗漏客户端底层模块/入口桩、`checks/release/*`、`build-freshness.mjs` 或旧 `selectedDefault: assistant` | Phase 1 | 阻断无菌地基锚点或升级崩溃 | Phase 1.2 补救 `delivery/reader.ts`、`chrome/{runtime,i18n,theme}.ts`、精简 `home/types.ts` 与过渡入口桩；Phase 1.3 同步改 `checks/release/*` 与 `setup.sh`/`bootstrap.mjs` 剥离旧 `selectedDefault`；Phase 1.4 同步改双端 `tsdown` 新鲜度门禁 |
| **R6**：大手术中途方向回滚或需查证 V1 某段旧实现 | 任意阶段 | 资产丢失焦虑 | `archive/v1-pre-cabinet-pivot` Tag + `master` 保护分支双重兜底；任意旧文件随时 `git show archive/v1-pre-cabinet-pivot:<path>` 只读调取，零损失 |

---

## 关闭条件

- Phase 0 双轨验真已获 GO，正式决定已改写升格落盘于 [2026-11-28-v2-cabinet-epoch-cutover.md](../../../notes/implemented/architecture/2026-11-28-v2-cabinet-epoch-cutover.md)；
- Phase 1–4 全部交付并获实跑证据，完成 `审查：agent` 与全量验证闭环后，本卡已翻 `status: 已结` / `可关闭：是` 并随 `261127` 研究专题归档。
