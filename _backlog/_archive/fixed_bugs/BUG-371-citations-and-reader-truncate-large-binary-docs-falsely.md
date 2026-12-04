---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-371：`checkCitations` 与 `readCitedSource` 静默截断超限二进制文档，导致合法引用误报失败且返回 `truncated: false`

> 严重级别：P1（大表/多页 PDF/XLSX/DOCX 引用校验误杀及溯源阅读器漏显定位并谎报未截断）｜发现：2026-12-05（Charter 3 源码审计 + `tsx` 复现探针）｜状态：已修（归档）｜审查：agent — `pnpm check`（381/381 测试 + 17 门禁，Gate 7b 客户端 2996/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm pack-parity`（43 文件） + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据
- 读过：
  - [`packages/cabinet-core/src/verify/citations.ts`](../../../packages/cabinet-core/src/verify/citations.ts#L189-L225)
  - [`packages/cabinet-core/src/verify/reader.ts`](../../../packages/cabinet-core/src/verify/reader.ts#L262-L287)
- 跑过：`pnpm exec tsx runtime/tmp/scratch/charter-3/repro-extra.ts`
- 看到输出：
  - 对含 >1000 行的合法多工作表 `.xlsx` 引用 `sources/multi-large.xlsx#p2`：
    `checkCitations(#p2)` 返回 `{"kind":"ok","value":{"checked":1,"problems":[{"citation":{"target":"sources/multi-large.xlsx#p2","claim":"Sheet 2 exists"},"reason":"page-out-of-range"}]}}`；
  - `readCitedSource('sources/multi-large.xlsx#p2')` 返回 `{"ok":true,"truncated":false}`（第 2 个工作表 `[Sheet 2]` 未被读入且丢失高亮，却谎报 `truncated: false`）。

## 根因（读码确认）
1. `citations.ts:190` 调用 `extractDocumentText(fileRes.value, { maxLines: 1000, maxChars: 64_000 })` 提取二进制文档，`lines` 在第 1000 行（或 64KB）被硬截断；第 217 行与第 223 行仅在被截断的 `lines` 内检索 `[Sheet N]` / `[Page N]` 与 `#section=...`，导致超出行/字符上限后的合法页码与章节一律误报 `page-out-of-range` / `section-not-found`。
2. `reader.ts:263` 调用 `extractDocumentText(resolved.value, { maxLines: 500, maxChars: 64_000 })` 时直接丢弃了 `extracted.truncated`，随后第 279 行仅以 `truncateText(rawText)`（262,144 chars 上限）的 `bounded.truncated` 构造返回值，导致 500 行之后的真实内容与 `#pN`/`#section` 高亮全部丢失却对外返回 `truncated: false`。

## 复现
1. 构造 Sheet 1 超过 1000 行、带有 `[Sheet 2]` 的合法 `.xlsx`（或多页 PDF/DOCX）。
2. 在交付物中引用 `sources/multi-large.xlsx#p2`，运行 `checkCitations` 与 `readCitedSource`。
3. 观察 `checkCitations` 报错 `page-out-of-range`，而 `readCitedSource` 缺失高亮且返回 `truncated: false`。

## 修复方案（候选，未选定）
- 方案 A：在 `checkCitations` 中以安全上限分窗扫描或提高 `extractDocumentText` 校验读取额度（受既有 20MB `InflateBudget` 保护），并在 `readCitedSource` 中按 `extracted.truncated || bounded.truncated` 如实透传 `truncated`，同时当 `parsed.page`/`parsed.highlightLines` 超出首窗时以引用目标为中心拉取窗口。（代价：彻底修复大文档引用假阴性与阅读器定位丢失，需为大文档扫描设置明确页/行保护上限。）
- 方案 B：为 `extractDocumentText` 增加受字节预算保护的全量定位扫描分支供 `checkCitations` 使用，并在 `readCitedSource` 中合并透传 `extracted.truncated`。（代价：实现更轻量，但超 500 行的二进制预览若不居中滑窗仍无法展示后页内容。）

## 修好定义

- checkCitations 与 readCitedSource 共用完整 extractDocumentLines 行视图并支持按目标行居中滑窗与如实透传 truncated。

## 验收证据

- 收口归档卡片：[261205-bugs-367-394-systemic-remediation.md](../settled_issues/261205-bugs-367-394-systemic-remediation.md)（Slice 1）
- 关联验证套件：[verify-gates.spec.ts](../../../tests/core/verify-gates.spec.ts) · [verify-reader.spec.ts](../../../tests/core/verify-reader.spec.ts)
- 验证结果：全仓 `pnpm check`（381/381 测试 + 17/17 门禁，Gate 7b 客户端 2996/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm pack-parity`（43 文件）、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`）、`pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty` 全绿。
