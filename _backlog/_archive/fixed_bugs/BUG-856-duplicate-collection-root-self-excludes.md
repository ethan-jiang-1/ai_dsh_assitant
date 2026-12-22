---
status: 已修
severity: P2
opened: 2026-12-22
source: audit
---

# BUG-856：两个 `collections[]` 条目指向同一根目录会互相把对方根加入 excludedRoots：整目录搜不到

> 严重级别：P2（同一目录被两条声明引用 → 彼此自排除 → indexedFiles 0、hits 0，docCount 却说有 1 篇）｜发现：2026-12-22（Round-5 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round5-s3-knowledge-residual.spec.ts + tests/host/round5-s3-pending-supersede.spec.ts 17/17 绿（修前 11 红），fresh-context 对抗复核 PASS ｜ 去向：none

## 抓法

Round-5 边界探针：`index.yaml` 的 `collections[]` 写两条指向同一归一化根（`path: .` 与 `path: ./`）的集合，看 `excludedRoots` 与 search 结果。

```
node --import tsx/esm runtime/tmp/scratch/round5/knowledge/probe-duplicate-root-self-exclude.ts
```

## 现象与现场证据

```
[
  { id: 'handbook', path: 'shared/knowledge', docCount: 1, excludedRoots: [ '…/cabinet/shared/knowledge' ] },
  { id: 'handbook-alias', path: 'shared/knowledge', docCount: 1, excludedRoots: [ '…/cabinet/shared/knowledge' ] }
]
{"indexedFiles":0,"hitCount":0}
```

- 源码：`packages/dsh-smart-assistant/src/core/knowledge/catalog.ts:444-451` 计算 `excludedRoots` 时用 `other !== col && isInsideDir(other.rootPath, col.rootPath)`；`isInsideDir` 对相等也为 true（`core/ifc/paths.ts:166-171`），于是两个同根条目互相排除。`collectFilesForCollection`（`index-engine.ts:119-120`）随后把所有文件丢掉。
- 合同：`docs/contracts/security.md:13`「嵌套集合根对父集合是排除面，父集合枚举/匹配不落入子集合」——同根不是嵌套子集合；`docs/contracts/data-model.md:17` 声明集合可由 kb_search 检索。

## 根因（读码确认）

`excludedRoots` 的过滤条件把「同根」也当「嵌套」；出口层的 recompute（`catalog.ts:671-677`）只排严格不同根，所以只有 discovery 这一条路径会自排除。

## 复现

1. `shared/knowledge/index.yaml` 写两条 `collections`：`{id: handbook, path: '.', ...}` 与 `{id: handbook-alias, path: './', ...}`；放 `guide.md` 含 `DUPLICATE_ROOT_TOKEN`。
2. `resolveSeatKnowledgeCollections` → 两个集合 `docCount: 1` 但 `excludedRoots` 指向自己根。
3. `search('DUPLICATE_ROOT_TOKEN')` → `indexedFiles: 0, hitCount: 0`。

## 修复方案（候选，未选定）

- 方案 A：`other.rootPath !== col.rootPath && isInsideDir(...)`，同根不再自排除。代价：同根两条会重复命中，需考虑去重。
- 方案 B：在解析/发现期拒绝重复归一化根的条目（锁死或丢弃）。代价：现在合法的 index 会被拒。
- 方案 C：合并同根条目（取最高 classification、并集 untrustedFiles）。代价：改动最大，语义最合理。

## 修好定义

- 值域：两条 `collections[]` 指向同一归一化根（`.` 与 `./`）→ 两边 `excludedRoots` 都不含自身根，search 有命中。`it('BUG-856 值域: 同根两个集合都不再被自排除')`
- 表示：同根别名拼写（`.` 与 `./`）同判可检索；嵌套子集合仍被排除（既有不变量）。`it('BUG-856 表示: 同根别名拼写（. 与 ./）同判可检索')`
- 时序：新增第二个同根条目后搜索仍命中（不会把目录清空）。`it('BUG-856 时序: 加第二个同根条目后搜索仍命中')`
- 相反证据：`docs/contracts/security.md:13` 嵌套集合排除合同保留；既有嵌套测试不改。
