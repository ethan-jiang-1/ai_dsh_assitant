---
status: 已修
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-982：`isDeliverableClosedOrVoid` 在代码块或历史说明命中“作废”字样时覆写显式 `状态：草稿`，误标为 `delivered`

> 严重级别：P1（草案事项被提前标为已交卷并抑制全部 `pendingItems[]`，违反 `data-model.md` 交付状态契约）｜发现：2026-12-23（Round-7 对抗审计 · Squad 3 · Roster/Contract）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（bcc67cdc）检出 7 项问题并已全部原地修绿（135/135 + tsc）｜去向：none

## 抓法
`pnpm exec tsx -e` 实跑 `classifyDeliverableText` 边界探针 `PROBE 4`。

## 现象与现场证据
- `classifyDeliverableText("状态：草稿\n\n```\n本方案已作废\n```\n")` → `'confirmed'`。
- `classifyDeliverableText("状态：草稿\n\n## 历史说明\n本方案已作废（旧版），当前为新草案待主人拍板。\n")` → `'confirmed'`。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/core/roster/deliverable-contract.ts:78-83,107-115` 在未剥离代码围栏的全文上直接执行 `CLOSED_BANNER_RE`，且允许其覆盖显式 `STATE_LINE_RE` 声明的 `草稿` / `draft`。

## 复现
1. 创建开头写 `状态：草稿`、正文代码块或历史小节包含 `本方案已作废` 的交付物。
2. 调用 `classifyDeliverableText(text)`。
3. 观察返回 `'confirmed'`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：先用 `scanMarkdownLines` 剥离代码围栏，且不允许 `CLOSED_BANNER_RE` 覆盖显式 `draft`/`review` 头部声明。（代价：保留真正顶部作废横幅语义。）
- 方案 B：将 `CLOSED_BANNER_RE` 限定在首个 `##` 标题之前的文档头部区域。（代价：实现最简洁且确定性强。）
## 修好定义
- 值域：代码块与正文历史小节中的 `作废` 不覆写头部 `状态：草稿`；顶部 `⛔ 本方案已作废` 横幅不被正文 `## 历史记录` 里的 `状态：草稿` 覆写；frontmatter `状态：草稿` 仍优先（`tests/core/roster-and-rotation.spec.ts` BUG-982）。
- 表示：复用 `scanMarkdownLines` 剥离围栏并在首节标题处切分 `header`。
- 时序：不适用（纯分类函数）。
- 相反证据：对齐 `data-model.md` §1 `matters.json` 交付态契约。
