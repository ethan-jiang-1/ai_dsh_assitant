---
status: 已结
opened: 2026-12-05
---

# 收口：终结「补丁跑步机」——宿主拆解、结构防呆、客户端脱敏与真接缝验证体系建设

> 立卡：2026-12-05 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：[2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md](../../../notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md) ｜ 审查：agent — 验收标准 1–6 与全量地板实测全绿，阶段收口 Agent Note 体检清零 ｜ 可关闭：是

> 来源：基于 2026-12-01 至 2026-12-05 连续漏出的 255 项缺陷（`BUG-118`–`BUG-394`）完成的一阶取证与二阶 Owner 深度复盘（[研究题名页](../research/261205-bug-escape-postmortem-and-defense-architecture/README.md) · [一阶取证](../research/261205-bug-escape-postmortem-and-defense-architecture/261205-git-and-bug-escape-forensics.md) · [一阶反思](../research/261205-bug-escape-postmortem-and-defense-architecture/261205-defense-reflection-and-roadmap.md) · [Owner 二阶复盘](../research/261205-bug-escape-postmortem-and-defense-architecture/261205-owner-second-order-diagnosis.md)），经维护者确认升级为正式落地实施卡并静默自主全量收口；持久架构与验证决策已沉淀至 [薄宿主单责协调、结构防呆与真接缝验证转向](../../../notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md)（已挂回 `docs/architecture.md` 与 `docs/testing.md` 活拥有者文档）。

---

## 外部结果三要素

- **触发**：全仓测试/门禁/探针代码已达 `34,314` LOC（是 `20,250` LOC 生产代码的 **1.7 倍**），却仍在五天内经由探索测试漏出 **255 个缺陷**（18 P0 / 159 P1 / 78 P2），并在 V5 UX 改版（`0696533`）与 101 项清仓（`72a2829`）之后依然稳定爆出整条核心功能 100% 断链（`BUG-393`/`392`/`379`）与同类漏洞反复复发（`BUG-135→367`、`BUG-139→369/373`、`BUG-158→375/376`）。根本病因已定性为五大结构问题：
  1. **补丁跑步机与双脑上帝对象**：号称「极薄适配层」的 `src/host`（`8,588` LOC）比纯核（`8,496` LOC）还大；仅 `roster-bridge.ts`（`3,650` LOC / 29 个易失内存状态容器 / 243 个方法，独占 50 个 Bug）与 `cabinet-routes.ts`（`1,591` LOC，独占 41 个 Bug）就占全仓超 1/3 缺陷接触点，且每轮修 Bug 净增 50–476 行与新锁 Map。
  2. **客户端与只读宿主壳暗战 + Gate 7b 逆向扭曲**：`theme.ts` 表面 51 行却塞进 **44,180 字节单行压缩 CSS**（20 处 `!important`），客户端贴死 `2,996 / 3,000` LOC（余量仅 4 行），既让 CSS 无法在 `git diff` 审查，又反向挤压错误处理、并发锁与回滚分支。
  3. **AI 循环自证（Circular Self-Verification）**：同上下文 Agent 基于错误上游假设同时写实现与假 Mock 客户端测试（手传 `faceOf('userQuestions')` / `remote`），或跳过真实入口（直调 `setTurnIntent` / 手写 `'09:00:00'`），使真实组合与跨层断链 100% 绿灯漏网。
  4. **单点黑名单补丁替代结构防呆**：8 个 `src/host/` 文件各自裸导 `node:fs`；核验绿标依据曾与席位可写文件混放；记忆落盘多入口分散——导致同类安全/核验漏洞跨波次反复复发。
  5. **浏览器真接缝探针滞后 + 元治理自转**：`cdp:journeys` 停在 V3 的 5 条老旅程，`walk:dirty` 仅跑 `1600×1000` 单视口且缺通用几何碰撞探针；同期过多算力消耗在内部文档元门禁完美化上。
- **用户得到**：一个真正脱离「补丁跑步机」、架构清爽、安全与状态靠结构防呆、前端样式可读可审、跨层接缝由真实组合与多视口确定性浏览器探针兜底的 V2 工程底座——后续每轮功能与 UX 演进不再爆发批量回归与整条链路静默断链。
- **完成条件**：Slice 1–6 全部 `已完成`，`roster-bridge.ts` 拆解瘦身至单责薄编排层、单一安全能力门面与主机核验收据机械落锁、`theme.ts` 展开可读且 Gate 7b 科学重校准、客户端/技能/配置真接缝契约补齐、`cdp:journeys` 升级至 V5 全闭环（J1–J8）且 `walk:dirty` 跑通 4 视口几何不变量、全套 `pnpm check` + 负控 + 实机 CDP + 发版冒烟全绿，文档/技能/决策 note 同步落盘并完成收口归档。

---

## 已知与未决

