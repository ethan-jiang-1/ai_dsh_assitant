---
status: 排查中
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-905：handleGrowth ingest-inbox 缺失 canonical inboxRoot 围栏与 inboxDispatchInFlight 互斥锁

> 严重级别：P1（软链逃逸 / 并发双入库）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：排查中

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
