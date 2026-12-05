---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-420：点击事项「全部按默认确认」或回复最后一条待定项后，2 秒内轮询又把事项弹回「待你拍板」且问题列表为空

> 严重级别：P1（核心客厅原地拍板闭环视觉失效：用户刚点完「全部按默认确认」清空待定项，2 秒后左栏与卡片又跳回橙色「待你拍板」，点进去却没有任何可回答的问题或确认按钮）｜发现：2026-12-05（读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm cdp:journeys`（8/8） + `pnpm walk:dirty`（全绿） + live CDP 实机探针全绿｜去向：none
> 可关闭：是

## 现象与现场证据
- 当一个事项已有草案/待复核交付物（`deliverableState` 为 `draft` 或 `review`）并列出 `pendingItems`（如实机「太太的 BBQ Party」中的 5 项待定）时：
  1. 用户在客厅事项卡或「进展与成果」点击 `全部按默认确认`（或逐条回复完最后一项）。
  2. 接口立刻清空 `pendingItems = []` 并将 `status` 暂设为 `'turned'`，前端橙色拍板区消失。
  3. 但 2 秒后 `ambient-dock.ts` 轮询 `GET /api/cabinet.state` 触发 `reconcileActiveMatters()`：此时事项会话虽在执行后续轮次、交付物 `README.md` 尚未改写完毕，对账逻辑却直接依据旧的 `deliverableState: 'draft' | 'review'` 把事项状态**强行弹回橙色 `pending_confirm`（待你拍板）**——此时 `pendingItems` 已经为空，用户看到橙色「待你拍板」告警却无处可点、无题可答。

## 根因（读码确认）
- [`packages/dsh-smart-assistant/src/host/matter-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/matter-coordinator.ts) 第 259–275 行：`answerMatterPendingItems` 发起 `resolved.agent.followup(...)` 后，既没有把 `matter.sessionId` 加入 `this.pendingMatterTurnSids`，又把 `status` 设为 `'turned'` 而非 `'active'`。
- 同文件第 430–440 行 `reconcileActiveMatters`（每次 `GET /api/cabinet.state` 在 `cabinet-routes.ts:300` 调用）：
  - `turnInFlight` 要求 `current.status === 'active'`，因此对刚设为 `'turned'` 的事项判为 `false`；
  - 更甚者，第 436 行显式写了 `(turnInFlight && derived !== 'pending_confirm')`——即使 `turnInFlight` 为真，只要旧交付物仍为 `draft`/`review`（`resolveDeliveredStatus` 返回 `'pending_confirm'`），依然允许覆盖成 `'pending_confirm'`，完全没有像第 316–321 行 `resolveMatterPendingItems` 那样尊重 `answeredSinceDelivery`（`pendingAnsweredAt >= newestDeliverableAt`）。

## 复现
1. 准备一个带有草案交付物（`state: 'draft'` 或 `'review'`）与 1+ 条 `pendingItems` 的事项（如实机中「太太的 BBQ Party」）。
2. 在客厅事项卡或「进展与成果」点击 `全部按默认确认`（或回复完最后一条待定项）。
3. 保持页面打开等待 2–4 秒（`GET /api/cabinet.state` 轮询触发 `reconcileActiveMatters`）。
4. 观察左栏 Action Board、顶栏胶囊与进展板：事项重新跳回橙色 `待你拍板`（`pending_confirm`），但下方待定项与确认按钮已全部消失（`pendingItems: []`）。

## 修复方案（候选，未选定）
- 方案 A（答复时置 `active` + 记入 `pendingMatterTurnSids` + 对账尊重 `answeredSinceDelivery`）：在 `answerMatterPendingItems` 中，当 `remaining.length === 0` 时把 `sessionId` 加入 `pendingMatterTurnSids` 并将 `status` 设为 `'active'`；在 `reconcileActiveMatters` 中，运行中保持 `'active'`，且当 `answeredSinceDelivery === true` 且 `pendingItems.length === 0` 时不把旧 `draft`/`review` 交付物重新拉回 `'pending_confirm'`，直到产出新版本交付物。代价：状态流转与真实执行一致（待拍板 → 办理中 → 已交卷/新待拍板），改动集中在 `matter-coordinator.ts`。
- 方案 B（仅在 `isAgentBusy` 期间压制 `pending_confirm`）：在 agent 运行中保持 `active`。代价：若代理在对话中文字答复而未改写磁盘草案 `README.md`，轮次结束后仍会再次弹回无题可答的 `pending_confirm`。

## 修好定义

- answerMatterPendingItems 提交全部或最后一项后置 active 并记录 answeredSinceDelivery，reconcileActiveMatters 尊重该标记不再被随后 2 秒轮询回弹至 pending_confirm（保留 BUG-185 交付重置语义）。

## 验收证据

- 收口归档卡片：[261205-bugs-395-424-systemic-remediation.md](../settled_issues/261205-bugs-395-424-systemic-remediation.md)（Slice 2 · Wave 2）
- 关联验证套件：[cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)、[cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：全仓 `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm cdp:journeys`（8/8）、`pnpm walk:dirty`（4 视口全绿）与 fresh dev 实例实机 CDP 复测全部通过；`pnpm verify-notes-archive` 封条校验通过。