- **实证基线（截至 `HEAD 4e6c7d9`）**：
  - 生产代码：`packages/cabinet-core/src`（42 文件，8,496 LOC）、`packages/dsh-smart-assistant/src/host`（9 文件，8,588 LOC）、`packages/dsh-smart-assistant/src/client`（24 文件，3,020 LOC，Gate 7b 统计 `2,996/3,000`）。
  - 验证基建：`tests/`（59 文件，22,066 LOC）、`checks/`（34 文件，6,939 LOC）、`probes/`（12 文件，5,309 LOC）。
  - 当前 `roster-bridge.ts`（3,650 LOC）内含 5 块清晰可拆边界：
    1. **Routine & Schedule Sync**（行 1531–1879，~350 LOC，`pendingRoutineRunsBySession` / `currentRoutineRunBySession`）；
    2. **Seat Lifecycle, Rotation & Desk Relocation**（行 1434–1530, 1880–2267，~480 LOC，`rotatingSeats` / `ensuringSeats`）；
    3. **Matter Lifecycle & Pending/Deliverable Reconcile**（行 550–1015, 2315–2593，~740 LOC，`sessionDeliverableDirs` / `latestMatterReply` / `openingMatterLocks` / `pendingMatterTurnSids`）；
    4. **Dispatch & Async Settlement Engine**（行 455–509, 666–716, 1022–1433, 2788–3649，~1,350 LOC，含 650 行 `bindDispatchTool` 与 10+ 易失派单 Map）；
    5. **薄 `CabinetRosterService` 门面与事件路由**（保留 Cordis `Service`、顶层事件分发与协调器组合）。
  - 当前 `src/host/` 中 8 个文件直接 `import ... from 'node:fs'`：`brain-hooks.ts`、`cabinet-routes.ts`、`ifc-hooks.ts`、`inbox-watcher.ts`、`observability.ts`、`roster-bridge.ts`、`service.ts`、`verify-tool.ts`。
  - 当前 `src/client/chrome/theme.ts` 为 51 行 / 44,180 字节（6 行巨型压缩 CSS，20 处 `!important`）；`tsdown.config.ts` 以 `format: 'iife'` 打包浏览器 classic-script。
- **历史 ADR 与否决边界核对**（已查 [`docs/architecture.md`](../../../docs/architecture.md)、[`docs/policy.md`](../../../docs/policy.md)、[`docs/testing.md`](../../../docs/testing.md)、[`docs/contracts/product.md`](../../../docs/contracts/product.md)、[`notes/implemented/testing/2026-11-30-dsh-test-ladder-adoption.md`](../../../notes/implemented/testing/2026-11-30-dsh-test-ladder-adoption.md)、[`notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`](../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md)、[`notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md`](../../../notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md) 与 [`_backlog/triggers.md`](../../triggers.md)）：
  - **绝对红线（不可违背）**：
    1. **严禁触碰 `vendor/dsh/`**（Gate 5 最高宪章）；
    2. **不引入外部重型 Eval 框架、行覆盖率硬 KPI、CI `retry`、在线 Browser Agent 或未校准 VLM 进 PR 阻断门**；
    3. **不禁用原生 `ui-sidebar`（Gate 3）、不重造平行聊天/预览/设置 UI 壳**；
    4. **不新增纯文档/账本类元门禁**（反治理自转；只改/加能直接消灭产品级 Bug 类的结构门禁）。
- **未决项**：无阻塞决策，按本卡 Plan 分 6 个垂直切片静默自主执行并逐片提交锚点。

---

## 方案与取舍

- **为什么按「先拆架构与封结构漏洞 → 解开客户端与 Gate 7b 扭曲 → 补真接缝测试与多视口 CDP → 固化纪律与文档」顺序推进，而不是只补测试？**
  - 先拆 `roster-bridge.ts` 并做 Step-K 状态机失败测试，才能把「补丁跑步机」变成单责可测模块；如果在 3,650 行上帝对象上直接补测试，只是把脆弱耦合焊死。
  - 先把 `theme.ts` 展开并重校准 Gate 7b，才能在后续客户端真边界改造与防错守卫时彻底摆脱「4 行余量逼人省 `try/catch` 与压单行 CSS」的逆向激励。
  - 客户端测试不追求在 `happy-dom` 里把整套 DSH Web UI 模拟一遍（那是低 ROI 假保真），而是把重心放在 **真 `cordis.patch.yml` → 客户端服务契约 + 技能/表单直通真 Schema + 真实 Chrome V5 `cdp:journeys` + 4 视口几何不变量**。
  - 安全与核验用**单一能力门面 + 物理隔离 + 静态禁裸调用**一次根治同类复发，而不是继续往正则黑名单里加特判。
- **显式不做**：
  - 本卡**不改动**终端用户可见的 V5 核心交互范式（不推翻左栏行动看板、暖纸卷宗、原生拍板流），所有改动以「行为保真或更稳健、代码更清晰、接缝真验证」为准则；
  - 不对 `cabinet-core` 引入第三方 PDF/XLSX 重包（维持硬规则 8 零依赖纯核，只强化受限子集与 fail-closed 降级语义）。

---

## 落地执行计划（Plan）

> 自主执行铁律：按 Slice 1 → Slice 6 严格串行推进，**每完成一个 Slice 必须跑通该片最小验证与 `pnpm verify:fast`（或全量 `pnpm check`）后再进入下一片，并在每个绿灯锚点单独 `git add <改动路径> && git commit`**（绝不堆巨型单提交、绝不 `git add -A`）。

### Slice 1 · 拆解 `roster-bridge.ts` 上帝对象 + 异步 Step-K 失败/并发矩阵

