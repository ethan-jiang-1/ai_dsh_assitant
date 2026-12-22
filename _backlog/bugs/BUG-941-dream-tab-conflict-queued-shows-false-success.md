---
status: 排查中
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-941：dream-tab.tsx 忽略 conflictQueued: true 返回值，无写入却弹绿色「已采纳整理建议」

> 严重级别：P1（双投影分歧 / 假成功提示）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：排查中

## 抓法
对照 `ambient-dock.tsx:208`、`memory-hub-panel.tsx:504` 审计 `src/client/panels/dream-tab.tsx:433-438`。

## 现象与现场证据
- 源码 `dream-tab.tsx:433-438` 丢弃 `await store.resolveMemoryProposal(...)` 的返回值，无条件调用 `toastOk(t('已采纳整理建议', 'Applied suggestion'))`。
- 后端 `brain-routes.ts:253-274` 命中冲突时返回 `{ ok: true, conflictQueued: true }`（未写入内存文件，仅入冲突队列）。

## 根因（读码确认）
- 与另外两个调用面口径不一致，未检查 `res.conflictQueued === true`。

## 复现
1. 在 DREAM 可选建议中采纳一条与现有条目冲突的记忆提案。
2. 观察 UI 弹出绿色「已采纳整理建议」，但 `USER.md` / `shared/MEMORY.md` 未写入且产生了一条 pending 冲突。

## 修复方案（候选，未选定）
- 方案 A：检查 `res.conflictQueued === true` 时改弹 warn 提示「存在口径冲突，已转入待裁决」（与 `memory-hub-panel.tsx` 对齐）（代价：极小）。
- 方案 B：抽取共享 `toastForProposalOutcome` helper 供三处调用面共用（代价：更防漂移）。
