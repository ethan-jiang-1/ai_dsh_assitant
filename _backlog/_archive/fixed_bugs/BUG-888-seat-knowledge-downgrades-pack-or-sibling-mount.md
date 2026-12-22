---
status: 已修
severity: P0
opened: 2026-12-23
source: contract
---

# BUG-888：seat.knowledge 可将 pack.yaml 或兄弟 seat.knowledge 的 confidential/external-untrusted 挂载降级并丢弃 untrustedFiles

> 严重级别：P0（密级与可信度降级（BUG-782/846 邻格））｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：已修 ｜ 审查：agent — S2 4-shot 对抗复核抓出 3 项（collections:[] / scope:shared 跨席 / pack.ts 同步）已当场修齐 · 相关 112/112 + typecheck 5/5 绿 ｜ 去向：none

## 抓法
读码审计 `src/core/knowledge/catalog.ts:550-555,599-610,696-700`，并实跑 Node 24 探针验证 `packKnowledge` 被 `seat.knowledge` 覆盖降级。

## 现象与现场证据
- 源码 `packages/dsh-smart-assistant/src/core/knowledge/catalog.ts:599-605` 只在 `discoveredCollections` 中查找同根/祖先密级，而 `pack.yaml` 挂载与前序 `seat.knowledge` 挂载只写入 `resolvedCollections`。
- `catalog.ts:700` 的 `excludedRoots` 跳过同根（`root !== col.rootPath`），且 `byId.set(col.id, col)` 允许覆盖同 id 条目。
- 实跑探针输出：`P_KB_CROSS_AND_DOWNGRADE.packDowngrade: [{"id":"corp-pub","cls":"public","trust":"curated"}]`（`packKnowledge` 明确声明 `confidential` / `external-untrusted`）。

## 根因（读码确认）
- `toExplicitCollection` 未将已解析的 `packKnowledge` 与同席其他 `seat.knowledge` 条目纳入单调密级/可信度与 `untrustedFiles` 继承基线。

## 复现
1. 向 `resolveSeatKnowledgeCollections` 传入 `packKnowledge: [{ id: "corp-sec", scope: "mount", path: corp, classification: "confidential", trust: "external-untrusted" }]` 与 `seat.knowledge: [{ id: "corp-pub", scope: "mount", path: corp, classification: "public", trust: "curated" }]`。
2. 检查返回的集合元数据：`corp-pub` 保持 `classification: "public"`、`trust: "curated"`。

## 修复方案（候选，未选定）
- 方案 A：将所有先序层（`discovered` + `pack` + 同席/跨席声明）的同根与祖先集合纳入统一单调上限计算（`max(classification)`, `max(trust)`, 并集 `untrustedFiles`），并禁止 `seat.knowledge` 同 `id` 覆写 `pack`（代价：需补充跨层单调性不变量测试）。
- 方案 B：在 `validateSeatKnowledge` 拒绝任何与 `packKnowledge` 重叠的路径（代价：合法的“只引用同根更窄子目录”用例会被拦）。

## 修好定义
- 值域：`tests/core/knowledge-and-policy-invariants.spec.ts` `BUG-888: seat.knowledge cannot downgrade pack.yaml or sibling mount classification/trust regardless of order`。
- 表示：同上 `it()` — 覆盖同根、子目录及颠倒顺序 `[public, confidential]`。
- 时序：不适用 + 理由：纯函数单遍归约，顺序无关。
- 相反证据：既有 `BUG-782`/`BUG-846` 全部测试全绿。
