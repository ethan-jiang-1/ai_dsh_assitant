---
status: 排查中
severity: P2
opened: 2026-12-25
source: audit
classes: [M10, M8]
---

# BUG-1054：`DeliverableBundleView.primaryContent` 静默截断，且投影类型没有 `truncated` 字段

> 严重级别：P2（`truncateText` 返回 `truncated`，但 `readDeliverableBundle` 只取 `.content`；`DeliverableBundleView` 类型没有该字段。>262,144 字符的交付物：reader 的 facts 从截断文本解析，没有任何提示；同一文件的 `readDeliverableFile` 却带 `truncated`）｜发现：2026-12-25（Round-8 对抗审计 · r8-cross-layer-diff）｜状态：排查中

## 抓法
在临时 workspace 的 `deliverables/2026-01-01-big/report.md` 写 `# Big\n\n## 事实\n- fact\n\n` + 300,000 个 `x`，调 `readDeliverableBundle`，看 key 集合。

## 现象与现场证据
```
bundle keys: citations,dir,files,ok,primaryContent,primaryFile
has truncated flag: false
primaryContent len: 262173
endsWith marker: true
```

## 根因（读码确认）
`core/verify/reader.ts:131-157` 的 `readDeliverableBundle` 只把 `truncateText(r.value).content` 写回 `primaryContent`（`:146`），丢 `truncated`；`core/types.ts:443-451` 的 `DeliverableBundleView` 类型无处可放。`DeliverableFileView`（`core/types.ts:453-461`）有 `truncated`，bundle 投影没有。

## 复现
`pnpm exec tsx runtime/tmp/scratch/round8/r8-cross-layer-diff/probe-projection-more.ts`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`DeliverableBundleView` 增 `truncated?: boolean`，`readDeliverableBundle` 写入；reader 在 `primaryContent` 截断时显示「内容已截断」提示。代价：小（类型 + reader 提示）。
- 方案 B：reader 改走 `readDeliverableFile` 的完整路径（已有 `truncated`）。代价：中，接口变化。