- **目标**：打破 3,650 行 + 29 个共享可变容器的「补丁跑步机」，将 `CabinetRosterService` 瘦身为清晰薄编排门面，每个子协调器只拥有自己的状态与锁，并补齐关键异步多步编排的 Step-K 失败回滚与并发重入（single-flight）测试矩阵。
- **改动面**：
  - `packages/dsh-smart-assistant/src/host/roster-bridge.ts`（瘦身目标：**`<= 1,100` LOC**，保留 Cordis `Service` 外壳、对外公开 API 签名 100% 向后兼容、顶层事件路由与协调器装配）；
  - 新建 4 个高内聚子模块（与现有宿主风格一致，纯内部模块，不改变包外部 exports）：
    1. `packages/dsh-smart-assistant/src/host/routine-coordinator.ts`：独占 `pendingRoutineRunsBySession` / `currentRoutineRunBySession` 与 `getRoutines` / `findEnabledInboxRoutine` / `syncRoutineSchedules` / `toggleRoutine` / `runRoutineNow` / `commitRoutineFields`；
    2. `packages/dsh-smart-assistant/src/host/seat-lifecycle.ts`：独占 `rotatingSeats` / `ensuringSeats` 与 `reconcileSeats` / `ensureSeatSession` / `syncSeatPresetOrRotate` / `rotateSeat` / `relocateDeskDir` / `pruneStaleCabinetWorkspaces`；
    3. `packages/dsh-smart-assistant/src/host/matter-coordinator.ts`：独占 `sessionDeliverableDirs` / `latestMatterReply` / `openingMatterLocks` / `pendingMatterTurnSids` 与 `openMatter` / `closeAndArchiveMatter` / `reopenMatter` / `reconcileActiveMatters` / `answerMatterPendingItems` / `syncMatterFromDispatch` / `applyMatterContextAndOriginTaint`；
    4. `packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts`：独占派单记录与异步结算易失状态（`dispatches`、`asyncDispatchIds`、`activeDispatchBySession`、`latestReplyByDispatch`、`pendingSettlements`、`coalesceTimers`、`consecutiveWakes`、`waitingNoticeSent`、`settlementFlushQueues`、`activeWaitCleanups`、`subagentActivationDispatchIds`）与 `bindDispatchTool` / `settleAsyncDispatch` / `flushSettlements` / `waitForSessionTurn` / `interruptOpenDispatchesForMatter`。
  - 新增 `tests/host/coordinator-failure-matrix.spec.ts`：针对 4 个协调器的跨 `await` 关键路径构造 **Step-K 失败注入 + 并发双调用（single-flight）+ 停用/归档级联清理** 矩阵测试（覆盖：`rotateSeat` 步骤 1/2/3/4 报错回滚、`toggleRoutine` `ctx.schedule.create` 失败回滚、`openMatter` 并发去重与失败不留幽灵专事、`cabinet_ask` 派单失败不卡死 `active`、归档/停用席位清理活跃定时器与派单）。
- **关键防坑**：
  - 严格保持 `CabinetRosterService` 所有既有 public 方法名、参数、返回类型与 Cordis `inject` 不变，避免波及 `cabinet-routes.ts`、`src/roster.ts` 与现有全部 host spec；
  - 协调器间通过窄回调接口（`HostBridgeDeps`）通信，禁止子协调器互相持有对方内部 `Map` 引用；
  - 全部 `dispose()` 清理逻辑收口到每个子协调器自带 `dispose(): void`，由 `CabinetRosterService.stop()` 依次调用，确保 HMR-safety 零泄漏。
- **验证**：`pnpm typecheck && pnpm build && pnpm test:spec -- coordinator-failure-matrix cabinet-host-and-roster cabinet-routes cabinet-host-hmr-safety real-loop-replay-and-chaos scenario-transcript && pnpm verify:fast`。

### Slice 2 · 结构性安全防呆：宿主单点能力门面 + 主机私有核验收据 + 复杂格式 Fail-Closed

- **目标**：从「单点修补 + 黑名单过滤」升级为「结构上写不出来」，永久封堵 `BUG-135/367`、`BUG-139/369/373`、`BUG-158/375/376` 与解析器静默错乱类复发漏洞。
- **改动面**：
  - **单一 FS 与记忆写门面**：
    - 新建 `packages/dsh-smart-assistant/src/host/host-fs-gateway.ts`：收口宿主对用户工作台/交付物/席位目录的受控文件读取（统一 `lstatSync` 相对路径基座校验 + 软链越界拦截 + 预设围栏校验）以及唯一记忆写入入口（统一 `withBrainWriteLock` + `normalizeMemoryBullet` + `sanitizeProvenance` + 预算校验）；
    - 让 `verify-tool.ts`、`brain-hooks.ts`、`cabinet-routes.ts`、`ifc-hooks.ts` 的受控读/记忆写路径全部收敛到该门面；
    - 在 `checks/gates/architecture-boundary.mjs`（Gate 2）增加轻量静态守卫：**禁止 `verify-tool.ts` 等工具层绕过统一路径守卫直调 `readFileSync` 读取非内部控制面路径，禁止除 `host-fs-gateway.ts` / `cabinet-core/brain` 之外的宿主文件直接写 `USER.md`/`MEMORY.md`/`commitments.md`**，并在 `tests/checks/v2-gates.test.mjs` 配负例红测。
  - **核验可信边界物理收口**：
    - 梳理 `packages/cabinet-core/src/verify/verification-trust.ts` 与 `packages/dsh-smart-assistant/src/host/verify-tool.ts`：确保宿主核验工具生成的 `host-recomputed` 收据始终带有宿主私有侧车/签名校验或仅由宿主侧存储读出，**绝不允许仅凭席位可写目录下的任意未签 JSON 获颁 `host-recomputed` 绿标**（保留老数据兼容降级为 `seat-declared` 警告）；补回归测试验证伪造/覆盖席位目录文件无法提权。
  - **复杂格式 Fail-Closed 语料加固**：
    - 将 `BUG-367/368/370/371` 暴露的真实畸形样本（稀疏/自闭 `<si/>` XLSX、Unicode `−`/会计括号 `(1,200)`/`5万3千`、超限二进制截断、伪造 `checks[]`）全数沉淀进 `tests/core/helpers/executive-corpus.ts` 与 `tests/core/verify-gates.spec.ts` / `document-reader-limits.spec.ts`，确保超子集样本一律显式降级告警而非静默错位。
