---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-299：`extractXlsxLines` 截断多 run 富文本 `inlineStr` 且漏解公式串 `<v>` XML 实体；损坏 ZIP Office 文件静默返 `ok: true`

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P2（区别于 `BUG-253`：富文本内联单元格只取首个 `<t>` 丢后半截，`t="str"` 公式串透出 `&amp;`，空或损坏 `.docx/.xlsx` 返回无报错空文本）｜发现：2026-12-04（源码深度审计（`packages/cabinet-core/src/verify/document-reader.ts`））｜状态：排查中

## 现象与现场证据

1. [document-reader.ts](../../../packages/cabinet-core/src/verify/document-reader.ts#L304-L311) 第 305 行只读 `extractXmlElements(body, 't')[0]` 丢弃后续 `<r><t>`；第 308 行对非 sharedString `<v>` 未调 `decodeXmlEntities`。
2. 损坏或 0 字节 `.docx`/`.xlsx`/`.pptx` 经 `readZipEntries` 返回 `[]`，第 376–385 行无提示返回 `{ ok: true, totalLines: 0, content: '' }`。

## 根因（读码确认）

- 单元格读取假设单 `<t>` 且忽略 `t="str"` 公式串解码；ZIP 解码缺少结构合法性失败分支。

## 复现

1. 解析含 `<c t="str"><v>A &amp; B</v></c>` 与 `<c t="inlineStr"><is><r><t>Q3 </t></r><r><t>Total</t></r></is></c>` 的 `.xlsx`：分别吐出 `A &amp; B` 与 `Q3 `。
2. 对 0 字节 `broken.docx` 调 `extractDocumentText`：返回 `{ ok: true, totalLines: 0, content: '' }`。

## 修复方案（候选，未选定）

- **方案 A**：合并全部非 `<rPh>` `<t>` 元素文本、对 `t="str"` `<v>` 调 `decodeXmlEntities`，并在 ZIP 中央目录缺失/无效时显式返回 `{ ok: false, error: ... }`。
- **方案 B**：对空有效正文且 ZIP 解析为空也补充提示信息区分真空白与坏文件（代价：需微调 `document-reader-limits.spec.ts` 中允许的空文档用例）。

## 修好定义

- 按 Slice 2 根因修复核验、引用定位、算术复算、文档提取或交付合同边界，补齐回归测试与正反对比用例并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 2）
- 关联验证套件：[verify-gates.spec.ts](../../../tests/core/verify-gates.spec.ts) · [document-reader-limits.spec.ts](../../../tests/core/document-reader-limits.spec.ts) · [verify-reader.spec.ts](../../../tests/core/verify-reader.spec.ts) · [bug-166-citations-evidence.spec.ts](../../../tests/core/bug-166-citations-evidence.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (81/81 across 9 Slice 2 suites)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
