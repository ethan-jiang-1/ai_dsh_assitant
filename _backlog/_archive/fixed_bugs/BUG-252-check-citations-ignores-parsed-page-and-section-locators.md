---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-252：`checkCitations` 解析了 `#p<N>` 页码与 `#section=<name>` 锚点却从未校验其是否存在

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. `parseCitationLocator` 已从本地引用链接中解析出 `page`（如 `report.pdf#p999`）与 `section`（如 `doc.md#section=DoesNotExist`），但 `checkCitations` 在读通目标文件后只检查了 `locator.startLine`（`:L<n>`），对 `locator.page` 和 `locator.section` **完全未做存在性或越界校验**。
2. 只要目标文件存在于工作区内，交付报告即便引用根本不存在的 PDF 页码（`#p999`）或伪造的小节标题（`#section=DoesNotExist`），`verify_deliverable` 仍以零错误放行；此外 `checkCitations` 使用 `SafeBoundaryFs.readText` 读取 `.xlsx` 等二进制引用文件，未按文档类型检验结构定位。

## 复现线索

1. 源码位置：[citations.ts](../../../packages/cabinet-core/src/verify/citations.ts#L100-L160) — 第 100–106 行返回 `page` 与 `section`，第 154–160 行仅检查 `if (locator.startLine !== undefined)`。
2. 使用 `tsx` 直接实测 `checkCitations`：
   - `[CORE] citations: {"kind":"ok","value":{"checked":3,"problems":[{"citation":{"claim":"win path","target":"C:\\secret.csv"},"reason":"unsupported-scheme"}]}}`（`rep.pdf#p999` 与 `doc.md#section=DoesNotExist` 均未产生任何 problem）。
   - `[CORE] citeRealBinaryXlsx: {"kind":"ok","value":{"checked":1,"problems":[]}}`

## 修复方案（候选，未选定）

- 在 `checkCitations` 中，对含 `locator.section` 的文本/Markdown 引用核对标题文本是否存在；对含 `locator.page` 的 PDF/PPTX 引用通过文档提取层确认目标页码未越界。
- 对二进制格式（`.xlsx`/`.docx`/`.pptx`/`.pdf`）避免直接以文本行规则静默通过或依赖 UTF-8 误判。

## 修好定义

- 按 Slice 2 根因修复核验、引用定位、算术复算、文档提取或交付合同边界，补齐回归测试与正反对比用例并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 2）
- 关联验证套件：[verify-gates.spec.ts](../../../tests/core/verify-gates.spec.ts) · [document-reader-limits.spec.ts](../../../tests/core/document-reader-limits.spec.ts) · [verify-reader.spec.ts](../../../tests/core/verify-reader.spec.ts) · [bug-166-citations-evidence.spec.ts](../../../tests/core/bug-166-citations-evidence.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (81/81 across 9 Slice 2 suites)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
