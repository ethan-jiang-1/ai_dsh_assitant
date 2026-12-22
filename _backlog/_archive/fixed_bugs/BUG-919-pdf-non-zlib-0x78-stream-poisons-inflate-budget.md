---
status: 已修
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-919：PDF 中单个以 0x78 ("x") 开头的非 zlib 流毒死 InflateBudget，静默丢弃后续全部页面

> 严重级别：P1（文档解析静默截断）｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：已修 ｜ 审查：agent — S4 4-shot 对抗复核抓出 #1–#9（1200/12 年份约束、openDbInner busy_timeout 与数字 errcode、多 md 列表假降级、TABLE_CELL_FILE_RE %20 与散文误报及 H5、memo-gate 前向掩盖与 TODO、注(-1)/注(1)至(2)、dictSlice 1024B、假绿测试加固）已当场修齐 ｜ 去向：none

## 抓法
读码审计 `src/core/verify/document-reader.ts:90-97,461-466` 并实跑 Node 24 合成 PDF 探针。

## 现象与现场证据
- 源码 `document-reader.ts:461-463` 对任何首字节为 `0x78` 的 PDF 流盲目调用 `inflateWithinBudget`（未检查 `/FlateDecode` 或 RFC 1950 校验和 `(b0*256+b1)%31===0`）。
- 源码 `:90-97` 在任意解压失败时（非 `ERR_BUFFER_TOO_LARGE`）也直接将 `budget.remaining = 0`。
- 实跑探针输出：`P_PDF_0X78: {"ok":true,"content":""}`（第 2 页合法 FlateDecode 正文 `"Secret Page 2"` 被彻底丢弃）。

## 根因（读码确认）
- 把“误触发的非 zlib 流解压报错”当作“解压炸弹超预算”，一次性清零整个文档的共享预算。

## 复现
1. 构造含流 1（内容 `"x not actually zlib data"`，无 `/Filter /FlateDecode`）与流 2（合法 FlateDecode `BT (Secret Page 2) Tj ET`）的 PDF。
2. 调用 `extractDocumentText`，返回 `{ ok: true, content: "" }`。

## 修复方案（候选，未选定）
- 方案 A：仅当非 `ERR_BUFFER_TOO_LARGE` 异常时不置 `budget.remaining = 0`，并在盲试 `0x78` 前验证 `/FlateDecode` 字典或 RFC 1950 header checksum（代价：极小，补正负例单测）。
- 方案 B：仅检查 `0x78` + `0x9c`/`0xda`/`0x01` 常见 zlib 头（代价：仍可能在偶然撞字节时毒死预算）。

## 修好定义
- 值域：`tests/core/verify-invariants.spec.ts` — 流 1 使用合法 RFC 1950 头 `0x78 0x9c` + 坏负载确保直达 `inflateWithinBudget` 分支，验证第 2 页 `Secret Page 2` 正常提取。
- 表示：同上 `it()`。
- 时序：不适用 + 理由：纯流解析。
- 相反证据：既有 `document-reader-limits.spec.ts` 解压炸弹预算测试全绿。
