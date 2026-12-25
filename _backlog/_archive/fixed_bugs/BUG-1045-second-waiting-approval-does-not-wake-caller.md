---
status: 已修
severity: P1
opened: 2026-12-25
source: audit
classes: [M9]
---

# BUG-1045：同一派单第二次进入 `waiting_approval` 时不再唤醒调用者——`waitingNoticeSent` 在 resume 时未清

> 严重级别：P1（第一次审批/提问后已通知调用者；审批通过恢复 running 后，专席第二次 `approval/asked` 或 `ask_user_question` 把状态置回 waiting_approval，但 `waitingNoticeSent.has(dispatchId)` 仍为 true → 不入 settlement、不发 followup；调用者会话闲置，只能靠 UI 轮询）｜发现：2026-12-25（Round-8 对抗审计 · r8-host-runtime）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
直接构造 waiting_approval 记录并置 `waitingNoticeSent`（= 第一次已通知后的状态）→ `handleApprovalDecided(sid,'approved')` 恢复 running → 再 `handleAsyncWaitingApproval(sid,'ask_user_question')` 看 pendingSettlements。

## 现象与现场证据
```
after approval decided: status = running
after second waiting event: status = waiting_approval | pending settlement queued = 0 | waitingNoticeSent still has = true
```

## 根因（读码确认）
`host/dispatch-coordinator.ts:462` 的 `if (!this.waitingNoticeSent.has(dispatchId)) enqueueSettlement(...)`；`:817` 送达后才 add；`:489-512` 的 `maybeResumeRunningAfterInteraction` 恢复 running 时没有 delete。`waitingNoticeSent` 只在 `cleanupDispatchTracking`（终态）、`interruptOpenDispatchesForMatter`、`settleSyncDispatchRecord` 删除。于是第二次 waiting 直接跳过 `enqueueSettlement`。

## 复现
1. 构造 `dispatches` 记录 `status:'waiting_approval'` + `activeDispatchBySession[sid]=id` + `asyncDispatchIds.add(id)` + `waitingNoticeSent.add(id)`。
2. `handleApprovalDecided(sid,'approved')` → status running。
3. `handleAsyncWaitingApproval(sid,'ask_user_question')` → status waiting_approval，`pendingSettlements` 为空。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`maybeResumeRunningAfterInteraction` 里 `this.waitingNoticeSent.delete(dispatchId)`（恢复后允许下一次等待再通知）。代价：极小；不会破坏 BUG-099/106 的「同一 waiting 状态多次 asked 不重复唤醒」（那由 `existing.status === 'waiting_approval'` 早退保证）。
- 方案 B：把 `waitingNoticeSent` 改成 `waitingNoticeRound` 计数（每次 waiting→running→waiting 轮次可再通知）。代价：小。
- 方案 C：不改，接受仅靠 UI 轮询。代价：无，但违背「自动唤醒」承诺。

## 修好定义
- 值域：第一次 waiting_approval 通知后 resume running，再次 waiting_approval 时 `waitingNoticeSent` 已清、`pendingSettlements` 入队、会再次唤醒调用者。`dispatch lifecycle invariants > wakes the caller again when a resumed dispatch enters waiting_approval a second time` 覆盖。
- 表示：`maybeResumeRunningAfterInteraction` 恢复 running 时 `waitingNoticeSent.delete(dispatchId)`。
- 时序：waiting→running→waiting 第二轮等待可再次通知（不再永久静默）。
- 相反证据：BUG-099/106 的「同一等待态多次 asked 不重复唤醒」由 `existing.status === 'waiting_approval'` 早退保证，本轮只允许新一轮。
- 升维：通知去重状态必须按 waiting 轮次，不是永久集合。
- L1重构：`waitingNoticeSent` 在 resume 时清（或轮次计数），`handleAsyncWaitingApproval` 不变。
