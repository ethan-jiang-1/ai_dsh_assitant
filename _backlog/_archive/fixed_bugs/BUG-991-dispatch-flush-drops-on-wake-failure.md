---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-991：`runFlushSettlements()` 在 `resolveAgent` 失败或 `followup` 抛错前就弹出队列，永久丢失已完成的派单结果

> 严重级别：P1（瞬时存储抖动或 `followup()` 异常会静默丢弃已完成专席回传并白扣唤醒熔断计数）｜发现：2026-12-23（Round-7 对抗审计 · Squad 4 · Host/Dispatch）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（9f82a5fa）检出 5 项问题并已全部原地修绿（oxlint 零警告 + 5 文件 54/54）｜去向：none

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

## 修好定义
- 值域：`resolveAgent` 瞬态失败或 `followup` 抛错时保留 `pendingSettlements` 批次与 `consecutiveWakes` 计数；永久错误（`session/not-found` 等）正确丢弃批次防死循环（`tests/host/coordinator-failure-matrix.spec.ts` BUG-991）。
- 表示：区分瞬态失败（保留待下次人类轮重试）与永久不可达错误（精确按 `batchIds` 剔除）。
- 时序：仅确认投递成功或命中永久错误后出队。
- 相反证据：瞬态失败后重试投递一次即清空队列且计数递增。
