---
status: 排查中
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-933：validateDreamModelOutput 放行 1 字符 evidence、未核验 contradicts 存在且纳入已拒绝提案

> 严重级别：P1（幻觉防线失效 / 冲突伪造）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：排查中

## 抓法
读码审计 `packages/dsh-smart-assistant/src/core/dream/plan.ts:156-162,205,260-266`。

## 现象与现场证据
- 源码 `plan.ts:205`：`rawEvidence.every(ev => corpus.includes(normalizeCorpusText(ev)))` 未设最小长度或实质词要求，`evidence: ["-"]` 或 `["a"]` 即可通过。
- `plan.ts:260-266`：模型输出的 `contradicts` 未与 `diskLineSets[targetFile]` 校验存在性，可直接作为 `existingClaim` 写入 `shared/conflicts.json`。
- `plan.ts:156`：`corpus` 纳入了全部 `cleanProposals`（未过滤 `dismissed`/`reverted`），使已拒绝内容仍可充当合法依据。

## 根因（读码确认）
- grounding 检验缺少最小证据长度、状态过滤与 `contradicts` 磁盘锚定。

## 复现
1. 向 `validateDreamModelOutput` 传入含 `evidence: ["a"]` 或虚构 `contradicts` 的模型 JSON，观察其被接纳并推入冲突/提案输出。

## 修复方案（候选，未选定）
- 方案 A：限定 `evidence` 去空白后最小长度（如 >=6 字符或 >=2 个词元），`corpus` 仅纳入活跃/已应用提案，且 `contradicts` 必须在 `diskLineSets[targetFile]` 中真实命中（代价：极小，补正负例单测）。
- 方案 B：仅过滤 `dismissed`/`reverted` 与校验 `contradicts`（代价：1 字符 evidence 仍可绕过 grounding）。
