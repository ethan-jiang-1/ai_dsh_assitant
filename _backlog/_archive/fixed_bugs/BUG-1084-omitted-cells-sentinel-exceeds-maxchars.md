---
status: 已修
severity: P2
opened: 2026-12-25
source: audit
classes: [M10]
---

# BUG-1084：`omittedCells` 哨兵在 `maxChars` 用满后仍追加——输出超过声明上限

> 严重级别：P2（`document-reader.ts` 模块文档与函数注释承诺「numbered output never exceeds maxChars」；xlsx 单元格预算截断且正文已接近上限时多出约 50 字符）｜发现：2026-12-25（Round-8 对抗审计 · r8-verify-roster）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
直接调导出的 `formatDocumentLineWindow`，给一行长度正好填满 `maxChars` 的文本 + `omittedCells: 3`，量 `content.length`。

## 现象与现场证据
```
len= 545 maxChars=500 clipped= true truncated= true
tail= "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx\n…[+3 cells omitted by the document cell budget]"
```
探针输入：`formatDocumentLineWindow(['x'.repeat(493)], { maxChars: 500, maxLines: 5, omittedCells: 3 })`。

## 根因（读码确认）
`core/verify/document-reader.ts:616-659` 的循环里每行用 `room = maxChars - chars - 1 - prefix.length` 保证 `chars` 不超；但循环结束后 `:653-657` 的 `if (omittedCells > 0) numbered.push('…[+N cells omitted...]')` 没有扣 `chars`/`maxChars`，也没有用 `room` 截断哨兵。`chars` 只在循环里维护。

## 复现
1. 运行上面的 `formatDocumentLineWindow` 调用。
2. 观察 `content.length === 545`、`maxChars === 500`。
3. 真实 xlsx：宽表超 `MAX_XLSX_CELLS_PER_DOCUMENT` 预算且首屏文本接近 24,000 字符时，`extractDocumentText` 也会返回 >24,000 的内容。

## 修复方案（候选，未选定）
- 方案 A（推荐）：把哨兵长度计入预算：在追加前检查 `chars + 1 + sentinel.length <= maxChars`；不够就把哨兵本身截断/换成固定短标记，或先预留哨兵长度。代价：小。
- 方案 B：哨兵作为「伪行」参与同一循环的 `room` 计算；若没有空间，则用 `truncated` 标志代替行内哨兵。代价：小。
- 方案 C：放宽合同，把 `maxChars` 定义为「正文不含省略标记」的上限并在注释/测试里写清。代价：改合同，不推荐。

## 修好定义
- 值域：`formatDocumentLineWindow(['x'.repeat(493)],{maxChars:500,maxLines:5,omittedCells:3})` 输出长度 ≤500；小预算仍报 truncated；无 omittedCells 不变。`tests/core/document-reader-limits.spec.ts` 的「never appends the omitted-cells sentinel past maxChars」「keeps the hard cap for tiny budgets ...」覆盖。
- 表示：哨兵长度计入 `chars` 预算，必要时截断/替换为固定短标记。
- 时序：不适用（同步截断）。
- 相反证据：BUG-656/800 只断言出现哨兵与 truncated，未断言 maxChars；新断言锁上限。
- 升维：`maxChars` 是硬不变量，任何追加都必须过同一预算计算。
- L1重构：`formatDocumentLineWindow` 把哨兵纳入同一 room 计算（伪行）。
