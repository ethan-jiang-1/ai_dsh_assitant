# V2 纪元切代决定：同仓 Git 硬切代（路线 B）与 `Option 5 + 3` 可配桌面幕僚团

日期：2026-11-28 · 状态：**implemented**（Phase 0–4 全阶段验收闭环，完整切片台账已归档于 [261127-v2-cabinet-epoch-cutover-plan.md](../../_backlog/_archive/settled_issues/261127-v2-cabinet-epoch-cutover-plan.md)；被否决方案与防复犯复盘见 [2026-11-27-v1-pivot.md](../rejected/2026-11-27-v1-pivot.md)）

## 问题与动机

V1 围绕 `vendor/thirdparty/openviking`（外置 Python 记忆服务 + 云端 VLM + 检索遮蔽盾）与 `vendor/thirdparty/dsh-superagent`（工程工单派活引擎 + `tickets.db` + 短命无态 Worker）演化出约 13.6 万行代码/测试/77 条强耦合门禁/过程文档与禁用原生 `ui-sidebar` 的重型自绘外壳，与「企业/高管桌面 Personal Agent」（`P1–P3` / `O1–O6`）存在四处结构错位：
1. **心智错位**：高管期待长期共事的具名幕僚，而非反复开单结单的外包工单流水线；
2. **安全重心错位**：未能物理拆散「私密数据 + 不可信外部输入 + 外发/Shell 执行」致命三要素，且 DSH 原生 `fs-sandbox` 不拦读、原生 `sandbox-local` 全平台均不断网；
3. **部署与噪声税**：外部重服务与 77 条 V1 门禁导致维护上下文严重串味、干净 profile 发包脆弱；
4. **演进锁死**：业务逻辑与 DSH 宿主 API 深度耦合，阻塞未来 IM 渠道或独立控制面复用。

## 已落地决定（Q1–Q3 + 路线 B）

1. **路线 B · 同仓硬切代与无菌地基（Phase 1）**：
   - 原地抢救并去耦 `SafeBoundaryFs`、`DeliverableReader`、算术/引用/备忘录核验、`SourceLinkedReader`、`MarkdownSafe` 与 12 篇纯英文高管技能；
   - 一次性移除外置错配第三方底座、V1 自绘外壳/工单运行时、旧测试快照与历史过程文档，将 V1 强耦合门禁瘦身为 **16 条 V2 精兵门禁（1,352 行）**。
2. **Q1 物理分层与发包自闭（Phase 1–2）**：
   - 内部零 `@deepseek-ai/*` 依赖纯核 `packages/cabinet-core/`（`private: true`），涵盖 `safety/`、`roster/`、`brain/`、`ifc/`、`verify/`；
   - 保留外层分发包名 `packages/dsh-smart-assistant/`（升 `0.2.0`），构建期通过 Node `tsdown`（`deps.alwaysBundle: ['cabinet-core']` + `dts: { resolve: ['cabinet-core'] }`）将纯核 JS 与 `.d.ts` 完整自闭内联进 `lib/`，浏览器端经 `tsdown` 打出 classic-script IIFE `lib/client/index.js`；`pnpm typecheck` 改纯 `--noEmit` 绝不污染 `lib/`。
   - **实测负知识（防复犯）**：`tsdown` 切忌在导入 `sessionController`/`typert` 大型类型图后保留 `dts: { eager: true }`——`eager: true` 为每个源文件起独立 TS 程序会触发 4 GB 堆 OOM；改为共享程序的 `dts: { resolve: ['cabinet-core'] }` 后构建稳居 ~1–3s 且 `lib/**/*.{js,mjs,d.ts,d.mts}` 保持 0 `cabinet-core` 泄漏。
   - Host 拆为通用 `cabinet-host`（Web + Headless 均激活）与 Web 专有 `cabinet-roster`（Headless overlay 显式 `disabled: true`），全仓严守 4 条 DSH 跨版本护栏（禁 `agents.roots()`、`agents.resume()`、`settings.register()`、手写会话 JSONL；自定义消息源交叉 `& ContextFormed`）。
3. **Q2 规矩硬守、席位声明式可配可复制（Phase 2–3）**：
   - 1 席 = 1 原生 DSH 根会话，保留原生 `ui-sidebar` / `ui-workspace`；运行时核心零示范席位 ID 硬编码（Gate 1 机械硬守），默认 4 席高管模板仅住 `seeds/default-showcase/`；
   - 固定三档物理预设（`cabinet-general` / `cabinet-external` / `cabinet-sealed`）+ 全局禁用 `tool-working-directory` 与 4 个内置编程预设（记入 [docs/contracts/product.md](../../docs/contracts/product.md) 覆盖台账）；核心零非闭包实验包硬依赖，基于内置 `ctx.sessionQuery` 注册受控 `session_recall`；
   - 纯同步 `checkHardGuardSync` 在 `'tools/pre-execute'` 最前端与 `ctx.tools.guard` 双防线挂载并沿 `parentSession` 覆盖子代理；`cabinet-sealed` 物理无外网工具且默认无通用 Shell，配零网络 `node:vm` 确定性 `cabinet_calc`；`cabinet_ask` 仅动态挂载于 `canDispatch: true` 席位，遇 `approval/asked` 或 `ask_user_question` 即刻解绑防死锁；
   - 安全克隆强制剥离 `currentSessionId`、私有 `MEMORY.md`、`authorizedDirs`、`canDispatch`/`canConsult` 与活跃日程；「开启新篇章」与更换 `deskDir` 复用 6 步幂等轮转协议（camelCase→snake_case + 临界过期 `+5s` 夹逼）。
