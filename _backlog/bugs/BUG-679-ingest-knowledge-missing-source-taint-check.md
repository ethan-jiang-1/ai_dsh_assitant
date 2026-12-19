---
status: 排查中
severity: P0
opened: 2026-12-19
source: audit
---

# BUG-679：ingest_knowledge 未检查源文件 isConfidentialReadTarget / isUntrustedReadTarget

> 严重级别：P0（干净主席可将机密或外源目录直接降级洗白入库）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：排查中

## 抓法

读码审计：对照 `docs/contracts/security.md` 的入库密级/污点合同与 `growth-coordinator.ts` 的 `ingestKnowledgeFile`，静态确认未对 `sourceAbsPath` 调用 `isConfidentialReadTarget` / `isUntrustedReadTarget`。

## 现象与现场证据
- 读码检查 [growth-coordinator.ts](../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts#L624-L663) 与 [growth-routes.ts](../../packages/dsh-smart-assistant/src/host/routes/growth-routes.ts#L138-L165)。
- `ingestKnowledgeFile` 计算 `sourceMayCarryConfidential` 与 `effectiveTrust` 仅检查调用会话污点 `taint` 与 `input.callerSeat.preset`，从未对 `input.sourceAbsPath` 调用 `this.host.isConfidentialReadTarget(...)` 或 `this.host.isUntrustedReadTarget(...)`。

## 根因（读码确认）
- 源文件本身的磁盘路径安全属性（机密 `authorizedDirs`、机密知识库、`<deskDir>/inbox/`、`<dshHome>/attachments/`、外源 `authorizedDirs`）未参与 `ingestKnowledgeFile` 的密级降级拦截与可信度派生。

## 复现
1. 在无污点的主席（`cabinet-general`）会话中直接调用 `ingest_knowledge`（无需先 `read` 源文件）。
2. 传入位于机密 `authorizedDir` 或 `<deskDir>/inbox/` 的 `file_path`，指定 `scope: "seat", targetSeatId: "<externalSeat>", classification: "public"` 或 `trust: "curated"`。
3. 观察未触发机密泄漏拦截或直接以 `curated` 落库。

## 修复方案（候选，未选定）
- 方案 A：在 `ingestKnowledgeFile` 入口先规范化 `sourceAbsPath` 并调用 `host.isConfidentialReadTarget` 与 `host.isUntrustedReadTarget`，命中机密强制 `sourceMayCarryConfidential = true`，命中外源强制 `effectiveTrust = "external-untrusted"`（代价：inbox 资料入库需主理人明确升级信任或保留 `external-untrusted`）。
- 方案 B：同时补记调用会话对应污点，并强制所有 `ingest_knowledge` 走人工确认卡（代价：增加合法内部文档入库的一步确认成本）。
