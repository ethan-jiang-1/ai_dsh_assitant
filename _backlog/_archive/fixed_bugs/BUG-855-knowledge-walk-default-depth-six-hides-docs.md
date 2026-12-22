---
status: 已修
severity: P2
opened: 2026-12-22
source: audit
---

# BUG-855：`walkKnowledgeDirectoryTree` 默认 maxDepth=6 静默隐藏 7 层及更深的文档：kb_search 搜不到、docCount 少算

> 严重级别：P2（无 warning/sentinel 的静默截断：深度 ≥7 的知识文档永远不可检索）｜发现：2026-12-22（Round-5 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round5-s3-knowledge-residual.spec.ts + tests/host/round5-s3-pending-supersede.spec.ts 17/17 绿（修前 11 红），fresh-context 对抗复核 PASS ｜ 去向：none

## 抓法

Round-5 边界探针：在 `shared/knowledge` 下放深度 6 与深度 7 的两篇文档（token 各自唯一），走 `resolveSeatKnowledgeCollections` 的 docCount 与 `CabinetKnowledgeIndex.search`。

```
node --import tsx/esm runtime/tmp/scratch/round5/knowledge/probe-walk-depth-cap.ts
```

## 现象与现场证据

```
collections: [ { id: 'handbook', docCount: 1, ... } ]
{"query":"DEPTH_SIX_TOKEN","indexedFiles":1,"hits":[{"relativePath":"a/b/c/d/e/f/six.md","lineStart":2}]}
{"query":"DEPTH_SEVEN_TOKEN","indexedFiles":1,"hits":[]}
```

- 源码：`packages/dsh-smart-assistant/src/core/knowledge/catalog.ts:307` `const maxDepth = opts.maxDepth ?? 6`；`:309` `depth > maxDepth` 直接 return。`collectFilesForCollection`（`index-engine.ts:116-130`）与 `countKnowledgeDocuments`（`catalog.ts:338`）都没传 `maxDepth`，也不产生截断标记。
- 合同：`docs/contracts/data-model.md:17`「`shared/knowledge/`：…可由 `kb_search` 检索」；`host/verify-tool.ts:871` 的 kb_search 描述也承诺覆盖全部允许集合。没有文档提到深度上限。

## 根因（读码确认）

目录遍历默认深度 6 的常量从未被告知调用方，既无 warning 也无 `truncated` 字段；深度 7 的文件既不进 docCount 也不进 FTS。

## 复现

1. `shared/knowledge` 下写 `a/b/c/d/e/f/six.md`（深度 6）与 `a/b2/c/d/e/f/g/seven.md`（深度 7），加单集合 `index.yaml`。
2. `resolveSeatKnowledgeCollections(...)` → `docCount: 1`（不是 2）。
3. `CabinetKnowledgeIndex.search({query:'DEPTH_SEVEN_TOKEN'})` → `hits: []`；深度 6 对照命中。

## 修复方案（候选，未选定）

- 方案 A：知识遍历去掉默认深度上限（或 `collectFilesForCollection` 显式传大值）；walker 已跳过 symlink，无环风险。代价：极深目录每次搜索的 stat 成本。
- 方案 B：保留上限但把截断事实 surface 出来（search 返回 `truncated` / 集合带 warning）。代价：诚实但文档仍搜不到。
- 方案 C：默认提到 24 并加 B 的 sentinel。代价：折中。

## 修好定义

- 值域：深度 7 的文档计入 `docCount` 并可被 `kb_search` 命中；深度 6 对照仍命中；`docCount` 不再少算。`it('BUG-855 值域: 7 层文档计入 docCount 并可检索')`
- 表示：不传 `maxDepth` 时无默认深度截断；显式 `maxDepth` 仍限制遍历（既有选项语义保留）。`it('BUG-855 表示: 显式 maxDepth 仍限制遍历')`
- 时序：初始搜索后新增深度 7 文档 → 再次 `resolveSeatKnowledgeCollections` + search 命中。`it('BUG-855 时序: 深文档加入后重新搜索可命中')`
- 相反证据：`docs/contracts/data-model.md:17`（shared/knowledge 可由 kb_search 检索）合同赢；无旧断言依赖 6 层截断。