4. **Q3 极薄原生桌面 UI 与可调干净工作台（Phase 3）**：
   - 全客户端源码 `packages/dsh-smart-assistant/src/client/` 严格收口于 **`<1,000` 行**（零 DOM 魔改），100% 消费原生槽位（`sidebar.session.row.leading`、`sidebar.session.row.hover`、`sidebar.workspaces.session.menu.item`、`sidebar.panellist` + `main[key='cabinet']`、两阶段 `sidebarRightTabs` + `sidebar.right.pane.tab`）；
   - 认证管理路由 `/api/cabinet.*` 经 `ctx.connection.fetch.register` 挂在 Web 专有 `cabinet-roster` 内，工作台目录支持宿主 `ctx.uiWorkspace.pickDirectory()` 与远端 `listDirectory()` 降级浏览，右栏 `SourceLinkedReader` 适配窄宽双 Tab 并支持从 `Cabinet` 总览页先 `openSession` 后 `openTab`（P1-2）接力。

## 最终实跑验收证据（2026-11-28 切代验收时点快照，Phase 0–4 全绿）

- **门禁、测试与体量**：`pnpm check` 100% 绿（`tsc --noEmit` 0 错；14 个 Vitest 套件 / 53 项测试全过；16 条精兵门禁 + `wiring` 共 17/17 通过）；V1 历史噪声 `git grep` 返回 **0 命中**；前端客户端 **953 行**（`<1,000`），`checks/gates + checks/verify` **1,352 行**（`<2,500`）；总自研源码较 V1 13.6 万行削减 **94.7%**（`cabinet-core` 4,196 行含零依赖 Office/PDF 只读解析与抢救安全核 + 宿主适配 ~2,114 行 + 客户端 953 行）。
- **3 个高管桌面真机剧本（隔离 `dev` Web + 真实 DeepSeek LLM + 无头 Chrome CDP）**：
  1. **跨席调研与防泄密**：`research`（`cabinet-external`）读取 `.credentials.yaml` 与指向 `shared/confidential/` 的软链均被同步 `checkHardGuardSync` 硬拒且零误弹窗、机密字符串零泄漏、`read_document` 正常精读且网页注入未污染 `MEMORY.md`；`chief` 调 `cabinet_ask` 命中 Lite-IFC 审批门并落盘 `audit/ifc-approvals.jsonl`；
  2. **严肃经营核算与离线算术**：授权外部业务目录给 `finance`（`cabinet-sealed`），`cabinet_calc` 离线确定性算出 `net = 420` 且确认 `typeof fetch === "undefined"`、`verify_deliverable` 返回 `VERIFIED OK (figures=3, 0 issues)`，无头 Chrome 从 `Cabinet → 交付物` 两步切会话展开右栏 `SourceLinkedReader` 并高亮 `L2: revenue,1420`；
  3. **承诺不插话、冲突裁决、安全克隆与 6 步换目录轮转**：`secretary` 经原生 `schedule_create` 建定时提醒且零打扰 `finance`；Chrome 面板可视化裁决 `conflicts.json` 并落盘 `shared/MEMORY.md`；安全克隆第 5 席 `legal-counsel` 零私密/授权目录泄漏；更换 `deskDir` 触发全部 5 席 6 步轮转且 `secretary` 活跃日程零丢失迁移，浏览器 `consoleProblems: 0`、`exceptions: 0`。
- **干净环境分发与可选轻外挂闭环**：`pnpm export-dist` 14/14 过（49 项、17 具体 peer、7 个 `lib/` 文件 0 泄漏）；`pnpm release-smoke` 全绿（含 `engines.dsh` 拒收、Headless 与 Web 干净装包）；`bootstrap.mjs` 实测干净安装 + 旧 `selectedDefault: assistant` / 预 0.2.0 块升级剥离 + `--cleanup-legacy` 清理全绿；`@deepseek-ai/dsh-experimental-voice-input-bundle`、`@nagi-ovo/dsh-visualize@0.1.10`、`dsh-plugin-notify-sounds@1.9.7` 均独立加装无冲突、卸载零残留。
