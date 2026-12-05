---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-439：事项卡把**别的专事**的交付物列进本事项——周末团建卡「4 份成果」里含销售团队预算与芭比派对摘要，隔离契约被打破

> 严重级别：P1（一事一卡的隔离承诺失效：A 事项的卡/进度面直接展示 B、C 事项的交付文档，用户会在错误的语境里读到别人的预算与方案；点击还会在本事项读者里打开别的专事的文件。对“多事项隔离 + 密级”产品是信任级缺陷，若按数据泄漏口径可升 P0）｜发现：2026-12-05（tester G 的实机卡 + coordinator 的 `state`/卡片清单复核）｜状态：已修 ｜ 审查：agent — 根因证据、回归测试与全量 `pnpm check` 均通过 ｜ 去向：none

## 现象与现场证据

**环境**：`runtime/harness-home` 隔离副本，Chromium 1600×857；真实模型在客厅交办「周末团建」后。

1. 新事项「周末团建·半日城市轻社交」的 `GET /api/cabinet.state`：
   ```json
   "deliverableDirs": [
     "deliverables/*",
     "deliverables/2026-12-01-sales-team-party",
     "deliverables/2026-12-03-barbie-party",
     "deliverables/2026-12-05-team-halfday-social"
   ]
   ```
   其中第 2 项属于「销售团队外出Party与预算申请」，第 3 项属于「芭比主题派对策划」（`state.matters` 里逐项可核）；只有第 4 项是本事项自己的。
2. 客厅里的该事项卡（截图 `G-decisions/01-uq-probe2.png`）标签写 **「📎 4 份成果」**，卡片网格实际渲染：
   - `**/0 个文件`（通配符幽灵卡，见 BUG-436）；
   - **「销售团队外出 Party｜三档预算方案 + 预算申请一页纸」4 个文件**（销售事项的成果）；
   - **「00 结论摘要与默认假设（先看这一页）」8 个文件**（芭比事项的成果）；
   - 以及本事项自己的 `00 结论摘要与默认假设`。
3. 卡片 `data-testid` 直接暴露了跨事项 dir：`dsha-turn-matter-deliv-deliverables/2026-12-01-sales-team-party`、`dsha-turn-matter-deliv-deliverables/2026-12-03-barbie-party`。
4. 这不是单次偶发：种子数据里「芭比主题派对策划」的 `deliverableDirs` 是 `[bbq-party-plan, outdoor-party-procurement, barbie-party]`，前两项分别属于「太太的 BBQ Party」与「户外Party采购方案」；「AI公司收购谈判打法」也挂着 `ai-ma-playbook` + `ai-ma-negotiation-playbook` 两个不同事项的包。
5. 用户视角：在“周末团建”的卡上看到销售团队的预算与芭比的派对方案，会以为它们是团建产出；点开后右栏读者在本事项语境里打开别的专事文档，隔离与密级语义全部失效。

**证据文件**（scratch，不入库）：
- `runtime/tmp/scratch/r2/evidence/G-decisions/01-uq-probe2.png`（“周末团建”卡上的 4 份成果，含销售/芭比卡）。
- `runtime/tmp/scratch/r2/evidence/t70/01-leak.png` + 同次 `state` 输出（上列 dirs 与卡片 testid）。
- `runtime/tmp/scratch/r2/evidence/t71/` 的 `state` 输出（逐事项 `deliverableDirs`，芭比/AI谈判的跨事项项）。
- `runtime/harness-home/cabinet/shared/matters.json`（种子侧同样可核）。

## 根因（读码确认 + 假设）

- 已确认（数据/UI）：`matter.deliverableDirs` 是**扁平字符串列表**，没有“归属事项/归属会话”字段；客户端 `matter-cards.ts` 第 101 行直接 `matter.deliverableDirs.slice(0, 3).map(dir => renderDeliverableCard(...))`，不校验 dir 是否由本事项的会话产出。因此只要列表里混入别的 dir，卡片就会展示别的交付物。
- 待验证（写入路径）：混入来自 `noteDeliverableArgs(sessionId, raw)` 对工具事件的收集——模型在一次 `verify_deliverable`/`present` 里传了通配符/多目录（`deliverables/*`），宿主 [`deliverable-contract.ts`](../../packages/cabinet-core/src/roster/deliverable-contract.ts) 的 `collectDeliverableDirs` 只做字符串归一、不展开也不校验归属，随后 `stampDeliverableDirs` 把收集到的 dirs 并入 matter。具体是“glob 展开后全收”还是“模型显式传了多个 dir”需要在实现时打日志确认；无论哪种，缺少归属校验这一事实已由数据与 UI 确认。
- BUG-436 是同一 `deliverables/*` 家族的“幽灵 404”；本条是更严重的“跨事项展示”，根因相邻但用户后果不同，单独立卡。

