---
status: 排查中
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-904：resolveProposal 允许将 confidentialContext: true 知识提案确认进 shared 非机密知识库

> 严重级别：P1（跨档泄密 / 知识库降密）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：排查中

## 抓法
读码审计 `packages/dsh-smart-assistant/src/host/growth-coordinator.ts:895-900`。

## 现象与现场证据
- 源码 `growth-coordinator.ts:895-900` 仅在 `targetSeat !== undefined`（非 `shared`）时检查外联席不能入库 `confidential`。
- 当 `target.targetScope === 'shared'` 且 `target.confidentialContext === true` 时，未禁止 `cls !== 'confidential'`，也无 `confirmConfidential` 二次确认标志。

## 根因（读码确认）
- 只拦截了“外联席位持有机密”，漏掉了“机密提案以 `internal`/`public` 身份落盘 `shared/knowledge/` 后被外联席 `kb_search` 搜出”。

## 复现
1. 从 `confidentialRead` 会话或 `cabinet-sealed` 交付物发起 `ingest_knowledge(scope: "shared")`，产生 `pending` 提案（`confidentialContext: true`, `classification: "internal"`）。
2. 调用 `POST /api/cabinet.growth { action: "resolve", id, decision: "confirm" }`。
3. 确认文件以 `internal` 密级落盘 `shared/knowledge/`，外联席可直接检索。

## 修复方案（候选，未选定）
- 方案 A：`target.confidentialContext === true` 且目标为 `shared` 时，强制 `cls === 'confidential'`（禁止降为 `public`/`internal`）或要求显式 `confirmConfidential: true`（代价：需同步记忆面板弹窗）。
- 方案 B：拒绝一切带 `confidentialContext: true` 的 `shared` 入库（代价：阻止高管把脱敏内容放入共享机密库）。
