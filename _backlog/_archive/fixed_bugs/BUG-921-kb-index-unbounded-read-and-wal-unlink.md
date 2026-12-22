---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-921：CabinetKnowledgeIndex.syncFiles 与 freshness.ts 无界同步 readFileSync 致 OOM，且 SQLITE_BUSY 时删除活 WAL 库

> 严重级别：P1（OOM DoS / 并发删毁数据库）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：已修 ｜ 审查：agent — S4 4-shot 对抗复核抓出 #1–#9（1200/12 年份约束、openDbInner busy_timeout 与数字 errcode、多 md 列表假降级、TABLE_CELL_FILE_RE %20 与散文误报及 H5、memo-gate 前向掩盖与 TODO、注(-1)/注(1)至(2)、dictSlice 1024B、假绿测试加固）已当场修齐 ｜ 去向：none

## 抓法
读码审计 `packages/dsh-smart-assistant/src/core/knowledge/index-engine.ts:615,773-776` 与 `src/core/verify/freshness.ts:55,85`。

## 现象与现场证据
- 源码 `index-engine.ts:615`：`contentHash = createHash('sha256').update(readFileSync(file.absolutePath)).digest('hex')`（绕过了 `extractDocumentLines` 的 `MAX_FILE_BYTES = 15 MB` 限制）。
- `freshness.ts:55,85` 同理无大小上限调用 `readFileSync`。
- `index-engine.ts:773-776` 未配置 `PRAGMA busy_timeout`，捕获任意瞬时异常（含 `SQLITE_BUSY`）即调用 `this.close(); removeDbFiles(this.dbPath)` 删毁正在使用的 WAL 库。

## 根因（读码确认）
- 哈希计算采用一次性整文件读入内存，且错误恢复未区分“SQLite 文件损坏”与“并发锁忙”。

## 复现
1. 在知识库集合放入 >200 MB 文件触发 `kb_search`；或双进程并发调用 `kb_search` 触发 `SQLITE_BUSY` 观察 `kb-index.db*` 被删除。

## 修复方案（候选，未选定）
- 方案 A：对哈希改用流式/分块读取或校验 `stat.size <= MAX_HASH_BYTES`；对 `index-engine.ts` 设置 `PRAGMA busy_timeout = 5000` 并仅在明确 `SQLITE_CORRUPT`/`SQLITE_NOTADB` 时重建数据库文件（代价：小幅改动，显著提高并发稳定性）。
- 方案 B：仅增加 `stat.size` 检查与 `busy_timeout`（代价：极端情况下仍可能把其他临时 IO 错误误判为损坏）。

## 修好定义
- 值域：`tests/core/verify-invariants.spec.ts` — 持有 `BEGIN EXCLUSIVE` 锁并发开新 reader 验证不删活 `kb.db` 且 `application_id` 完好。
- 表示：覆盖 `SQLITE_BUSY` 并发锁与 >16 MB 有界流式哈希。
- 时序：同上 `it()`。
- 相反证据：既有 `BUG-702`/`BUG-788` 测试全绿。
