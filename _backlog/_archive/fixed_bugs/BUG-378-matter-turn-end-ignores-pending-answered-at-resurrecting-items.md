---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-378：`handleMatterTurnEnd` 与 `syncMatterFromDispatch` 忽略 `pendingAnsweredAt`，导致主人已拍板的 `pendingItems` 复活并永久锁死

> 严重级别：P1（主人已完成拍板的待决事项在下一轮对话结束瞬间复活并永久滞留「等你拍板」）｜发现：2026-12-05（Charter 2 源码审计 + `lib/roster.js` 真实复现）｜状态：已修（归档）｜审查：agent — `pnpm check`（381/381 测试 + 17 门禁，Gate 7b 客户端 2996/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm pack-parity`（43 文件） + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据
- 读过：[`packages/dsh-smart-assistant/src/host/roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L740-L752)、[`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L827-L944)
- 跑过：`node runtime/tmp/scratch/charter-2/repro.mjs`（`repro2`）
- 看到输出：
  - `POST /api/cabinet.matter`（`answer-pending`）返回 HTTP 200 后，专事落盘 `{ status: 'turned', pendingQuestion: false, pendingItems: [], pendingAnsweredAt: '...' }`；
  - 专事会话响应后触发 `turn/end`（未改动交付包 README mtime），`handleMatterTurnEnd` 立刻将状态改回 `{ status: 'pending_confirm', pendingQuestion: true, pendingItems: [pi-1, pi-2] }`；
  - 后续 `reconcileActiveMatters()` 继续维持 `{ status: 'pending_confirm', pendingQuestion: true, pendingItems: [pi-1, pi-2] }`。

## 根因（读码确认）
`answerMatterPendingItems`（第 740–752 行）在主人拍板后清空 `pendingItems` 并打上 `pendingAnsweredAt`。`reconcileActiveMatters()`（第 930–944 行）会比对 `Date.parse(pendingAnsweredAt) >= newestDeliverableAt`（`answeredSinceDelivery`）以避免从旧交付文件重新抽取出已答复项；但 **`handleMatterTurnEnd()`（第 860–864 行）与 `syncMatterFromDispatch()`（第 827–831 行）完全没有检查 `pendingAnsweredAt`**。只要专事确认收到后没有改写交付文件，回合结束就会重新从旧交付物抽出同一批 `pendingItems` 并把 `pendingQuestion` 置回 `true`；下一次 `reconcileActiveMatters()` 又因 `answeredSinceDelivery === true` 按第 939 行原样保留复活后的 `current.pendingItems`，使已答复项永久锁死。

## 复现
1. 存在含 `pendingItems` 的 `pending_confirm` 专事（交付包带 `## 待主人拍板` 项）。
2. 调用 `POST /api/cabinet.matter` 执行 `action: 'answer-pending'` 完成拍板，确认落盘 `pendingItems: []`。
3. 专事会话发回确认回复触发 `turn/end`（未覆盖交付文件），检查 `matters.json` 与 `reconcileActiveMatters()` 结果，观察 `pendingItems` 全部复活且 `status` 回退为 `pending_confirm`。

## 修复方案（候选，未选定）
- 方案 A：抽取统一助手 `resolveMatterPendingItems(...)` 供 `syncMatterFromDispatch`、`handleMatterTurnEnd` 与 `reconcileActiveMatters` 共用，统一执行 `answeredSinceDelivery` 判据阻止从旧交付物重复抽取已答复项，同时保留从本轮新 `reply` 中新出现的待决项。（代价：彻底消除三条状态机路径漂移；需注意把 `inspected.texts` 与本轮 `reply` 分开抽取。）
- 方案 B：在 `MatterRecord` 额外记录 `answeredDeliverableMtime` 或已答复项标签集，直到交付文件 mtime 更新前过滤已答复标签。（代价：额外支持逐条部分拍板，但略增持久化字段。）

## 修好定义

- 统一 resolveMatterPendingItems 逻辑比较 pendingAnsweredAt >= newestDeliverableAt，防止已拍板待办在 turn/end 或重算时复活。

## 验收证据

- 收口归档卡片：[261205-bugs-367-394-systemic-remediation.md](../settled_issues/261205-bugs-367-394-systemic-remediation.md)（Slice 3）
- 关联验证套件：[cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)
- 验证结果：全仓 `pnpm check`（381/381 测试 + 17/17 门禁，Gate 7b 客户端 2996/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm pack-parity`（43 文件）、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`）、`pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty` 全绿。
