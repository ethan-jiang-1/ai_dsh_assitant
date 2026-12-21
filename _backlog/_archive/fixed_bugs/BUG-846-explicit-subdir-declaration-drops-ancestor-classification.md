---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-846：显式声明指向 discovered 机密集合的子目录时取不到祖先密级：external 席把子目录标 public 并检索到机密文档

> 严重级别：P1（BUG-782 的同根修复只认 `rootPath === canonicalAbs` 的精确匹配；显式 `scope: shared|seat` 指向某 discovered 机密集合**内部子目录**时 `discoveredMatch` 为 undefined → 按声明的 `public` 处理，external 席可检索机密文档）｜发现：2026-12-21（Round-4 修复 R1 邻格探针）｜状态：已修 ｜ 审查：agent — tests/core/round4-r1-knowledge-*.spec.ts + round4-r1b 12/12 绿（修前红） ｜ 去向：none

## 抓法

修 BUG-782 时的邻格探针：`shared/knowledge/index.yaml` 的 `collections:` 里 `sec`（path `secret`，confidential），给 external 席一条指向 `shared/knowledge/secret/sub` 的显式 `scope: shared, classification: public` 声明。探针 `runtime/tmp/scratch/round4/r1/probe-explicit-subdir-downgrade.ts`。

```
pnpm exec tsx runtime/tmp/scratch/round4/r1/probe-explicit-subdir-downgrade.ts
```

## 现象与现场证据

```
{ id: 'sub', cls: 'public', excl: undefined }
hits [{"id":"sub","p":"payroll.md","cls":"public"}]
```

- `core/knowledge/catalog.ts` 的 `toExplicitCollection` 只做 `discoveredCollections.find(c => c.rootPath === canonicalAbs)`（精确同根），不会匹配祖先 root。
- BUG-782 的 exit 重算只给父集合补 `excludedRoots`，不会给子目录集合提升 `classification` / `trust` / `untrustedFiles`。

## 根因（读码确认）

- 「显式声明只能抬高、不能降级」的合并只覆盖同 root；指向 discovered 集合内部子目录的声明没有继承祖先的密级/可信度/untrustedFiles 地板。

## 复现

1. 建 `shared/knowledge/index.yaml`（`pub` path `.` public + `sec` path `secret` confidential, trust external-untrusted, untrustedFiles `sub/payroll.md`）。
2. external 席 `knowledge: [{id:'sub', scope:'shared', path:'shared/knowledge/secret/sub', classification:'public'}]`。
3. `resolveSeatKnowledgeCollections` → 结果含 `sub` 且 `classification: public`；`CabinetKnowledgeIndex.search` 命中 `payroll.md` 且标 public。

## 修复方案（候选，未选定）

- 方案 A（已采）：`toExplicitCollection` 除精确同根外，再找所有祖先 discovered 集合（`isInsideDir(canonicalAbs, c.rootPath)`），取最严 classification / 任一 external-untrusted / 并集 untrustedFiles 作地板；显式声明只可抬高不可降级。

## 修好定义

- 值域：祖先 classification 为 public/internal/confidential × 显式声明为 public/internal/confidential × `scope: shared|seat` → 合并后取最严（`internal` 不压 `confidential`、`public` 不压 `internal`）；`trust: external-untrusted` 与 `untrustedFiles` 并集继承；非祖先的兄弟路径保持声明值。`tests/core/round4-r1b-knowledge-subdir-floor.spec.ts` 的 4 个 `it()`（`BUG-846: ...`）。
- 表示：同一份子目录声明无论写成 `shared/knowledge/secret/sub` 还是祖先精确 root，密级判定一致；`fileTrustForCollection` 对祖先登记为 untrusted 的文档返回 `external-untrusted`。
- 时序：显式声明与 discovered 合并发生在每次 `resolveSeatKnowledgeCollections` 解析时（无缓存）；解析后 `kb_search` 的 hit classification 跟随地板。
- 相反证据：`tests/core/round4-r1-knowledge-excluded-roots.spec.ts`（BUG-782）与 `knowledge-mount-fences` 等既有 suite 继续绿；兄弟路径不误伤由第 3 个 `it()` 覆盖。

## 修复落地（2026-12-21）

- 变更：`core/knowledge/catalog.ts` 的 `toExplicitCollection` 增加 `discoveredAncestors`（祖先 discovered 集合）参与 classification/trust/untrustedFiles 的单调合并。
- 回归：`tests/core/round4-r1b-knowledge-subdir-floor.spec.ts` 4 个 it（修前红 3 failed / 1 passed → 修后 4/4 绿）；`round4-r1-knowledge-excluded-roots` + `round4-r1-knowledge-mount-advisors` 8/8 绿（合计 12/12）。
