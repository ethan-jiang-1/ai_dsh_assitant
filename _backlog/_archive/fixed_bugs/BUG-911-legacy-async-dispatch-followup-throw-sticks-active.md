---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-911：旧版根会话异步 cabinet_ask 在 followup() 同步抛错时无回滚，派单永久卡死 queued/running

> 严重级别：P1（异常回滚缺失 / 状态卡死）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：已修 ｜ 审查：agent — S6 4-shot 对抗复核抓出 #1–#10（软链 inbox 目录与 arrival.status、remember_preference already_present 渲染、revise_memory/45s 巩固/toggleRoutine/handleMemoryItem 写前守卫、confidentialContext 禁降级至任意非机密目标、dismissRunProposals/publishStagingPlan/dismiss/revertLinkedMemoryRecords 的 suppressions 前置守卫、onHumanMessage flushSettlements .catch 与测试用例加固）已当场修齐 ｜ 去向：none

## 抓法
对比 `dispatch-coordinator.ts:928-935`（子代理续接）与 `:1359-1371`（旧版根会话异步派单）做差分审计。

## 现象与现场证据
- 源码 `packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts:1359-1371` 先 `this.dispatches.set` + `persistDispatches()` + `syncMatterFromDispatch()`，再裸调 `targetAgent.followup(msg)`，无 `try/catch`。
- 对比子代理路径（`:928-935`）与同步等待路径（`:1545`）均有异常回滚与终态清理。

## 根因（读码确认）
- 遗留路径缺少 `followup()` 同步异常回滚逻辑，导致持久化派单记录永远停在 `queued`/`running`，并连带将所属专事锁在 `active`。

## 复现
1. 在无 `ctx.subagents` 环境下，令目标 `targetAgent.followup` 同步抛错并发起 `cabinet_ask(wait: false)`。
2. 检查 `dispatches.json` 与专事状态，确认永久停在 `queued`/`running`/`active`。

## 修复方案（候选，未选定）
- 方案 A：为 `targetAgent.followup(msg)` 补齐与 `:928-935` 一致的 `try/catch`，清理 `asyncDispatchIds`、`activeTurnSource`、将派单标记为 `failed` 并持久化（代价：极小）。
- 方案 B：把派单持久化和 `syncMatterFromDispatch` 移至 `followup()` 成功之后（代价：若 `followup()` 内部同步触发监听事件可能观察不到在途记录）。

## 修好定义
- 值域：对照 `:928-935` 与 `:1545` 统一回滚语义，无 `subagents` 场景不再永久卡死 `queued`/`running`/`active`。
- 表示：源码 `dispatch-coordinator.ts:1408-1426`。
- 时序：同步异常立即终态化。
- 相反证据：既有子代理及根会话正常派单全绿。
