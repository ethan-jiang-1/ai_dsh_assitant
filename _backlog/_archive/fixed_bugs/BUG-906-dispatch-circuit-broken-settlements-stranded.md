---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-906：熔断滞留的 pendingSettlements 永不刷新（onHumanMessage 未调用 flushSettlements）

> 严重级别：P1（状态机搁浅 / 静默丢回调）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：已修 ｜ 审查：agent — S6 4-shot 对抗复核抓出 #1–#10（软链 inbox 目录与 arrival.status、remember_preference already_present 渲染、revise_memory/45s 巩固/toggleRoutine/handleMemoryItem 写前守卫、confidentialContext 禁降级至任意非机密目标、dismissRunProposals/publishStagingPlan/dismiss/revertLinkedMemoryRecords 的 suppressions 前置守卫、onHumanMessage flushSettlements .catch 与测试用例加固）已当场修齐 ｜ 去向：none

## 抓法
读码审计 `packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts:225-227,699-716` 并 `git grep flushSettlements`。

## 现象与现场证据
- 源码 `dispatch-coordinator.ts:225-227`：`onHumanMessage(sessionId)` 仅重置 `this.consecutiveWakes.set(sessionId, 0)`。
- 第 711-716 行注释明言 *"the next human turn flushes these completed results with a visible receipt"*，但全仓 `flushSettlements` 仅在 `enqueueSettlement`（`:619`, `:627`）被调用，从不被 `onHumanMessage` 调用。

## 根因（读码确认）
- 熔断后到达的第 4 条派单结果被暂存到内存 `pendingSettlements`，人类发新消息后计数器清零却不触发刷盘回传，直至未来恰好又有无关派单完成，重启/HMR 即永久丢失。

## 复现
1. 触发 `maxConsecutiveWakes = 3` 次自动唤醒；让第 4 条派单结束（进入 `pendingSettlements`）。
2. 在主会话发送人类新消息，观察暂存结果未回传且无回执。

## 修复方案（候选，未选定）
- 方案 A：在 `onHumanMessage` 重置 `consecutiveWakes` 后立即调用 `flushSettlements(sessionId)`（代价：极小，需补单测与重启恢复评估）。
- 方案 B：同时将 `pendingSettlements` 持久化至 `dispatches.json`（代价：需扩展状态机字段）。

## 修好定义
- 值域：`tests/host/cabinet-host-and-roster.spec.ts` `S2 async dispatch` — 人类发 `user/message` 后 `followups` 立即从 2 增至 3（刷出滞留 `r2`），`r3` 完成后增至 4。
- 表示：实跑真 Agent 状态机验证（原测试 `expect(3)` 曾固化旧 BUG）。
- 时序：同上 `it()`。
- 相反证据：空 `pendingSettlements` 时 `flushSettlements` 立即早退。
