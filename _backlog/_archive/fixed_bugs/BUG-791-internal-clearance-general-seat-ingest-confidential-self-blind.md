---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-791：clearance=internal 的 cabinet-general 席仍可 ingest classification: confidential：分类棘轮把整席知识库变成自身不可见

> 严重级别：P2（`validateKnowledgeCollection` 对 internal clearance 返回 corrupt，但 ingest 只判 `preset === 'cabinet-external'` 就放行 confidential → index 被棘轮成 confidential，`resolveSeatKnowledgeCollections` 变空，席连自己的知识库都看不见）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r3-knowledge-core.spec.ts + tests/host/round4-r3-knowledge-ingest.spec.ts 32/32 绿（修前 26 红） ｜ 去向：none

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

## 修好定义

- **值域**：`clearance: internal` 的 `cabinet-general` 席请求 `classification: confidential`（自带或他席目标）返回 400，不写文件、不棘轮 index；`cabinet-external` 原判继续。`it('BUG-791 value: an internal-clearance cabinet-general seat is refused confidential ingest (no self-blind ratchet)')`。
- **表示**：同判落在模型工具入口与 HTTP/confirm 入口（`ingestKnowledgeFile` 与 `resolveProposal` 都查 clearance，不只是 preset）。`it('BUG-791 timing: confirm-time classification edit to confidential is refused for an internal-clearance seat')`。
- **时序**：pending 确认时把 classification 改成 confidential 也被拒（不棘轮）；confidential clearance 席的合法 confidential ingest 不受影响。`it('BUG-791 representation: confidential-clearance seat still ingests confidential (no over-blocking)')`。
- **相反证据**：`tests/host/v6-slice2-growth-coordinator.spec.ts`「BUG-640 & BUG-645…」、`tests/core/knowledge-and-ifc.spec.ts`「validates knowledge collection schemas…」继续绿。

## 修复落地（2026-12-21）

- **变更**：`packages/dsh-smart-assistant/src/host/growth-coordinator.ts`：`ingestKnowledgeFile` 的密级许可从「只判 preset=external」改为「preset=external 或 clearance=internal 均拒 confidential（400）」；`resolveProposal` 的 confirm 分支同样判（含 `edits.classification`）。与 `validateKnowledgeCollection`/`isPermittedForSeat` 的规则对齐。
- **回归**：`tests/host/round4-r3-knowledge-ingest.spec.ts`：`BUG-791 value/timing/representation`（3 条，真实 harness + 注入一个 clearance=internal 的 cabinet-general 席）。修前红（ok:true 并棘轮成 confidential，席自己读回为空）→ 修后绿（400、不写文件、index 仍 internal；confidential 席合法 ingest 仍 applied）。相邻：`v6-slice2-growth-coordinator` 7/7、host 32/32。
- **残余风险**：`ingestFileIntoKnowledgeDir` 低层函数本身不持有席位语境，直接调用仍可传 confidential meta（probe 的直调走的就是这条非生产接缝）；生产入口（模型工具/HTTP/confirm）均经 coordinator 拦截。
