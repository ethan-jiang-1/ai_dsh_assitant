---
status: 排查中
severity: P0
opened: 2026-12-21
source: contract
---

# BUG-783：`scope: mount` 可指向 `<dataDir>/advisors/<别席>/knowledge`：external 席以 public 标签检索别席机密知识

> 严重级别：P0（`validateKnowledgeCollection` 返回 ok、`resolveSeatKnowledgeCollections` 保留该集合，external 席 `kb_search` 直接命中另一机密席位的知识文档且标 `classification: public`，不触发 confidentialRead 污点）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

合同定向探索：安全合同写明 external 席「硬拒读 … 其他幕僚目录」且 mount 与 authorizedDirs 同规则。用真实 userHome/dshHome/dataDir 布局，给 external 席一条 `scope: mount, path: <dataDir>/advisors/finance/knowledge, classification: public` 的声明，直调 validate / resolve / search。

```
pnpm exec tsx runtime/tmp/scratch/round4/knowledge/probe-mount-inside-datadir.ts
```

## 现象与现场证据

```
validateKnowledgeCollection: {"kind":"ok","value":{"id":"peek","title":"Peek","scope":"mount","path":".../cabinet/advisors/finance/knowledge","classification":"public","trust":"curated","readOnly":true}}
isForbiddenAuthorizedDir(financeKb): undefined
collections: [{"id":"peek","cls":"public","root":".../cabinet/advisors/finance/knowledge"}]
hits: [{"id":"peek","path":"margin.md","cls":"public","trust":"curated"}]
```

- `catalog.ts:125-137` 的 mount 分支只调 `assertAllowedExternalRoot`；`catalog.ts:460-466` 运行期同。
- `ifc/paths.ts:243-296` 的 `isForbiddenAuthorizedDir` 只判 `covers(dataDir)` / inside `shared/confidential` / `covers(advisors)`——`<dataDir>/advisors/finance/knowledge` 既不覆盖 `advisors` 根也不在 `shared/confidential` 下 → 返回 undefined。
- `toExplicitCollection` 只对 `scope: shared|seat` 限制「必须在自己的知识根内」，mount 完全跳过；discoveredCollections 不含别席的集合，merge 也拿不到它的 confidential 级。
- 相反证据：`tests/core/knowledge-mount-fences.spec.ts` 测了 `~`/`userHome`/`.ssh`/`dshHome`/`shared/confidential`/`/etc`/`/` 与符号链接，但没有 `<dataDir>/advisors/<other>/knowledge` 用例。

## 根因（读码确认）

- 同一个禁区（`advisors/`）只拦了「覆盖根」（covers），没拦「位于根内」（inside）的 mount；mount 与 shared/seat 的「只允许自己的根」不对称。

## 复现

1. 建 `dataDir/advisors/finance/knowledge/index.yaml`（classification: confidential）+ `margin.md`。
2. 给 cabinet-external 席 `knowledge: [{id: peek, title: Peek, scope: mount, path: '<dataDir>/advisors/finance/knowledge', classification: public, trust: curated}]`。
3. `validateKnowledgeCollection(...)` → `kind: ok`；`resolveSeatKnowledgeCollections` 含 `peek`；`CabinetKnowledgeIndex.search` 命中 `margin.md` 且 `classification: public`。

## 修复方案（候选，未选定）

- 方案 A：`isForbiddenAuthorizedDir` 增加「insideOrEqual(dataDir/advisors) 就拒」（代价：可能过严，需确认合法用法）。
- 方案 B：在 `validateKnowledgeCollection` / `toExplicitCollection` 的 mount 分支额外拒 `isInsideDir(canonical, dataDir/advisors)` 与 shared/confidential、shared/dream（代价：多一个检查点，需共用 helper 防漂移）。
- 方案 C：`resolveSeatKnowledgeCollections` 末尾统一校验任何 collection root 不得与别席 `advisors/<id>/**` 相交（代价：需全部席位上下文）。
