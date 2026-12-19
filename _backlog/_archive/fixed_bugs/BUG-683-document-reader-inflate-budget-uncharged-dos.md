---
status: 已修
severity: P0
opened: 2026-12-19
source: contract
---

# BUG-683：document-reader.ts inflateWithinBudget 在异常路径未扣减预算，28 KB 恶意 DOCX/PDF 可同步锁死主线程

> 严重级别：P0（同步解压炸弹 DoS 可冻结整个 DSH 宿主进程）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S4 回归 4+1 绿 · verify/document 相关 5 suite 41/41 + routes 22/22 绿 · typecheck 5/5 ｜ 去向：none（修复与证据住本卡及新回归测试）

## 抓法

合同定向探索：用 tsx 临时脚本构造 100 个 CD 条目指向同一 21 MB deflate 块的 27 KB 恶意 `.docx`，调 `extractDocumentText` 实跑 2,000 MB 同步解压（183 ms），确认 `inflateWithinBudget` 异常路径不扣预算。

## 现象与现场证据
- 读码检查 [document-reader.ts](../../packages/dsh-smart-assistant/src/core/verify/document-reader.ts#L78-L95) 与 [document-reader.ts](../../packages/dsh-smart-assistant/src/core/verify/document-reader.ts#L121-L165)：`budget.remaining -= data.length` 仅位于 `inflateRawSync` 正常返回后，`catch` 分支对 `ERR_BUFFER_TOO_LARGE` 与其他异常一分未扣。
- 实跑 PoC（`P24b_zip_bomb_lied_size`）：一个仅 `27,786` 字节的 `.docx`（100 个 ZIP Central Directory 条目，伪造 `declaredSize = 100`，均指向同一解压超 20 MB 的 deflate 块）在同步主线程强制解压尝试 `2,000 MB`，耗时 `183 ms`（返回 `{ ok: true, truncated: true }`）。按 16-bit ZIP 上限 65,535 条目外推，可导致 ~1.3 TB 同步解压并锁死主线程。

## 根因（读码确认）
- `inflateWithinBudget` 在抛出 `ERR_BUFFER_TOO_LARGE`（此时已消耗 `limit` 字节解压工作量）或 `Z_DATA_ERROR` 时未扣减 `budget.remaining`，循环对后续重复条目继续满额解压。

## 复现
1. 构造 100 个 `word/document.xml` CD 条目指向同一个 21 MB 全零 deflate 流并伪造 `declaredSize = 100`。
2. 调用 `extractDocumentText(bombPath)`，观察同步耗时随条目数线性增长。

## 修复方案（候选，未选定）
- 方案 A：在 `inflateWithinBudget` 的 `catch` 分支遇 `ERR_BUFFER_TOO_LARGE` 立即将 `budget.remaining = 0`（或至少扣除 `limit`），并在 `readZipEntries`/PDF stream 循环限制单文档解压次数与去重 `localHeaderOffset`（代价：遇超限或损坏条目会提前截断并标记 `truncated: true`）。
- 方案 B：将超阈值 Office/PDF 解析迁入带内存与超时限制的 Worker 线程（代价：需将同步 `extractDocumentText` 调用链改为异步）。

## 修好定义

1. inflateWithinBudget catch 任何一种失败都 budget.remaining=0（ERR_BUFFER_TOO_LARGE 仍 exceeded=true），后续 zip 成员不再重试 inflate。
2. 回归单元测试 + 原有 bomb 限流测试仍绿。

## 修复落地（2026-12-20）

- 变更：`src/core/verify/document-reader.ts` `inflateWithinBudget` catch 中 `budget.remaining = 0`（`ERR_BUFFER_TOO_LARGE` 仍设 `exceeded`）；导出 `InflateBudget` / `inflateWithinBudget` 供直接回归。
- 回归：`tests/core/round1-s4-verify.spec.ts` BUG-683：10 字节预算 inflate 1 MB 失败后 remaining=0、exceeded=true；原有 document-reader-limits bomb 测试绿。
