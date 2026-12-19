---
status: 排查中
severity: P1
opened: 2026-12-19
source: contract
---

# BUG-702：CabinetKnowledgeIndex.openDb() 外层 catch 捕获非自有库异常后调用 removeDbFiles 摧毁外部 SQLite 库

> 严重级别：P1（数据丢失：指向非自有 SQLite 数据库时原表被直接清空覆写）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：排查中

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
