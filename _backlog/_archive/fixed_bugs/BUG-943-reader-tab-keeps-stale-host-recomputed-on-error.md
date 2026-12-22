---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-943：reader-tab.tsx 重载/切文件失败时仍保留旧 host-recomputed 绿标、算术表与旧正文

> 严重级别：P1（双投影分歧 / 陈旧假绿）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：已修 ｜ 审查：agent — S7 4-shot 独立对抗复核抓出 P1-1..P1-3 与 P2-1..P2-7（双风险弹窗合并揭示外源+涉密风险、MemoryHub 原始文件保存后等待重载再刷新 draftText/draftShas、memoryDrafts 持久化 rawKey 与 draftShas、inlineDirty 守卫、discardInlineEdit 同步 SHA、cabinet-panel diskShaRef 与冲突文案/清除修复、AmbientDock review 聚焦 remembered、dream-tab untrustedArm finally 复位与 batchCanRevert、ERROR_CODE_LABELS 补齐与 toggleReaderGolden 统一 toast）均已当场修齐 ｜ 去向：none

## 抓法
读码审计 `packages/dsh-smart-assistant/src/client/reader/reader-tab.tsx:114-120`。

## 现象与现场证据
- 源码 `reader-tab.tsx:114-120`：当 `prev.target.dir === tgt.dir` 时，错误分支使用 `{ ...prev, target: tgt, error: fmtErr(err, lang) }`。
- 当交付物被删除（404）、逃逸（403）或损坏（500）时，旧的 `bundle`、`verificationTrust: 'host-recomputed'`、`verificationHeader`、`verificationRows`、`scriptLines` 与 `sourceLines` 仍留在页面上。

## 根因（读码确认）
- 错误态分支为了保持同目录切换连续性而展开了 `...prev`，错误地保留了已失效的核验凭证与正文。

## 复现
1. 打开一份 `host-recomputed` 交付物；删除或破坏该文件后触发刷新或切至同包其他报错文件。
2. 确认错误横幅下方仍显示旧的 `host-recomputed` 绿标与算术表。

## 修复方案（候选，未选定）
- 方案 A：请求失败时清空 `bundle`、`verificationTrust`、`verificationRows`、`scriptLines`、`sourceLines`（仅保留 `target` 与 `error`）（代价：极小，补单测）。
- 方案 B：失败时若属于 404/403 彻底清空，5xx 网络抖动置灰并加「数据可能过期」横幅（代价：需区分状态码并确保撤下绿标）。

## 修好定义
- 值域：`tests/client/ui-risk-and-concurrency-invariants.spec.ts` `BUG-943/944/945` — 同目标从 host-recomputed 重载失败 500 后断言 `dsha-reader-error` 存在且 `dsha-reader-verification-head` 被清空。
- 表示：同上 `it()`。
- 时序：递增 `sourceReqRef` 使在途旧源码读取失效。
- 相反证据：正常加载与 J9 字节相同刷新仍保留高亮源码。
