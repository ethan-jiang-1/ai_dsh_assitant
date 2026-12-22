---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-905：handleGrowth ingest-inbox 缺失 canonical inboxRoot 围栏与 inboxDispatchInFlight 互斥锁

> 严重级别：P1（软链逃逸 / 并发双入库）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：已修 ｜ 审查：agent — S6 4-shot 对抗复核抓出 #1–#10（软链 inbox 目录与 arrival.status、remember_preference already_present 渲染、revise_memory/45s 巩固/toggleRoutine/handleMemoryItem 写前守卫、confidentialContext 禁降级至任意非机密目标、dismissRunProposals/publishStagingPlan/dismiss/revertLinkedMemoryRecords 的 suppressions 前置守卫、onHumanMessage flushSettlements .catch 与测试用例加固）已当场修齐 ｜ 去向：none

## 抓法
对照 `workflow-routes.ts:46-75` 读码审计 `packages/dsh-smart-assistant/src/host/routes/growth-routes.ts:204-230`。

## 现象与现场证据
- 源码 `growth-routes.ts:204-230` 直接取 `join(host.deskDir, arrival.relativePath)` 传给 `growth.ingestKnowledgeFile({ ..., confirm: true, principalInitiated: true })`。
- 未调用 `roster.scanInboxNow()`、未校验 `isInsideDir(resolveCanonicalSync(...), inboxRoot)`、也未获取 `inboxDispatchInFlight` 锁。
- `host-fs-gateway.ts:396` 仅检查叶子 `lstatSync(src).isSymbolicLink()`，中间目录 `<deskDir>/inbox` 为软链时可逃逸并被当作 `curated` 入库。

## 根因（读码确认）
- `ingest-inbox` 未复用 `workflow-routes.ts` 的 inbox 安全读取与并发锁逻辑。

## 复现
1. 将 `<deskDir>/inbox` 替换为指向工作台外机密目录的软链并调用 `POST /api/cabinet.growth { action: "ingest-inbox", inboxId }`；或并发发送两次 `ingest-inbox` / `inbox dispatch`。

## 修复方案（候选，未选定）
- 方案 A：抽取共享 inbox 安全定位与互斥锁 helper（`scanInboxNow` + `findSymlinkBelowRoot` + `isInsideDir` + `inboxDispatchInFlight`）供 `workflow-routes.ts` 与 `growth-routes.ts` 共用（代价：小幅抽取）。
- 方案 B：仅在 `growth-routes.ts` 复制一份围栏逻辑（代价：易与 `workflow-routes.ts` 漂移）。

## 修好定义
- 值域：`tests/host/coordinator-failure-matrix.spec.ts` `S6` — 移除真目录后建软链 `<deskDir>/inbox` 实测返回 403。
- 表示：同上 `it()` — 同时覆盖路径穿越与软链目录逃逸。
- 时序：共享 `inboxDispatchInFlight` 防止并发双入库。
- 相反证据：既有合法 `inbox` dispatch/dismiss 用例全绿。
