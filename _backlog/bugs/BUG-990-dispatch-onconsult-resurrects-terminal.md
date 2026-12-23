---
status: 排查中
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-990：`onConsultMessage()` 将终态（`interrupted`/`done`/`error`）及已取消派单复活为 `running`，永久锁死 `activeDispatchBySession`

> 严重级别：P1（归档事项或取消派单后，延迟出队的 `cabinet-consult` 消息让派单永久卡死在 `running`）｜发现：2026-12-23（Round-7 对抗审计 · Squad 4 · Host/Dispatch）｜状态：排查中

## 抓法
状态机序列审计（`interruptOpenDispatchesForMatter` → 延迟 `onConsultMessage`）+ 实跑 `PROBE3_ONCONSULT_RESURRECT`。

## 现象与现场证据
- 探针输出：`{"interrupted":1,"statusAfterInterrupt":"interrupted","statusAfterLateConsult":"running","activeSidAfterLateConsult":"dsp-1","inAsyncSet":false}`。因 `asyncDispatchIds` 已移除 `dsp-1`，后续 `handleAsyncTurnEnd()` 直接早退，永久无法结算。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts:241-254`（由 `roster-bridge.ts:192` 调用）无条件覆盖 `status: 'running'` 并写入 `activeDispatchBySession.set(sessionId, dispatchId)`，未判断 `existing` 是否存在或已达终态。

## 复现
1. 针对事项 `mtr-1` 入队旧式根会话异步派单 `dsp-1`。
2. 归档 `mtr-1`（`dsp-1` 变 `interrupted` 并移出 `asyncDispatchIds`）。
3. 目标会话出队延迟的 `cabinet-consult` 触发 `onConsultMessage('fin-s1', 'dsp-1')` → 复活为 `running` 并永久卡死。

## 修复方案（候选，未选定）
- 方案 A（推荐）：在 `onConsultMessage()` 入口守卫 `if (existing === undefined || existing.status === 'done' || existing.status === 'error' || existing.status === 'interrupted') return`。（代价：极小 fail-closed 守卫。）
- 方案 B：同时在中断时排空/标记 `targetAgent.inbox.nextTurn` 中的过期 `cabinet-consult` 消息。（代价：省一次无效 LLM 回合，需核对 DSH inbox 变更契约。）
