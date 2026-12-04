---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-344：`checkRelativeLinks` 把带 `:L<n>` 行号的链接误报为缺失，且跳过带标题属性链接并被 4 反引号代码块提前闭合

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. `verify/links.ts` 的 `checkRelativeLinks` 仅以 `#` / `?` 切分链接后缀，遇到本仓规范的 `[数据](01-data.csv:L2)` 行号引用时不会剥离 `:L2`，直接当成路径存在性检查，导致真实文件被误判为 `reason: 'missing'`。
2. 正则 `INLINE_LINK_RE = /\[([^\]]*)\]\(([^)\s]+)\)/gu` 不匹配带 CommonMark 标题属性的 `[说明](02-missing.md "title")`，即使目标文件已丢失也静默跳过不报错。
3. 围栏代码块判断只按前 3 个反引号无条件翻转 `fence`，若 4 反引号文档块（```` ````markdown ````）内部示例包含 3 反引号代码块，内层 ` ``` ` 会提前闭合围栏，导致示例代码里的假链接触发失败。

## 复现线索

1. 源码位置：[links.ts](../../../packages/cabinet-core/src/verify/links.ts#L25-L79)。
2. `tsx` 直接实测 `checkRelativeLinks`（目录内存在 `01-data.csv`）：
   - `[CORE4] checkRelativeLinks: {"problems":[{"line":1,"label":"数据","target":"01-data.csv:L2","reason":"missing"},{"line":5,"label":"示例假链接","target":"not-real-example.md","reason":"missing"}]}`（其中 `02-missing.md "title"` 被跳过，`01-data.csv:L2` 被误报缺失）。

## 修复方案（候选，未选定）

- 在校验相对文件前剥离 `:L\d+(?:-L?\d+)?` 行号尾缀与可选 `"title"`/`'title'` 链接标题属性。
- 记录围栏字符与长度（至少匹配同字符且长度不少于开围栏的闭合行才退出围栏）。

## 修好定义

- 按 Slice 2 根因修复核验、引用定位、算术复算、文档提取或交付合同边界，补齐回归测试与正反对比用例并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 2）
- 关联验证套件：[verify-gates.spec.ts](../../../tests/core/verify-gates.spec.ts) · [document-reader-limits.spec.ts](../../../tests/core/document-reader-limits.spec.ts) · [verify-reader.spec.ts](../../../tests/core/verify-reader.spec.ts) · [bug-166-citations-evidence.spec.ts](../../../tests/core/bug-166-citations-evidence.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (81/81 across 9 Slice 2 suites)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
