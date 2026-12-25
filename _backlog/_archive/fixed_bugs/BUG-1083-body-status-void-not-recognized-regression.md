---
status: 已修
severity: P2
opened: 2026-12-25
source: audit
classes: [M8, M6]
---

# BUG-1083：正文 `## 状态` 下的 `状态：已作废` 不再被判关档（BUG-982 收紧的回退）

> 严重级别：P2（BUG-982 把 `isDeliverableClosedOrVoid` 的 `状态:` 检查也限制在 header 后，正文状态小节里的 `状态：已作废` 既不被判 closed，`classifyDeliverableText` 也返回 `undefined`；方向保守但会造成「等拍板/办理中」残留）｜发现：2026-12-25（Round-8 对抗审计 · r8-verify-roster）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
把同一句 `状态：已作废` 分别放在文件头（第一标题前）与正文 `## 状态` 小节，对拍 `isDeliverableClosedOrVoid` / `classifyDeliverableText`。

## 现象与现场证据
```
isClosed= false classify= undefined
header: isClosed= true classify= confirmed
confirmedBody classify= confirmed
```
输入分别是：`'# 报告\n\n## 状态\n状态：已作废\n\n## 内容\n正文\n'`（isClosed=false, classify=undefined）、`'状态：已作废\n# 报告\n\n## 内容\n正文\n'`（true/confirmed）、`'# 报告\n\n## 状态\n状态：已定稿\n'`（confirmed）。

## 根因（读码确认）
`core/roster/deliverable-contract.ts:100-110` 的 `isDeliverableClosedOrVoid` 只用 `extractUnfencedText(text).header` 找 `STATE_LINE_RE`；`:112-132` 的 `classifySnippet` 不认识 `CLOSED_STATE_RE`；`:134-146` 的 `classifyDeliverableText` 的 full 显式 `状态:` 分支于是也走空。BUG-982 之前在全文中找 `STATE_LINE_RE` 原本能识别。

## 复现
1. 写 `# 报告\n\n## 状态\n状态：已作废\n`。
2. `isDeliverableClosedOrVoid(text)` → false；`classifyDeliverableText(text)` → undefined。
3. 改成 header 写法 `状态：已作废\n# 报告\n` → true / confirmed。

## 修复方案（候选，未选定）
- 方案 A（推荐）：把 `CLOSED_STATE_RE` 纳入 `classifySnippet` 的终态判定（显式 `状态:` 行无论在哪一节，只要不是被否定词修饰，就返回 confirmed/closed）；`CLOSED_BANNER_RE` 仍只查 header，保持 BUG-982 对正文历史横幅的防误判。代价：小。
- 方案 B：`isDeliverableClosedOrVoid` 对「显式 `状态:` 行」扫描全文（用 `STATE_LINE_RE`），对「横幅」仍只扫 header；`classifyDeliverableText` 复用同一结果。代价：小，但正文多个状态行时需定义 first-wins。
- 方案 C：保留现状，在合同里明确「只有 header 的 `状态:` 才算关档」并加测试。代价：需改 `data-model.md` 契约。

## 修好定义
- 值域：正文 `## 状态\n状态：已作废` → `isDeliverableClosedOrVoid` true / `classifyDeliverableText` confirmed；正文草稿/否定状态/历史横幅不误判；header 写法仍识别。`tests/core/deliverable-contract-invariants.spec.ts` 的两条用例覆盖。
- 表示：`classifySnippet` 识别 `CLOSED_STATE_RE` 终态；`CLOSED_BANNER_RE` 仍只查 header，保持 BUG-982 防误判。
- 时序：不适用（静态文本分类）。
- 相反证据：BUG-982 收紧后正文显式 `状态:` 也失效；既有测试只测 header 状态，无测试要求正文已作废应被忽略。
- 升维：状态语义（显式状态行 vs 历史横幅）需要分别处理，不能一刀切只扫 header。
- L1重构：`deliverable-contract` 统一 `classifySnippet` 终态判定，正文状态行与 header 横幅分离。
