---
status: 排查中
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-991：`runFlushSettlements()` 在 `resolveAgent` 失败或 `followup` 抛错前就弹出队列，永久丢失已完成的派单结果

> 严重级别：P1（瞬时存储抖动或 `followup()` 异常会静默丢弃已完成专席回传并白扣唤醒熔断计数）｜发现：2026-12-23（Round-7 对抗审计 · Squad 4 · Host/Dispatch）｜状态：排查中

## 抓法
审计 `dispatch-coordinator.ts:741-772` 队列移除与唤醒调用顺序 + 实跑 `PROBE4_FLUSH_DROP`。

## 现象与现场证据
- 探针输出：`PROBE4_FLUSH_DROP: {"remainingQueueSize":0}`——当 `resolveAgent` 返回 `{ error: { message: 'transient store error' } }` 时，已完成结果从 `pendingSettlements` 中被永久删除。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts:741-745` 在 `resolveAgent` 判错（747-752 行）及未捕获的 `resolved.agent.followup(...)`（764 行）之前就弹出了 `batch`，且在 `followup` 成功前（762 行）递增了 `consecutiveWakes`。

## 复现
1. 在 `pendingSettlements` 暂存 `fromSessionId` 的已完成回传。
2. 使 `sessionController.resolveAgent` 返回瞬时错误（或让 `followup` 抛错）。
3. 调用 `runFlushSettlements(fromSessionId)` → 队列归零，结果永久丢失。

## 修复方案（候选，未选定）
- 方案 A（推荐）：仅在 `resolveAgent` 成功且 `followup` 不抛错后才移出 `batch` 并递增 `consecutiveWakes`；瞬时失败保留至下次 `onHumanMessage`（BUG-906）。（代价：需区分永久错误避免无限重试。）
- 方案 B：遇永久 `NOT_FOUND`/已归档会话移除，遇瞬时错误按有界次数重排。（代价：分支略多但状态机最稳。）
