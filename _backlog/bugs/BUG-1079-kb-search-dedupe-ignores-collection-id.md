---
status: 排查中
severity: P2
opened: 2026-12-25
source: audit
classes: [M8, M10]
---

# BUG-1079：KB 试搜去重键忽略 `collectionId`，跨集合同路径同行命中被吞

> 严重级别：P2（`seen` 键只用 `relativePath:lineStart`，两个集合（含不同席位）同路径同行号的命中被去重吞掉且无归属；命中数与列表少一条）｜发现：2026-12-25（Round-8 对抗审计 · r8-client-projection）｜状态：排查中

## 抓法
组件探针让两个 seat 的 `knowledgeBySeat` 各有一个集合 `c1`/`c2`，`kb-search` 各返回 `notes.md` L3 不同 snippet；点试搜看 UI。

## 现象与现场证据
```
PROBE-C2 hits text: notes.md:L3HIT-FROM-CHIEF
 ✓ ... PROBE-C2: multi-seat dedupe key ignores collectionId so same path/line hits collapse
```
探针断言：UI 含 `HIT-FROM-CHIEF`、不含 `HIT-FROM-ANALYST`、meta 为「命中 1 条」。两个集合 id 不同、`collectionTitle` 不同、snippet 不同。

## 根因（读码确认）
`client/panels/memory-hub-panel.tsx:513-519` 的 `const key = `${h.relativePath}:${h.lineStart}``；`core/types.ts:293-306` 的 `KnowledgeSearchHit` 有 `collectionId`/`collectionTitle`；渲染 `memory-playbooks-view.tsx:201-209` 只显示 `relativePath:Lx` + sectionPath + snippet，未显示 collection。

## 复现
两个席位（或同一席两套 collection）都有 `notes.md` 且命中同 lineStart → Memory Hub → playbooks → 试搜 → 只显示一条。

## 修复方案（候选，未选定）
- 方案 A：`key = `${h.collectionId}:${h.relativePath}:${h.lineStart}``，并在行内加 collection 标签。代价：小。
- 方案 B：不按 path 去重，按 score 排序保留全部并在 UI 显示 collectionTitle。代价：小。
- 方案 C：去重合并 snippet 计数。代价：小。
