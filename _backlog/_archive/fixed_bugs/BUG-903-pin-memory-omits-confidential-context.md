---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-903：handlePinMemory 遗漏 confidentialContext，机密会话内容被喂给外部 DREAM LLM 并放行入共享记忆

> 严重级别：P1（跨档泄密 / DREAM 隔离绕过）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：已修 ｜ 审查：agent — S6 4-shot 对抗复核抓出 #1–#10（软链 inbox 目录与 arrival.status、remember_preference already_present 渲染、revise_memory/45s 巩固/toggleRoutine/handleMemoryItem 写前守卫、confidentialContext 禁降级至任意非机密目标、dismissRunProposals/publishStagingPlan/dismiss/revertLinkedMemoryRecords 的 suppressions 前置守卫、onHumanMessage flushSettlements .catch 与测试用例加固）已当场修齐 ｜ 去向：none

## 抓法
对照 `brain-hooks.ts:403`（`remember_preference`）读码审计 `packages/dsh-smart-assistant/src/host/routes/brain-routes.ts:624,649-657`。

## 现象与现场证据
- 源码 `brain-routes.ts:624` 只读取 `host.effectiveSessionTaint(sessionId).untrustedInput`，未读取 `.confidentialRead`。
- 构建 `proposal`（`:649-657`）时未写入 `confidentialContext: true`。
- `dream-coordinator.ts:1095-1099` 仅以 `!p.untrustedContext && !p.confidentialContext` 过滤，导致该条目进入 DREAM 外部整理提示词。

## 根因（读码确认）
- `handlePinMemory` 独立构建 `MemoryProposalRecord` 时漏掉了 `remember_preference` 已有的一致性字段 `confidentialContext`。

## 复现
1. 在 `cabinet-sealed` 或已持有 `confidentialRead` 的会话中，通过 `POST /api/cabinet.pin-memory` 将一条回复钉选至 `USER.md` 或 `shared/MEMORY.md`。
2. 检查 `shared/memory-proposals.json` 新条目缺少 `confidentialContext: true`，且在下次 DREAM 整理时进入外部模型输入。

## 修复方案（候选，未选定）
- 方案 A：在 `handlePinMemory` 同步读取 `confidentialRead`（及来源会话为 `cabinet-sealed`）并写入 `confidentialContext: true`（代价：极小，补单测）。
- 方案 B：在 `dream-coordinator.ts` 按 `proposal.sessionId` 二次查询污点（代价：历史冷会话污点若被淘汰仍会漏）。

## 修好定义
- 值域：`tests/host/coordinator-failure-matrix.spec.ts` `S6` — 验证从 `finance` (`cabinet-sealed`) 钉选记忆生成 `confidentialContext: true`。
- 表示：同上 `it()`。
- 时序：不适用 + 理由：同步读取当前会话污点与绑定。
- 相反证据：洁净 `cabinet-general` 钉选省略 `confidentialContext`。
