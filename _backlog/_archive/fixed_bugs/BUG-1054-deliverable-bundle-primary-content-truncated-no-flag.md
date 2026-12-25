---
status: 已修
severity: P2
opened: 2026-12-25
source: audit
classes: [M10, M8]
---

# BUG-1054：`DeliverableBundleView.primaryContent` 静默截断，且投影类型没有 `truncated` 字段

> 严重级别：P2（`truncateText` 返回 `truncated`，但 `readDeliverableBundle` 只取 `.content`；`DeliverableBundleView` 类型没有该字段。>262,144 字符的交付物：reader 的 facts 从截断文本解析，没有任何提示；同一文件的 `readDeliverableFile` 却带 `truncated`）｜发现：2026-12-25（Round-8 对抗审计 · r8-cross-layer-diff）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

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

## 修好定义
- 值域：>262,144 的 bundle `primaryContent` 截断时 `truncated:true`；小 bundle `truncated:false`；类型 `DeliverableBundleView` 有 `truncated?: boolean`。`tests/core/verify-reader-invariants.spec.ts` 的「sets truncated when primaryContent is cut and clears it for a small bundle」覆盖。
- 表示：`readDeliverableBundle` 把 `truncateText(...).truncated` 写回 `truncated` 字段；`DeliverableFileView` 已有同名字段。
- 时序：不适用（同步读取投影）。
- 相反证据：旧 `readDeliverableBundle` 只取 `.content` 丢 truncated；`DeliverableFileView` 已有 truncated；无测试要求 bundle 无该字段。
- 升维：API 投影丢字段只能由 `DeliverableBundleView` 类型 + reader 补齐。
- L1重构：`DeliverableBundleView` 与 `DeliverableFileView` 统一暴露 `truncated`，`readDeliverableBundle` 写回。
