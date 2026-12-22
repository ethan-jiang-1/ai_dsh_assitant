---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-912：DreamCoordinator 仍以 listRecentApplies(100/200) 截断历史，导致旧 needs_attention 消失与 revertRunApplies 假成功

> 严重级别：P1（窗口截断 / BUG-832 同类残留）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：已修 ｜ 审查：agent — S6 4-shot 对抗复核抓出 #1–#10（软链 inbox 目录与 arrival.status、remember_preference already_present 渲染、revise_memory/45s 巩固/toggleRoutine/handleMemoryItem 写前守卫、confidentialContext 禁降级至任意非机密目标、dismissRunProposals/publishStagingPlan/dismiss/revertLinkedMemoryRecords 的 suppressions 前置守卫、onHumanMessage flushSettlements .catch 与测试用例加固）已当场修齐 ｜ 去向：none

## 抓法
对照 `BUG-832`（`findCommittedApplyForProposal` 改为全量扫描）检查 `packages/dsh-smart-assistant/src/host/dream-coordinator.ts:492,524,920`。

## 现象与现场证据
- 源码 `dream-coordinator.ts:492`：`revertRunApplies` 只扫 `listRecentApplies(200)`。
- 源码 `dream-coordinator.ts:524`：`needsAttentionCount` 只扫 `listRecentApplies(100)`。
- 源码 `dream-coordinator.ts:920`：`publishStagingPlan` 幂等检查只扫 `listRecentApplies(200)`。

## 根因（读码确认）
- 修 `BUG-832` 时仅修复了单处调用，未统一排查 `DreamCoordinator` 的另外 3 处定长窗口切片。

## 复现
1. 累积超过 100 条记忆写入记录且早期存在 1 条未处理的 `needs_attention` 记录，查看状态计数变为 0。
2. 累积超过 200 条记录后调用 `revertRunApplies(oldRunId)`，返回 `{ ok: true, revertedCount: 0 }`。

## 修复方案（候选，未选定）
- 方案 A：将三处查询改为基于索引或全量扫描的 `MemoryWriteFacade` 方法（对齐 `BUG-832`）（代价：需确认大量 apply 文件时的读取开销或加轻量状态索引）。
- 方案 B：仅把硬编码上限调高到 2000（代价：超限后必然复发）。

## 修好定义
- 值域：对齐 `BUG-832` 全量检索原则；UI 展示切片仍保留 `listRecentApplies`。
- 表示：源码 `memory-write-facade.ts:206` 与 `dream-coordinator.ts:492,524,926`。
- 时序：不适用 + 理由：全量历史过滤。
- 相反证据：既有 `dream-coordinator-and-facade.spec.ts` 全绿。
