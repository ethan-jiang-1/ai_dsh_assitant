---
status: 已修
severity: P1
opened: 2026-12-19
source: contract
---

# BUG-705：OOXML 解析器遇土耳其字母 İ 索引偏移破坏文本、带前缀 XLSX <x:row> 返回空，且截断后误报 truncated: false

> 严重级别：P1（Office 文档提取静默丢数据、乱码且隐瞒截断）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S4 回归 4+1 绿 · verify/document 相关 5 suite 41/41 + routes 22/22 绿 · typecheck 5/5 ｜ 去向：none（修复与证据住本卡及新回归测试）

## 抓法

合同定向探索：用 tsx 临时脚本构造含 `<w:t>İstanbul</w:t>` 的 `.docx` 与带 `<x:row>` 命名的 `.xlsx` 并调 `extractDocumentText`，实跑文本错位成 `İstanbul<`、XLSX 丢单元格；另传入 `startLine: 2, maxChars: 500` 的长行文本复现 `truncated: false`。

## 现象与现场证据
- 读码检查 [document-reader.ts](../../packages/dsh-smart-assistant/src/core/verify/document-reader.ts)。
- 实跑 PoC（`P14_ooxml`）：含 `<w:t>İstanbul</w:t>` 的 `.docx` 解析为 `L1: İstanbul<`（`İ.toLowerCase()` 膨胀为 2 码元导致下标错位切入标签）；含 `<x:row><x:c t="inlineStr"><x:is><x:t>NS_CELL_42</x:t></x:is></x:c></x:row>` 的 `.xlsx` 解析为 `L1: [Sheet 1]`（单元格全丢）。
- 实跑 PoC（`PoC5`）：`extractDocumentText(longFile, { startLine: 2, maxLines: 10, maxChars: 500 })` 对 2000 字符长行返回 `content.length = 499`（已截断）却报告 `truncated: false`。

## 根因（读码确认）
- 对整串 XML 调用 `.toLowerCase()` 受 Unicode 1->2 长度膨胀影响导致与原串下标偏移；XLSX 标签匹配硬编码无命名空间前缀；`extractDocumentText` 漏算行内 `maxChars` 截断分支。

## 复现
1. 分别构造上述 `.docx`、`.xlsx` 与超长行文本文件并调用 `extractDocumentText`，观察错位 `<`、空表与 `truncated: false`。

## 修复方案（候选，未选定）
- 方案 A：仅对 ASCII `[A-Z]` 做等长小写化，XLSX/DOCX/PPTX 标签匹配允许可选命名空间前缀 `(?:[a-z0-9_-]+:)?`，任何切片触发即置 `truncated = true`（代价：纯核心小改、零依赖）。
- 方案 B：改为按 ASCII 码点比较的流式 XML 标签扫描状态机（代价：需完整覆盖现有 OOXML 单测）。

## 修好定义

1. extractXmlElements 不再 toLowerCase 整串索引，含 İ 的 docx 前缀不造成偏移；xlsx 的 row/c/t/v 也接受命名空间前缀（<x:row>/<x:c>/<x:t>）。
2. extractDocumentText(startLine>1, maxChars 不足) 必须 truncated:true；fit 时 false。
3. 原有 document-reader 测试仍绿。

## 修复落地（2026-12-20）

- 变更：`src/core/verify/document-reader.ts` 重写 `extractXmlElements` 为原串大小写不敏感 regex（不再 lower-case 全串），未带前缀的 local 名接受任意命名空间；`formatDocumentLineWindow` 增 `clipped` 标记，`extractDocumentText` 用 `clipped` 判 trailing truncated（startLine>1 不再掩盖 maxChars 截断）。
- 回归：`tests/core/round1-s4-verify.spec.ts` BUG-705：İ 前缀 docx 的标签偏移、命名空间 `<x:row>` xlsx、startLine>1 的 maxChars 截断；document-reader-limits 等原测试绿。