- **验证**：`pnpm typecheck && pnpm build && pnpm test:checks && pnpm test:spec -- verify-gates document-reader-limits brain-and-verify ifc-taint-hardening bug-158-proposals bug-167-consolidate-and-ledger && pnpm verify:fast`。

### Slice 3 · 解放 `theme.ts` 44KB 压缩 CSS + 重校准 Gate 7b 消除逆向压缩激励 + 单一 `dshaSurface` 所有权

- **目标**：消除客户端「4 行余量逼人省防御代码 + 单行 5,000 字符 CSS 无法 Review」的 Goodhart 扭曲，同时保持「极薄原生适配、绝不重造平行 UI 壳、严控宿主 `!important` 侵入」的真正架构底线。
- **改动面**：
  - **展开可读 CSS**：将 `packages/dsh-smart-assistant/src/client/chrome/theme.ts` 内 6 行 44KB 压缩 CSS 拆分为格式规范、缩进清晰、逐条可 `git diff` 审查的纯样式数据模块 `packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts`（或按域拆分 `chrome/styles/*.ts` 仅导出字符串常量，确保 `tsdown.config.ts` IIFE classic-script 产物行为逐规则等价，**不得遗漏任何现有 class 名称或响应式规则**）；顺带审计 20 处 `!important`，记录并移除非必要项（不动会影响既有布局的必要项）。
  - **重校准 Gate 7b（`checks/gates/build-freshness.mjs`）**：
    - `countClientSourceLines` 将纯样式表数据文件（`src/client/chrome/theme-styles.ts`）与 TS 逻辑源码分开统计：
      - **TS 逻辑预算**：维持 `<= 3,000` LOC（90% 即 2,700 行预警；拆分 `theme-styles.ts` 后当前逻辑行从 `2,996` 降至舒适水位，给防错、锁与可访问性留出合理空间）；
      - **样式卫生守卫**：对 `theme-styles.ts` 强制检查——① **严禁单行超过 `320` 字符的压缩 CSS 怪兽**（彻底消灭把千行 CSS 塞成 1 行规避统计的作弊通道）；② **`!important` 计数硬上限锁死为当前基线（只降不升）**，防止未来与宿主 DOM 无节制暗战；
    - 同步更新 `packages/dsh-smart-assistant/src/client/index.ts` 顶部注释、`docs/policy.md` Gate 7 表格、以及 `tests/checks/v2-gates.test.mjs` 的 Gate 7b 正反负控单测（含「单行压缩 CSS 必红」「`!important` 超基线必红」「逻辑 TS 超 3,000 必红」）。
  - **客户端 `dshaSurface` 单一所有权确认与守卫**：确保全客户端只有唯一模块/helper 读写 `document.documentElement.dataset.dshaSurface`（加测试与 Gate 2 静态断言防再次出现多组件竞争清理，根绝 `BUG-387` 类回归）。
- **验证**：`pnpm typecheck && pnpm build && pnpm test:checks && pnpm test:spec -- cabinet-ui-slots action-board-and-native-ux reader-and-markdown slot-runtime-integration && pnpm verify`（须核对 `pnpm build` 产物 `lib/client/index.js` classic-script 解析正常、`dsha-classes-defined` 全部存在）。

### Slice 4 · 打破循环自证：客户端/配置真组合契约 + Skill/表单直通真 Schema 校验

