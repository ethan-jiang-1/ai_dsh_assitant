---
status: 排查中
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-791：clearance=internal 的 cabinet-general 席仍可 ingest classification: confidential：分类棘轮把整席知识库变成自身不可见

> 严重级别：P2（`validateKnowledgeCollection` 对 internal clearance 返回 corrupt，但 ingest 只判 `preset === 'cabinet-external'` 就放行 confidential → index 被棘轮成 confidential，`resolveSeatKnowledgeCollections` 变空，席连自己的知识库都看不见）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

合同定向：对照 `validateKnowledgeCollection` 的 clearance 校验与 `growth-coordinator.ts:639` 的 ingest 分类判定，实跑 ingest。

```
pnpm exec tsx runtime/tmp/scratch/round4/knowledge/probe-internal-clearance-ingest.ts
```

## 现象与现场证据

```
before ids: ["analyst-knowledge"]
validateKnowledgeCollection(confidential, clearance internal): corrupt
index after: id: analyst-knowledge | title: Analyst KB | classification: confidential ...
after ids: []
seat can still see its knowledge? false
```

- `growth-coordinator.ts:639` 只判 `preset === 'cabinet-external'`，未判 `clearance === 'internal'`。
- `validateKnowledgeCollection` 对 clearance=internal + confidential 返回 corrupt，两条路径不一致。
- 相反证据：`knowledge-round1-s2.spec.ts` 的 BUG-640 只测 external 席 confidential ingest 被拒。

## 根因（读码确认）

- ingest 的密级许可只看 preset，不看 `seat.clearance`；棘轮把集合升为 confidential 后，internal clearance 席自己也不满足 `isPermittedForSeat`。

## 复现

1. 建 clearance=internal 的 cabinet-general 席及 `advisors/<id>/knowledge/index.yaml`。
2. 以该席身份 ingest 一份 `classification: confidential` 的文档。
3. 读回 index → classification 变 confidential；`resolveSeatKnowledgeCollections` 结果 `[]`。

## 修复方案（候选，未选定）

- 方案 A：ingest 的许可判定复用 `validateKnowledgeCollection` 的 clearance 规则（代价：小）。
- 方案 B：只有 `seat.clearance === 'confidential'` 才允许写 confidential（代价：小）。
- 方案 C：棘轮前先校验该席能否读回目标密级（代价：多一次解析）。
