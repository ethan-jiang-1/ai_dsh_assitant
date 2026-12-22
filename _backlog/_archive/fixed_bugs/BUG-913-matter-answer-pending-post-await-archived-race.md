---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-913：MatterCoordinator.answerMatterPendingItems 在 await resolveAgent 后未复检 status === archived

> 严重级别：P1（TOCTOU 竞态 / BUG-752 兄弟洞）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：已修 ｜ 审查：agent — S6 4-shot 对抗复核抓出 #1–#10（软链 inbox 目录与 arrival.status、remember_preference already_present 渲染、revise_memory/45s 巩固/toggleRoutine/handleMemoryItem 写前守卫、confidentialContext 禁降级至任意非机密目标、dismissRunProposals/publishStagingPlan/dismiss/revertLinkedMemoryRecords 的 suppressions 前置守卫、onHumanMessage flushSettlements .catch 与测试用例加固）已当场修齐 ｜ 去向：none

## 抓法
对照 `closeAndArchiveMatter`（`BUG-752`）审计 `packages/dsh-smart-assistant/src/host/matter-coordinator.ts:443-465`。

## 现象与现场证据
- 源码 `matter-coordinator.ts:443-465` 仅在 `await this.ctx.sessionController.resolveAgent(...)` 之前检查 `status === 'archived'`。
- `await` 返回后读取 `latest` 却未重新判断 `latest.status === 'archived'`，直接 `commitMatter(next)`（刷新 `updatedAt` 重开 30 天自动续接窗口）并向已归档会话发 `followup(...)`。

## 根因（读码确认）
- 并发归档与拍板回答之间缺失 `await` 后的终态重核（`BUG-752` 同类模式）。

## 复现
1. 在 `answerMatterPendingItems` 挂起于 `await resolveAgent` 期间并发调用 `closeAndArchiveMatter`。
2. 确认已归档专事被重新更新 `updatedAt` 并收到 `followup` 消息。

## 修复方案（候选，未选定）
- 方案 A：在 `await resolveAgent` 之后、`commitMatter` 与 `followup` 之前复检 `if (latest.status === 'archived') return { ok: false, statusCode: 409, ... }`（代价：极小）。
- 方案 B：按 `matterId` 加串行 Promise 锁覆盖 `answer`/`archive` 全流程（代价：稍复杂但彻底消除并发交错）。

## 修好定义
- 值域：`tests/host/coordinator-failure-matrix.spec.ts` `S6` — 注入 `resolveAgent` await 期间并发归档，验证抛出 `/archived/` 且 `status`/`updatedAt` 保持终态。
- 表示：同上 `it()`。
- 时序：精确覆盖 await 竞态窗口。
- 相反证据：既有正常专事拍板回答用例全绿。