- **目标**：根治 `BUG-393`、`BUG-388`、`BUG-379`、`BUG-390`、`BUG-386` 暴露的「同源假 Mock 自证」与「技能/配置/运行时三套脱节」。
- **改动面**：
  - **客户端真运行时契约守卫（`tests/composition/` 或 `tests/host/cabinet-composition.spec.ts` 扩展）**：
    - 读取真实 `packages/dsh-smart-assistant/cordis.patch.yml`、`packages/dsh-smart-assistant/headless.patch.yml`、`tools/dev/overlays/profile-patch-headless.yml` 与 `packages/dsh-smart-assistant/src/client/index.ts`：
      1. 断言 `cordis.patch.yml` 中 `@deepseek-ai/dsh-tool-ask-user` 显式配置 `mode: 'timed'`（防 `BUG-393` 退回 legacy）；
      2. 静态提取 `src/client/` 中所有 `getOptionalService(ctx, '<name>')` / `ctx.<name>` 依赖服务名，断言核心必选或预期服务（如 `sessions`、`remote`、`uiWorkspace`、`sidebarRightTabs` 等）在 `src/client/index.ts` `inject` 声明或明确晚绑定订阅清单中有登记；
      3. 断言 `packages/dsh-smart-assistant/headless.patch.yml` 与 `tools/dev/overlays/profile-patch-headless.yml` 核心禁用条目同源一致（防 `BUG-390` 漂移）。
  - **客户端测试夹具保真化与反假注入守卫**：
    - 抽出共享 `tests/client/helpers/dsh-client-contract-harness.ts`（显式对照 `vendor/dsh` 真实类型与行为边界建模 `userQuestions`/`inbox`/`modelDirectories`/`uiWorkspace` 的默认空态、晚绑定事件与失败路径）；
    - 在 `tests/client/action-board-and-native-ux.spec.ts` 与 `tests/client/slot-runtime-integration.spec.ts` 补齐「服务晚于组件挂载（`BUG-386`）」「`userQuestions` 回答中防连击与失败恢复（`BUG-385`）」「API 报错不写脏现有列表（`BUG-383`）」回归；
    - 在 `checks/gates/architecture-boundary.mjs`（Gate 2）增加客户端集成测试反模式检查（禁止在 `slot-runtime-integration.spec.ts` 之外新增无类型断言的散装假 `remote.userQuestions` 覆盖，或统一走 `dsh-client-contract-harness`），配负例红测。
  - **Skill 文档 & UI 表单 → 真实 DSH Schema 对账测试（`tests/host/skill-and-form-schema-parity.spec.ts`）**：
    - 扫描 `packages/dsh-smart-assistant/presets/assistant/skills/**/SKILL.md` 中的工具调用/参数示例（特别是 `morning-brief` 的 schedule 规则、以及本仓工具示例），直接送入**真实的** `ScheduleService` 规则校验器与工具 Zod Schema 校验；
    - 同步将前端例程表单构造出的 payload（如 `HH:mm` 与 `HH:mm:ss`）直通真实 `CabinetRosterService.toggleRoutine` + `ScheduleService`，确保「技能文案 ↔ 前端表单 ↔ 宿主路由 ↔ 上游 DSH 服务」四端零漂移。
- **验证**：`pnpm typecheck && pnpm build && pnpm test:spec -- cabinet-composition skill-and-form-schema-parity action-board-and-native-ux slot-runtime-integration && pnpm test:checks && pnpm verify:fast`。

### Slice 5 · 升级真实浏览器真接缝探针：V5 `cdp:journeys`（J1–J8）+ 4 视口确定性几何不变量

- **目标**：把 V5 之后的所有高发 UI/UX 交互与响应式碰撞永久冻结为 0 LLM 费用、0 VLM 误报的确定性 Chrome CDP 探针。
- **改动面**：
  - **升级 `probes/cdp/webui-frozen-journeys.mjs`（J1–J5 → J1–J8）**：
    - 保留既有 J1–J5 并确认全绿；
    - 新增 **`J6`（首步深想 + 指派真链路，防 `BUG-392`）**：在主场勾选深想/指派席位后通过真实输入框发出第 1 条消息 → 核验磁盘 `session.v4.jsonl` 首步事件包含 `[Turn Intent Guidance]` 且 UI 发送后清空 `delegateSeatId`；
    - 新增 **`J7`（原生 `ask_user_question` 芯片拍板闭环，防 `BUG-393`/`385`）**：经回放触发专事调用 `ask_user_question`（`timed` 模式）→ 切回主场断言事项卡渲染真实原生选项芯片且 `(推荐)` 预高亮 → 点击选项提交 → 核验防重状态、DOM 更新与磁盘/会话记录；
    - 新增 **`J8`（快捷键平权 + 归档恢复 + 专席双境表面态，防 `BUG-211`/`212`/`220`/`224`/`387`）**：实测 `Alt+Meta+N`（或当前平台对应快捷键）不产生孤儿空白会话、`Alt+Meta+K` 呼出搜索、`Alt+Meta+A` 归档专事后磁盘 `matters.json` 同步变更为 `archived`、从折叠「已归档」重新打开恢复活跃，以及 1v1 专席发送首条消息卸载 Hero 后 `document.documentElement.dataset.dshaSurface` 仍保持 `'specialist'`。
  - **升级 `probes/cdp/webui-ux-walk.mjs`（`walk:dirty` 多视口确定性几何不变量）**：
    - 抽出纯几何探针库 `probes/cdp/geometry-invariants.mjs`（并在 `tests/checks/` 配纯函数单测验证负控必红！），覆盖 **4 个真实工作视口**：`1440×900`（标准宽屏）、`1280×800`（主流笔记本）、`1024×768`（含**打开右栏**状态）、`1024×560`（矮视口**折叠左栏窄轨**状态）；
    - 对每个视口自动校验 4 条通用几何不变量（纯 `getBoundingClientRect()`，不依赖截图）：
      1. 顶栏主标题宽度 `> 24px` 且未被完全挤没（防 `BUG-210`）；
      2. 顶栏/操作栏同级可见交互控件两两交集面积为 `0`（零叠字/重叠，防 `BUG-210`/`230`）；
      3. 角标/状态点不遮挡父图标中心点（防 `BUG-213`）；
      4. 折叠窄轨顶部溢出入口与底部功能区零纵向碰撞（防 `BUG-221`）。
    - 支持 `--viewports` 参数，默认在 `pnpm walk:dirty` 跑通 4 视口（保持快速单实例复用，总耗时可控）。