## 复现

1. 用真实模型在客厅交办一件会产生交付物的事项（或直接用带 `deliverableDirs` 跨事项的种子数据）。
2. 回到客厅看该事项卡：标签「📎 N 份成果」，卡片网格里出现**其他事项**的交付物标题与文件数（如“销售团队外出 Party…”“00 结论摘要…”）。
3. 对照 `/api/cabinet.state`：该事项的 `deliverableDirs` 含 `deliverables/2026-12-01-sales-team-party` 等不属于它的目录。
4. 或打开「芭比主题派对策划」→「进展与成果」：其交付物列表同时包含 BBQ 与户外采购的包。

## 修复方案（候选，未选定）

- 方案 A：`deliverableDirs` 记录归属（`matterId`/`sessionId`/`childSessionId`），写入时只接受本事项会话/其子代理产出的 dir；读取时再按归属过滤。（代价：数据模型迁移 + 旧数据清洗；根治。）
- 方案 B：写入时用 `deskDir + dir` 的创建时间与当前事项的创建时间/会话 id 做归属判定，拒绝“早于本事项且不属于本事项”的目录；对 glob 先展开再去重、并只保留本事项的。（代价：无需改 schema，但时间判定有边界。）
- 方案 C：UI 端在 `renderDeliverableCard` 前做归属校验（用 `state.matters` 反查 dir 是否被其他事项声明，若是则不展示/不计数），同时修正 `deliverables/*` 幽灵。（代价：只治展示，状态仍污染；可作为 A/B 的兜底。）

## 修复方案（选定）

采用方案 A 的写入归属 + 读取清洗 + 方案 C 的客户端兜底，不新增 schema 字段：

1. 归属判定：一个交付目录同时被多个事项声明时，按 `matter.createdAt` 最早者定主（同刻按 `matterId`），其余事项在写入与 `reconcileActiveMatters` 时剔除该目录。
2. `MatterCoordinator` 所有 `deliverableDirs` 合并点（`stampDeliverableDirs` / `syncMatterFromDispatch` / `handleMatterTurnEnd` / `reconcileActiveMatters`）统一走 `ownedDeliverableDirs(matterId, dirs)`：剔除 glob、desk 内不存在/空目录、以及已归属别的事项的目录。
3. 客户端事项卡与进展面只渲染 `state.deliverables` 中存在的目录，并以清洗后的 matter 状态计数；历史种子数据经一次 reconcile 后不再跨事项显示。
4. 回归测试：构造两个 matter 共享/串入目录，reconcile 后各自只剩自己的目录；客户端卡片不渲染别的事项的 dir。

## 修好定义

1. 对「周末团建」这类新事项，`deliverableDirs` 不再包含销售/芭比事项的目录；`state.matters` 中任一 matter 的目录集合与其他 matter 无交集（真实共享目录按最早事项唯一归属）。
2. 历史上已混入别的事项目录的 matter（含种子数据），一次 `reconcileActiveMatters` 后目录集合被清洗，交付计数与卡片同步下降。
3. 客厅事项卡与「进展与成果」只展示本事项的交付物；`dsha-turn-matter-deliv-*` 不再出现别的事项 dir。
4. 回归测试覆盖「cross-matter dirs 清洗」「客户端只渲染本事项」两态并先红后绿。

## 验收证据

- `pnpm test:spec -- matter-reconcile-and-routine-rmw`：构造三个事项共享/串入目录，reconcile 后各自只剩真实归属（按交付目录日期与事项创建时间定主）。
- `pnpm test:spec -- action-board-and-native-ux`：客户端只渲染本事项存在的目录。
- `docs/contracts/data-model.md` 同 diff 更新归属与清洗语义。
- `pnpm check`：424 passed / 1 skipped（live 无 Key） / 17 门禁全绿；`pnpm cdp:journeys` 8/8；`pnpm walk:dirty` 4 视口全绿。
