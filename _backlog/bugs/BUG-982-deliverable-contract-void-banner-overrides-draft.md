---
status: 排查中
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-982：`isDeliverableClosedOrVoid` 在代码块或历史说明命中“作废”字样时覆写显式 `状态：草稿`，误标为 `delivered`

> 严重级别：P1（草案事项被提前标为已交卷并抑制全部 `pendingItems[]`，违反 `data-model.md` 交付状态契约）｜发现：2026-12-23（Round-7 对抗审计 · Squad 3 · Roster/Contract）｜状态：排查中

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
