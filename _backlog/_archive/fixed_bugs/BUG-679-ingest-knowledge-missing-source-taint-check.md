---
status: 已修
severity: P0
opened: 2026-12-19
source: audit
---

# BUG-679：ingest_knowledge 未检查源文件 isConfidentialReadTarget / isUntrustedReadTarget

> 严重级别：P0（干净主席可将机密或外源目录直接降级洗白入库）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S3 回归 5/5 绿 · 相关 host suite 56/57→修复 principalInitiated 回归后 57/57 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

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

## 修好定义

1. ingestKnowledgeFile 对 sourceAbsPath 调 isConfidentialReadTarget / isUntrustedReadTarget；机密源（即使会话无污点）走 confidentialLeakRisk（不得自动 applied 到 shared 非机密）；外源源强制 effectiveTrust=external-untrusted；机密源指向 external 目标且非 principalInitiated 返回 403。
2. 回归覆盖干净主席 ingest 机密源不再直接 applied；inbox 源产 external-untrusted。

## 修复落地（2026-12-20）

- 变更：`src/host/growth-coordinator.ts` `ingestKnowledgeFile` 计算 `sourceConfidential = host.isConfidentialReadTarget(sourceAbsPath, ...)` 与 `sourceUntrusted = host.isUntrustedReadTarget(...)`；机密源并入 `confidentialLeakRisk`（共享非机密库自动 pending），外源并入 `deriveIngestTrust`（`principalInitiated` HTTP 入库保留显式背书）；机密源入 external 非 principal 403。
- 回归：`tests/host/round1-s3-taint.spec.ts` BUG-679：干净主席从 confidential 目录 ingest 得 `pending` + `confidentialContext`；inbox 源得 `external-untrusted`；既有 BUG-665 ingest-trust 测试仍过。
