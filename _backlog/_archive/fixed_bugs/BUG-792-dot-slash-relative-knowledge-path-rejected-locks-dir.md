---
status: 已修
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-792：`path: ./market` 这类合法相对拼写被 `isSafeRelativeSubpath` 拒绝：集合静默消失并整目录锁成 confidential

> 严重级别：P2（`./market` / `./` 是合法的相对拼写却被当越界，集合静默消失；discovery 返回 lockedDown 的 `shared-knowledge` confidential 级）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r3-knowledge-core.spec.ts + tests/host/round4-r3-knowledge-ingest.spec.ts 32/32 绿（修前 26 红） ｜ 去向：none

## 抓法

值域/表示轴：用 `./market` 与 `market` 对照 discovery 与 ingest target。

```
pnpm exec tsx runtime/tmp/scratch/round4/knowledge/probe-dot-slash-path.ts
```

## 现象与现场证据

```
isSafeRelativeSubpath('./market'): false
discovery: [{"id":"shared-knowledge","cls":"confidential"}]
ingest target: 退回 single layout
```

- `catalog.ts:85-91` 的 `isSafeRelativeSubpath` 把 `.` 段与 `..` 一起拒绝。
- 集合因 `if (subPath !== '.' && !isSafeRelativeSubpath(subPath)) continue` 被跳过；`out.length === 0` → `lockedDown()`（confidential）。
- 相反证据：无测试覆盖 `./` 前缀的合法路径。

## 根因（读码确认）

- 相对路径规范化（`.` 段）与越界判定混在一起：没有先 normalize 再判。

## 复现

1. 写 `collections: [{id: market, title: Market, path: ./market, classification: internal}]`。
2. `discoverKnowledgeDirectory` → 只剩 lockedDown 的 `shared-knowledge`（confidential）。
3. 把 path 改成 `market` → 恢复正常。

## 修复方案（候选，未选定）

- 方案 A：先 normalize 相对路径（去掉 `.` 段）再判越界（代价：小）。
- 方案 B：`isSafeRelativeSubpath` 接受 `.` 段但拒绝 `..`（代价：小，需单测）。
- 方案 C：在 discovery 报错指出非法 path，而非静默跳过（代价：语义变化）。

## 修好定义

- **值域**：`./market`、`market`、`market/`、`./market/` 归一为同一安全相对路径；`../x`、绝对路径、盘符仍拒绝。`it('BUG-792 value: ./market, market and ./market/ are the same safe relative path')`。
- **表示**：discovery 与 `resolveKnowledgeIngestTarget` 对同一拼写给出同一集合（不再只剩 lockedDown 的 shared-knowledge）。`it('BUG-792 representation: discovery and ingest-target agree for every relative spelling of the collection path')`。
- **时序**：`./market` 声明下入库后重新 discovery 仍见该集合且可搜到文档。`it('BUG-792 timing: an ingest into ./market stays discoverable and searchable after the index is read again')`。
- **相反证据**：`tests/core/knowledge-round1-s2.spec.ts` 的 `BUG-677/678` 与 `tests/core/round4-r1-knowledge-excluded-roots.spec.ts` 的路径围栏用例继续绿（`..` 穿越仍拒）。

## 修复落地（2026-12-21）

- **变更**：`packages/dsh-smart-assistant/src/core/knowledge/catalog.ts`：新增 `normalizeSafeRelativeSubpath`（去 `.` 段/重复分隔符、`..`/绝对/盘符仍拒，`.`/`./` 归一为 `.`），`isSafeRelativeSubpath` 改由它实现；discovery、`validateKnowledgeCollection` 存盘 path、`resolveUntrustedFiles` 与 `src/core/knowledge/ingest-target.ts` 的共享解析统一使用归一化路径。
- **回归**：`tests/core/round4-r3-knowledge-core.spec.ts`：`BUG-792 value/representation/timing`（3 条）。修前红（`./market` false → lockedDown shared-knowledge confidential；target 退回 single layout）→ 修后绿（4 种拼写均得 market 且 target dir=market，入库后可搜到）。相邻：`knowledge-round1-s2` 6/6、`round4-r1-*` 8/8、core 78/78。
- **残余风险**：`path: .` 的显式 `knowledge:` 声明现在通过 `isSafeRelativeSubpath`，但仍会被 `resolveSeatKnowledgeCollections` 的根内围栏拒绝（shared/seat 各自的根）；未放开 `..` 或绝对路径。
