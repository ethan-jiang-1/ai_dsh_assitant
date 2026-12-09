---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-579：左栏搜索按钮没有 aria-expanded/aria-controls，且输入后再次点击变成静默 no-op

> 严重级别：P1（disclosure 状态对读屏不可见；用户无法用同一按钮关闭搜索）｜发现：2026-12-09（源码审计 + 实机/DOM 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- action-board.tsx:326-335 按钮只有 title；点击逻辑在 q!=='' 时走 openSearch()，状态不变。
- :338 行 visibility 由 searchOpen || q!=='' 决定，输入后无法靠该按钮收起。

## 根因（读码确认）

搜索 disclosure 没有把 expanded 状态与查询状态统一。

## 复现

1. 打开搜索，输入一个字。
2. 再点搜索按钮；无任何变化，搜索行仍在。
3. 读屏不知道 expanded。

## 修复方案（选定）

加 aria-expanded/aria-controls；输入后要么 disabled+说明，要么点击清空并收起（与归档切换一致）。

## 修好定义

- 卡面修复方案落地；键盘/读屏可完成对应路径，或失败动作有可见/可听反馈。
- 现有 `pnpm check` / `pnpm check:ui` 保持全绿，补最小行为/可访问性断言。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