- **验证**：`pnpm test:checks` + `pnpm cdp:journeys`（J1–J8 全绿、`consoleProblems=0`）+ `pnpm walk:dirty`（4 视口全部几何不变量 + DOM↔磁盘绊线全绿）。

### Slice 6 · 工程纪律固化、文档/技能/ADR Note 毕业与全量地板收口

- **目标**：把这轮二阶反思固化为极简、可执行的工程契约（不增文档类元门禁），并完成全量验证地板与归档收口。
- **改动面**：
  - 更新 [`docs/architecture.md`](../../../docs/architecture.md)：同步 `src/host/` 拆分后的协调器分层（`CabinetRosterService` 门面 + 4 个单责协调器 + `host-fs-gateway`）与状态单一主权表，并直链新落地的架构决策 note；
  - 更新 [`docs/testing.md`](../../../docs/testing.md)：记录「客户端与跨层反循环自证纪律」「V5 J1–J8 冻结旅程与 4 视口几何不变量」「Feature-Exit 独立证伪节奏（小切片交付 + 独立视角 15 分钟证伪 + 当场冻结进 `cdp:journeys`）」，并直链新决策 note；
  - 更新 [`docs/policy.md`](../../../docs/policy.md)：同步 Gate 2（主机单一 FS/记忆写守卫 + 客户端反假注入）与 Gate 7b（逻辑 TS 预算 + 可读 CSS 卫生守卫）口径，并明确「冻结纯文档/账本元门禁扩张」原则；
  - 更新 [`.agents/skills/client-ui-contribution/SKILL.md`](../../../.agents/skills/client-ui-contribution/SKILL.md)：增补「UI 减法与槽位覆盖平权三问（快捷键归属 / 数据源覆盖 / 双向事件闭环）」与「宿主 `!important` 高息债原则」；
  - 新建 1 篇高信号决策 note `` `notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md` ``（精炼记录本次二阶诊断的持久权衡与转向，避免复述流水账），并确保被 `docs/architecture.md` / `docs/testing.md` 双向合法入链（Gate 16 绿）；
  - 执行全量验收地板与阶段收口 Agent Note 体检，将本卡翻为 `已结`、`可关闭：是` 并连同研究目录 `_backlog/research/261205-bug-escape-postmortem-and-defense-architecture/` 一并迁入 `_archive/`。
- **验证（全量收口地板）**：
  - `pnpm check`（`typecheck` + `build` + `test` + `verify` 全绿）
  - `pnpm probe:gates`（全部负控绿）
  - `pnpm pack-parity && pnpm release-smoke && pnpm bootstrap-guards-smoke`
  - `pnpm eval -- --mode replay --metamorphic`
  - `pnpm cdp:journeys`（J1–J8 全绿）
  - `pnpm walk:dirty`（4 视口几何不变量 + DOM↔磁盘全绿）

---

## 验收标准

1. **架构去上帝对象（Slice 1）**：`packages/dsh-smart-assistant/src/host/roster-bridge.ts` 瘦身至 `<= 1,100` LOC，4 个单责协调器各自拥有状态与 `dispose()`；`tests/host/coordinator-failure-matrix.spec.ts` 覆盖跨 `await` 分步失败回滚、single-flight 并发防重与级联清理且全绿。
2. **结构防呆与负控（Slice 2）**：宿主受控文件读与记忆写收敛至单一能力门面 `host-fs-gateway.ts`；核验绿标物理隔离防席位伪造；Gate 2 新增静态防绕过守卫在 `tests/checks/v2-gates.test.mjs` 具备「见过红」负例单测；畸形文档/数字/伪造语料入驻 `cabinet-core` 共享语料库且全绿。
3. **客户端脱敏与 Gate 7b 校准（Slice 3）**：`theme.ts` 44KB 单行压缩 CSS 展开为可读可 diff 的样式模块（无任何超过 320 字符的压缩单行 CSS）；Gate 7b 区分逻辑 TS 行数预算（`<= 3,000` LOC，且拆分后逻辑行低于预警水位）与 CSS 卫生守卫（禁单行压缩 + `!important` 只降不升），配套负例红测全绿；`dshaSurface` 保持单一所有权。
4. **真接缝反循环自证（Slice 4）**：`cordis.patch.yml`（`tool-ask-user` `mode: 'timed'`）→ `src/client/index.ts` 服务注入、以及 `headless.patch.yml` ↔ `profile-patch-headless.yml` 具备自动化契约断言；`SKILL.md` 工具参数示例与前端表单 payload 直通真实 `ScheduleService` / 工具 Schema 校验全绿。
5. **浏览器真接缝探针升级（Slice 5）**：`pnpm cdp:journeys` 稳定跑通 **J1–J8**（含首步 turn-intent、原生 `ask_user_question` 芯片拍板、快捷键/归档恢复/专席表面态，`consoleProblems=0`）；`pnpm walk:dirty` 稳定跑通 `1440×900` / `1280×800` / `1024×768`（开右栏）/ `1024×560`（折叠窄轨）4 视口确定性几何不变量与 DOM↔磁盘闭环，`geometry-invariants.mjs` 在 `tests/checks/` 具备负例红测。
6. **全局地板与零违规（Slice 6）**：全程零改动 `vendor/dsh/`（Gate 5 绿）、未新增纯文档类元门禁；`pnpm check`、`pnpm probe:gates`、`pnpm pack-parity && pnpm release-smoke && pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`、`pnpm cdp:journeys`、`pnpm walk:dirty` 全部真实执行并全绿；`docs/`、技能与决策 note 同步到位，完成阶段收口 Agent Note 体检。

