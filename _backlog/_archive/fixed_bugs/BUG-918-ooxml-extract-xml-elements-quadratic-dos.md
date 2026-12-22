---
status: 已修
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-918：extractXmlElements 面对未闭合 OOXML 标签存在 O(N²) 同步正则 DoS

> 严重级别：P1（DoS / 事件循环冻结）｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：已修 ｜ 审查：agent — S4 4-shot 对抗复核抓出 #1–#9（1200/12 年份约束、openDbInner busy_timeout 与数字 errcode、多 md 列表假降级、TABLE_CELL_FILE_RE %20 与散文误报及 H5、memo-gate 前向掩盖与 TODO、注(-1)/注(1)至(2)、dictSlice 1024B、假绿测试加固）已当场修齐 ｜ 去向：none

## 抓法
读码审计 `src/core/verify/document-reader.ts:255-262` 并由 Squad B 在 Node 24 基准实测。

## 现象与现场证据
- 源码 `packages/dsh-smart-assistant/src/core/verify/document-reader.ts:255-262`：未找到闭合标签 `close === null` 时仅将 `cursor` 推进到 `openEnd + 1`，下一次匹配再次向 EOF 全文扫描。
- 90 KB（`'<c>'.repeat(30_000)`）实测同步阻塞事件循环 **566.6 ms**；按 `MAX_INFLATED_ENTRY_BYTES = 20 MB` 线性外推可冻结数分钟。
- 经 `read_document`、`kb_search`、`checkCitations` 与 `readCitedSource` 均可触发，且主线程同步扫描不可被超时中断。

## 根因（读码确认）
- 朴素重复正则扫描未记录“已确认无闭合标签”或未改用单遍栈式扫描。

## 复现
1. 构造含 `'<c>'.repeat(30_000)` 的 `.xlsx` / `.docx` / `.pptx` 并调用 `extractDocumentText`。
2. 观察 Node 事件循环阻塞超过 500 ms。

## 修复方案（候选，未选定）
- 方案 A：对每个 tag 改用单遍 O(N) 扫描（若某 `tag` 从当前位置往后未见任何 `</tag>`，直接提前结束循环）（代价：极小且彻底根治）。
- 方案 B：叠加最大标签数预算上限（代价：仍对恶意中等文件浪费 CPU）。

## 修好定义
- 值域：`tests/core/verify-invariants.spec.ts` — 合成真实 stored `.xlsx` 含 30,000 个未闭合 `<c>` 标签，实测耗时远低于 250 ms。
- 表示：同上 `it()`。
- 时序：不适用 + 理由：单遍 O(N) 扫描。
- 相反证据：既有 `round4-r4-verify-reader.spec.ts` 与 `document-reader-limits.spec.ts` 全绿。
