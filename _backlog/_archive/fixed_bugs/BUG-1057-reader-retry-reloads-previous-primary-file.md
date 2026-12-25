---
status: 已修
severity: P2
opened: 2026-12-25
source: audit
classes: [M9, M11]
---

# BUG-1057：Reader 子文件 404 后「重试」重载上一份 primaryFile，不是失败的子文件

> 严重级别：P2（重试按钮语义错误：用户点重试后看到原文件被重新加载、错误横幅消失，误以为修好；仍可再点失败 tab 手动重试）｜发现：2026-12-25（Round-8 对抗审计 · r8-client-projection）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
组件探针（复刻 BUG-1002 场景）：多文件 bundle `['memo.md','broken.md']`，`broken.md` 返回 404 → 点错误横幅「重试」→ 记录后续 `api/cabinet.deliverable?file=`。

## 现象与现场证据
```
PROBE-G requested files: ["broken.md","memo.md"]
 ✓ ... PROBE-G: after a sub-file 404, the error banner Retry reloads the old primary file, not the failed file
```

## 根因（读码确认）
`client/reader/reader-tab.tsx:210` 的 `onRetry: () => { loadDeliverable(target.dir, target, live.bundle?.primaryFile) }`；`:120-125` 的子文件错误分支按 BUG-1002 的要求保留旧 `bundle`（为了不销毁 tab 栏），因此 `live.bundle.primaryFile` 是旧文件而非失败的 `file`。`loadDeliverable` 没有记录最近一次请求的 file。

## 复现
1. 打开多文件交付 → 点一个 404/500 子文件 tab → 错误横幅「重试」。
2. 观察到请求的是原 primary 文件而不是失败文件。

## 修复方案（候选，未选定）
- 方案 A：`loadDeliverable` 失败时把 `file` 记进 `live.errorFile`（或 state），`onRetry` 优先用它。代价：小。
- 方案 B：子文件错误时把 `bundle` 更新为同一 bundle 但 `primaryFile=file` 的失败态（保留 files 列表），retry 用当前选中 file。代价：小-中。
- 方案 C：错误横幅只在整包失败显示，子文件错误改由 tab 重试。代价：小。

## 修好定义
- 值域：子文件 404 后错误横幅「重试」请求失败的那个 file，不再重载旧 `bundle.primaryFile`；后续请求序列为 `["broken.md","broken.md"]`。`tests/client/ui-risk-and-concurrency-invariants.spec.ts` 的「reader error banner Retry reloads the failed sub-file instead of the previous primary」覆盖。
- 表示：`LiveReaderSession.retryFile` 记录失败子文件，`onRetry` 优先用它；整包失败回退 primary。
- 时序：失败→重试重放同一失败文件，而不是旧文件。
- 相反证据：BUG-1002 保留旧 bundle 是防 tab 栏销毁；未覆盖 retry 目标。
- 升维：失败态必须保留失败对象，retry 不能拿旧 state 猜测。
- L1重构：`reader-tab` 的 retry 目标由 `retryFile` 单一记录，`loadDeliverable` 失败时写入。