---

## 切片台账

| 切片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| Slice 1 · 拆解 `roster-bridge.ts` + Step-K 失败/并发矩阵 | `roster-bridge.ts` → 4 个单责协调器（`routine` / `seat-lifecycle` / `matter` / `dispatch`）+ `coordinator-failure-matrix.spec.ts` | 已完成 | `roster-bridge.ts` 3649→647 LOC；`pnpm typecheck && pnpm build` + 9 host spec 文件 50/50（含 `coordinator-failure-matrix` 5/5、`scenario-transcript`、`hmr-safety`）+ `pnpm verify:fast` 16/16 |
| Slice 2 · 结构性安全防呆与主机核验收据 | `host-fs-gateway.ts` + 核验绿标隔离 + Gate 2 防绕过守卫/负测 + `cabinet-core` 畸形语料 | 已完成 | `pnpm typecheck && pnpm build` + `pnpm test:checks` 11 files 84/84（含 `hostFsGatewayProblems` 负测与 `probe:gates`）+ 9 spec files 75/75（含 `host-fs-gateway`、`executive-corpus-invariants` 顺带抓修 `（¥1,200）` 会计括号负数漏判）+ `pnpm verify:fast` 16/16 |
| Slice 3 · 展开 `theme.ts` CSS + 重校准 Gate 7b | `theme-styles.ts` 可读样式 + Gate 7b 逻辑行/CSS 卫生拆分 + `dshaSurface` 单一所有权 | 已完成 | `theme-styles.ts` 展开为 2,475 行可读 CSS（最长行 138 字符，`!important` 锁死 <=20）；`pnpm typecheck && pnpm build` + 5 client specs 62/62 + `v2-gates` 26/26（含压缩 CSS / `!important` / 双写 `dshaSurface` 负测）+ `pnpm verify` 17/17 零预警 |
| Slice 4 · 真组合契约与 Skill/表单真 Schema 对账 | `cordis.patch.yml`→`client/index.ts` 契约 + 客户端测试保真化 + `skill-and-form-schema-parity.spec.ts` | 已完成 | `pnpm typecheck` + 4 spec 文件 25/25（`cabinet-composition` 7/7 含 `readOptionalService` 注入对账、`skill-and-form-schema-parity` 3/3、`slot-runtime-integration` 3/3 真 `TestSessions`/`TestRemote`、`action-board-and-native-ux` 12/12）+ `v2-gates` 26/26 + `pnpm verify:fast` 16/16 |
| Slice 5 · V5 `cdp:journeys`（J1–J8）+ 4 视口几何不变量 | `webui-frozen-journeys.mjs`（J6–J8）+ `geometry-invariants.mjs` + `webui-ux-walk.mjs` 4 视口矩阵 | 已完成 | `pnpm cdp:journeys` 8/8（J1–J8，`consoleProblems=0`/`exceptions=0`/`assistantCalls=7`/`activeSessions=4`）并顺带真机抓修 2 项真实线上缺陷（`remote.userQuestions` 点分 Cordis 服务未注入导致 `turnTail` 崩溃、空白专席 `hideChrome:true` 漏设 `dshaSurface`）；`pnpm walk:dirty` 4 视口（`1440x900`/`1280x800`/`1024x768`/`1024x560` 窄轨）全绿；`pnpm test:checks` 12 files 90/90（含 `geometry-invariants` 6/6 与 `frozen-journeys-core` 4/4）+ 4 client/composition specs + `pnpm verify:fast` 16/16 |
| Slice 6 · 纪律固化、决策 Note 毕业与全量地板归档 | `docs/{architecture,testing,policy}.md` + `client-ui-contribution` + 决策 note + 全量地板验证与归档 | 已完成 | `pnpm check`（`typecheck` + `build` + 60 文件 402/402 通过，`live` 缺 Key 显式自跳 1 + `verify` 17/17 零预警）+ `pnpm probe:gates`（15/15）+ `pnpm pack-parity`（43 files）+ `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`/`Mb=0` + 4 组蜕变 `MR0_flaky=0.00`）+ `pnpm cdp:journeys`（8/8，`consoleProblems=0`）+ `pnpm walk:dirty`（4 视口全绿）+ 消除 `v2-bundle.spec.ts` 影子 Gate 7b 计数器与 `cabinet-host-and-roster.spec.ts` 60ms 定时抖动 + 完成阶段收口 Note 体检与归档 |

---

## 风险矩阵与自主排障预案

