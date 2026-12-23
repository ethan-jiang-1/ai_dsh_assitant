---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-976：`CabinetKnowledgeIndex.search` 在集合变空时残留旧索引行；`syncFiles` 非事务提前提交 `content_hash`

> 严重级别：P1（已删/新排除文档长期滞留 FTS5 库，且同步中断会导致 `kb_docs` 与 `kb_chunks_fts` 永久失步无法自愈）｜发现：2026-12-23（Round-7 对抗审计 · Squad 2 · Knowledge）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（42c9d3c4）检出 6 项问题并已全部原地修绿（76/76 + 10/10）｜去向：none

## 抓法
RE-31 文件删除守恒探针 + `syncFiles` 崩溃原子性读码审计。

## 现象与现场证据
- 删除集合内全部文件并重新调用 `idx.search(...)` 后：`after deleting all files search hits: 0`，但 `stale rows left in kb_docs / kb_chunks_fts: { n: 2 } { n: 2 }`。
- `packages/dsh-smart-assistant/src/core/knowledge/index-engine.ts:649-670` 在 autocommit 下先执行 `upsertDocStmt.run(..., contentHash, ...)`，再循环写 `kb_chunks` 与 `kb_chunks_fts`；中断后下次因 `prev.contentHash === contentHash`（628 行）永久跳过重建。

## 根因（读码确认）
`index-engine.ts:747-749` 在 `files.length === 0` 时提前返回，绕过 `syncFiles` 的过期行清理；`syncFiles`（591-693 行）未包裹 SQLite 事务。

## 复现
1. 索引含 2 份文档的集合后删除全部文档。
2. 再次调用 `idx.search(...)` 并直接查询 `kb_docs` 与 `kb_chunks_fts` → 仍有 2 行残留。
3. 代码层在 `upsertDocStmt.run` 与 chunk 循环间抛错/中断 → 后续搜索因 hash 匹配不再自愈。

## 修复方案（候选，未选定）
- 方案 A（推荐）：按文档或整批 `syncFiles` 包裹 `BEGIN IMMEDIATE`/`COMMIT`/`ROLLBACK`，且当 DB 已打开而 `files.length === 0` 时仍清理 `scopedCols` 过期行。（代价：批量同步反而更快且保证原子性。）
- 方案 B：将 `upsertDocStmt.run` 移至 chunk 插入之后并在 `extractable = 1` 时核对 chunk 数>0 作为自愈条件。（代价：额外一次轻量校验。）
## 修好定义
- 值域：空集合且未建库时不创建 `kb-index.db`；已建库后删光文件会清理 `kb_docs`/`kb_chunks`/`kb_chunks_fts`（`tests/core/knowledge-and-ifc.spec.ts` BUG-976）。
- 表示：不适用（SQLite 派生索引内部事务）。
- 时序：`syncFiles` 包裹 `BEGIN IMMEDIATE`/`COMMIT`/`ROLLBACK` 且 `upsertDocStmt` 移至 chunk/FTS 插入之后；多文件中途失败整批回滚并可复用实例自愈；空集合仅忽略缺失/损坏错误，非损坏错误显式抛出。
- 相反证据：对齐 BUG-788 派生索引自愈契约。
