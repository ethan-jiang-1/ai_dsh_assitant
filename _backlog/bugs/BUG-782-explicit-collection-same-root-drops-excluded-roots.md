---
status: 排查中
severity: P0
opened: 2026-12-21
source: contract
---

# BUG-782：显式知识集合与 discovered 根同根时丢失 excludedRoots：cabinet-external 可 kb_search 嵌套机密集合

> 严重级别：P0（external 席可经 `kb_search` 检索 `shared/knowledge/secret/` 的 confidential 文档，命中被标成 `public`、不置 `confidentialRead` 污点——BUG-677 的同类泄露借「显式声明」回潮）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

合同定向探索：`shared/knowledge/index.yaml` 用 `collections:` 声明父集合 `pub`（path `.`，public）+ 子集合 `sec`（path `secret`，confidential）；再给 external 席加一条同根的显式 `seat.knowledge` 声明（`scope: shared, path: shared/knowledge, classification: public`），直调 `resolveSeatKnowledgeCollections` + `CabinetKnowledgeIndex.search`。

```
pnpm exec tsx runtime/tmp/scratch/round4/knowledge/probe-excluded-roots.ts
```

## 现象与现场证据

```
baseline ids: [ 'pub' ]
baseline excludedRoots: [".../shared/knowledge/secret"]
with explicit ids: [ 'pub', 'my-shared' ]
leak collection excludedRoots: undefined
search hits for confidential token: 1
hits: [{"id":"my-shared","path":"secret/payroll.md","cls":"public"}]
matchKnowledgeCollectionPath(canonical secret): {"matched":true,"id":"my-shared","classification":"public","trust":"curated"}
```

- `catalog.ts:359-364` 给 discovered 父集合算了 `excludedRoots`；`catalog.ts:489-502` 的 `toExplicitCollection` 返回对象没有 `excludedRoots`，`479-488` 只合并 classification / trust / untrustedFiles。
- `resolveSeatKnowledgeCollections` 的 `byId` 按 id 去重（不是 root）；`pub` 与显式 `my-shared` 同根不同 id，二者都进结果。
- `index-engine.ts:614` 用 `col.excludedRoots` 做子集合排除；`my-shared` 没有该字段 → 把 `secret/payroll.md` 索引在 `my-shared` 名下，`hit.classification = col.classification = public`。
- 相反证据：`tests/core/knowledge-round1-s2.spec.ts:105-106` 的 BUG-677 只测 discovered 分支的 excludedRoots 与 external 的 `matched === false`；BUG-678 的回归只测显式声明保持 untrustedFiles/分类升级，没测 excludedRoots 保留。

## 根因（读码确认）

- `toExplicitCollection` 只从 `discoveredMatch` 合并分类/可信度/untrustedFiles，漏了同根 discovered 父集合的 `excludedRoots`（同一语义两条路径，一条有排除面一条没有）。

## 复现

1. 建 `dataDir/shared/knowledge/{index.yaml, poll-notes.md, secret/payroll.md}`，index 写 `collections: [{id: pub, title: Pub, path: ., classification: public}, {id: sec, title: Sec, path: secret, classification: confidential}]`。
2. 给 cabinet-external 席的 `seat.knowledge` 加 `{id: my-shared, title: My Shared, scope: shared, path: shared/knowledge, classification: public, trust: curated}`。
3. `resolveSeatKnowledgeCollections({dataDir, seat})` → 含 `my-shared` 且 `excludedRoots === undefined`；`search('TOP_SECRET_PAYROLL_PROBE_998877', {collections})` → 1 条 `my-shared / secret/payroll.md / public`。

## 修复方案（候选，未选定）

- 方案 A：`toExplicitCollection` 继承 `discoveredMatch?.excludedRoots`，并把 excludedRoots 纳入合并白名单（代价：小，需补回归）。
- 方案 B：在 `resolveSeatKnowledgeCollections` 收尾对所有同 root 集合统一重算 excludedRoots（单一入口，代价：中，需复核最长前缀匹配）。
- 方案 C：禁止显式声明与 discovered 同 root（直接沿用 discovered 的更严密级）（代价：会悄悄丢主人的声明）。