| 风险 / 障碍 | 自主克服预案（不绕红灯、不碰 `vendor/dsh/`） |
|---|---|
| 拆解 `roster-bridge.ts` 时触发 `scenario-transcript` 或 `cabinet-host-hmr-safety` 行为微偏 | 逐个协调器小步抽离（先 `routine` → `seat-lifecycle` → `matter` → `dispatch`），每抽一个立即跑 `pnpm test:spec -- cabinet-host-and-roster cabinet-routes cabinet-host-hmr-safety scenario-transcript`，严禁一次性盲切四个模块。 |
| 展开 `theme.ts` 44KB CSS 后漏掉某个选择器或造成浏览器 classic-script 构建异常 | 先写一次性校验脚本（放 `runtime/tmp/scratch/`）将展开后的 CSS 经空白归一化后与原 44KB CSS 做**逐条规则对账**，再用 `pnpm build && pnpm walk:dirty` 验证 `dsha-classes-defined missing:[]` 与视觉无回归。 |
| 修改 Gate 7b 破坏既有 `tests/checks/v2-gates.test.mjs` 或 `pnpm probe:gates` 断言 | 先读完 `tests/checks/v2-gates.test.mjs` 与 `tools/maintenance/probe-gates.mjs` 中所有引用 Gate 7b 的用例，同步升级正/负例，并实跑 `pnpm test:checks && pnpm probe:gates` 证真红→真绿。 |
| `cdp:journeys` 新增 J6–J8 遇到 replay 脚本步数不匹配或 Chrome 快捷键平台差异（macOS Meta vs Alt） | 严格复用 `probes/cdp/webui-frozen-journeys.mjs` 既有 `dsh-llm-replay` + 禁标题生成机制；快捷键分发直接参照 `packages/dsh-smart-assistant/src/client/` 真实监听的 modifier 组合与 `vendor/dsh` `ui-workspace` 源码确认，不靠猜；遇 `dsh-llm-replay` 未消费报错按 `assertConsumed()` 对齐精确 turn 序列。 |
| 4 视口 `walk:dirty` 在 `1024×768` 开右栏或 `1024×560` 窄轨真抓出现存布局碰撞 Bug | **不要放宽几何断言阈值来过绿灯！**按反假绿纪律直接修好对应 CSS（此时 `theme-styles.ts` 已展开可读）并重跑直到 4 视口全真绿；若遇到上游不可绕过的极窄边界，必须查证 `vendor/dsh` 真实断点后精确标定适用视口并留证。 |
| `pnpm test` 中 `live` 车道因本地无 API Key 跳过 | 属 [`docs/testing.md`](../../../docs/testing.md) 显式允许行为：保留 `SKIP` 明细如实记录，绝不把 `SKIP` 谎报为通过，其余所有 0-LLM 车道与发版/CDP 探针必须 100% PASS。 |

---

## 仍未取

- `tests/live/advisor-smoke.live.e2e.ts`（`live` 车道）因本机无 `DEEPSEEK_API_KEY` 显式自跳 1 条（`SKIP`，未计入通过数），属 [`docs/testing.md`](../../../docs/testing.md) 明确口径；所有 0-LLM 自动化车道、发版冒烟、门禁负控与实机 CDP 探针均 100% 实测通过。

---

## 阶段收口 Agent Note 体检报告

- **审计范围**：全量活跃与归档 `notes/`（`implemented/` 17 篇含本次新毕业 1 篇、`proposed/` 0 篇、`rejected/` 5 篇、`archived/` 1 篇）。
- **四类动作结果**：
  - **保留活跃（22 篇）**：17 篇 `implemented/`（`architecture` 3 / `feature` 5 / `process` 6 / `testing` 3）与 5 篇 `rejected/` 均具独立现行决策/边界/负知识指导价值，且全部由活拥有者文档合法入链（Gate 16 绿）；
  - **删除（0 篇）**：无纯机械或完全失效 note；
  - **归档（0 篇）**：无新增可封存历史 note，`notes/archived/manifest.json` 既有封条保持完好（`pnpm verify-notes-archive` 绿）；
  - **否决/复活核销（0 篇）**：5 篇 `notes/rejected/` 均未触发复活前提，继续拦截重造平行 UI 壳、重型 Eval/VLM 门禁与散文/字数元门禁等诱人误区。
- **边界判定记录**：[`2026-12-03-anti-drift-guardrails.md`](../../../notes/implemented/process/2026-12-03-anti-drift-guardrails.md) 与新毕业的 [`2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md`](../../../notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md) 在 Gate 2/7b 处存在部分演进衔接，因前者仍独立拥有 Gate 6/8/14/15、`pre-push` 钩子与 `tsconfig.scripts.strict.json` 决策理由，两者均保留活跃并交叉链接。

---

## 关闭条件

- [x] Slice 1–6 状态全部更新为 `已完成` 且附真实命令证据；
- [x] 全量验收标准 1–6 全部达成，全量地板命令（`pnpm check`、`pnpm probe:gates`、`pnpm pack-parity && pnpm release-smoke && pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`、`pnpm cdp:journeys`、`pnpm walk:dirty`）全绿；
- [x] `docs/{architecture,testing,policy}.md`、`.agents/skills/client-ui-contribution/SKILL.md` 与持久决策 note [2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md](../../../notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md) 同步落盘且 Gate 13–16 全绿；
- [x] 补齐 `审查：agent — …` 与 `## 阶段收口 Agent Note 体检报告`，将本卡翻为 `status: 已结`、`可关闭：是` 并与研究目录 `_backlog/_archive/research/261205-bug-escape-postmortem-and-defense-architecture/` 同变更归档至 `_backlog/_archive/`。
