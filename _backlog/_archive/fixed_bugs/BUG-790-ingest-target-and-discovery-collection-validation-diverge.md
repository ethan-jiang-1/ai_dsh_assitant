---
status: 已修
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-790：ingest 目标解析与发现对 `collections[]` 合法性判定不一致：非法 id / 缺 title 入库成功但集合永不成立

> 严重级别：P2（`resolveKnowledgeIngestTarget` 接受 `id: 'Market Report'`（违反 KNOWLEDGE_ID_RE）或缺 title 的条目并当有效目标；discovery 跳过它 → 入库 applied 写入文件，但没有任何集合会 walk 它）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r3-knowledge-core.spec.ts + tests/host/round4-r3-knowledge-ingest.spec.ts 32/32 绿（修前 26 红） ｜ 去向：none

## 抓法

对照 `ingest-target.ts` 的 `readIndexCollections` 与 `catalog.ts` 的 discovery 对同一 index.yaml 的校验，用非法 id / 缺 title 直调两条路径。

```
pnpm exec tsx runtime/tmp/scratch/round4/knowledge/probe-ingest-target-mismatch.ts
```

## 现象与现场证据

```
== invalid id (uppercase+space)
discovered ids: []
ingest target ok: true {"dir":".../shared/knowledge/m","id":"Market Report"}
written: .../shared/knowledge/m/note.md
discovered ids after: ["shared-knowledge"] docCounts: [1]
== valid control
discovered ids: ["market"]
```

- `ingest-target.ts:67-76` 只判 `entryId === ''`；`catalog.ts:321-325` 还要求 `KNOWLEDGE_ID_RE.test` 且 title 非空；`catalog.ts:40` 是 `KNOWLEDGE_ID_RE`。
- `ingest-target.ts:104-109` 的 entries 为空时退化为 single layout。
- 相反证据：`knowledge-ingest-seams.spec.ts` 的 BUG-661 只测合法条目的「入库成功但无人索引」；无非法 id/缺 title 的跨路径用例。

## 根因（读码确认）

- 两条读同一份 index.yaml 的路径各写一套合法性判定，取值域不同（一处认、一处不认）。

## 复现

1. `shared/knowledge/index.yaml` 写 `collections: [{id: 'Market Report', title: Market, path: m, classification: internal, trust: curated}]`，建 `m/`。
2. `discoverKnowledgeDirectory(...)` → `[]`。
3. `resolveKnowledgeIngestTarget({dataDir, scope:'shared', collectionId:'Market Report'})` → `ok:true, dir: .../m`。
4. 入库后 discovery → `[{id:'shared-knowledge', classification:'confidential'}]`，不是 Market Report。

## 修复方案（候选，未选定）

- 方案 A：`readIndexCollections` 复用 `KNOWLEDGE_ID_RE` 与 title 检查（代价：需同步跳过 vs 报错的语义）。
- 方案 B：抽出 `parseCollectionsIndex(doc)` 单一函数，两条路径都调用（代价：改两处导入与测试，能根除 drift）。
- 方案 C：放宽 discovery 的 id 规则（代价：id 进 URL/UI 需转义，validate 规则也要一致）。

## 修好定义

- **值域**：`collections[]` 条目与 discovery 共用同一解析（`KNOWLEDGE_ID_RE`、非空 title、安全相对 path、canonical 仍在根内）；非法 id / 缺 title 不再被 ingest-target 认作合法目标，返回 ok:false 且候选只列合法 id。`it('BUG-790 value: invalid collection ids and missing titles are rejected by ingest-target exactly as discovery rejects them')`。
- **表示**：id/title 前后空白按 trim 后同判；合法控制项仍可解析。`it('BUG-790 representation: trimmed valid id/title resolve in both paths; invalid id stays unselectable')`。
- **时序**：修好 index.yaml 后下一次 resolve 立即认到该集合（无缓存）。`it('BUG-790 timing: repairing index.yaml makes a previously rejected collection ingestable')`。
- **相反证据**：`tests/host/knowledge-ingest-seams.spec.ts`「BUG-661…」与 `tests/core/knowledge-round1-s2.spec.ts`「BUG-676/677/678」继续绿。

## 修复落地（2026-12-21）

- **变更**：`packages/dsh-smart-assistant/src/core/knowledge/catalog.ts`：新增共享 `parseKnowledgeIndexCollections(doc, rootDir)`（`KNOWLEDGE_ID_RE`、非空 title、归一化安全 path、canonical 仍在根内）；`discoverKnowledgeDirectory` 与 `src/core/knowledge/ingest-target.ts` 的 `readIndexCollections` 都调用它；ingest-target 对「只含非法条目」的 index 在显式请求未知 collectionId 时返回 `ok:false`（候选 []），单集合 id 也按 `KNOWLEDGE_ID_RE` 校验。
- **回归**：`tests/core/round4-r3-knowledge-core.spec.ts`：`BUG-790 value/representation/timing`（3 条）。修前红（非法 id/缺 title 时 target ok:true）→ 修后绿。相邻：`knowledge-ingest-seams` 9/9、`knowledge-round1-s2` 6/6、core 78/78。
- **残余风险**：无 collectionId 且 index 只有非法条目时仍按 single layout 写根目录，随后 discovery 会 lockedDown 为默认 collection（可见但 confidential）；显式请求未知 id 一律 400。
