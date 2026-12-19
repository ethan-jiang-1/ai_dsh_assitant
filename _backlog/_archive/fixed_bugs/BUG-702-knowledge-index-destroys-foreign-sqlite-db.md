---
status: 已修
severity: P1
opened: 2026-12-19
source: contract
---

# BUG-702：CabinetKnowledgeIndex.openDb() 外层 catch 捕获非自有库异常后调用 removeDbFiles 摧毁外部 SQLite 库

> 严重级别：P1（数据丢失：指向非自有 SQLite 数据库时原表被直接清空覆写）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S2 回归 6/6 绿 · 相关 knowledge/ingest 7 文件 35/35 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

## 抓法

合同定向探索：用 tsx 临时脚本预建含 `foreign_data` 表的外部 SQLite 库并交给 `CabinetKnowledgeIndex.search`，实跑原表被删除并覆写为 kb_* 表。

## 现象与现场证据
- 读码检查 [index-engine.ts](../../packages/dsh-smart-assistant/src/core/knowledge/index-engine.ts#L362-L477)。
- 实跑 PoC（`P19_foreign_db_wiped`）：预建含 `foreign_data("KEEP_ME")` 表的数据库，用 `CabinetKnowledgeIndex` 打开并执行 `search`，结果 `{ hits: 1, foreignDataStillExists: false, tablesAfter: ["kb_docs", "kb_chunks", ...] }`。

## 根因（读码确认）
- `openDb()` 外层「损坏自愈重建」`catch` 块未区分「数据库损坏」与「非自有数据库拒绝异常」，捕获后直接执行 `removeDbFiles` 删库重建。

## 复现
1. 创建含任意自定义表 `foreign_data` 的 SQLite 数据库。
2. 用 `new CabinetKnowledgeIndex(foreignDbPath)` 执行一次 `search`，检查原表 `foreign_data` 已消失。

## 修复方案（候选，未选定）
- 方案 A：定义专用错误类 `ForeignSqliteDatabaseError`，外层 `catch` 遇该错误直接重抛，绝不调用 `removeDbFiles`（代价：极低）。
- 方案 B：将数据库所有权校验移出重建 `try/catch` 块之外，并在抛错前关闭句柄（代价：同样清晰）。

## 修好定义

1. 预建含 foreign_data 表的外部 SQLite 库，CabinetKnowledgeIndex.search 不删该文件也不改其表；不抛崩（返回 lexical fallback 或等效无破坏结果）。
2. 自有 kb-index 损坏时仍有自愈重建路径。
3. 回归覆盖上述两条。

## 修复落地（2026-12-20）

- 变更：`src/core/knowledge/index-engine.ts` 引入 `ForeignKnowledgeIndexError`；外层 catch 遇此类直接 `sqliteUnavailable = true` 返回（不 `removeDbFiles`/不重建），自有库损坏自愈路径不变。
- 回归：`tests/core/knowledge-round1-s2.spec.ts` BUG-702：预建 foreign_data 表的外部 SQLite 库经 search 后原表与原值仍在，search 退回 lexical 仍有命中。
