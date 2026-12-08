---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-576：记忆与成果的 tablist 被渲染在它控制的 tabpanel 内部，aria-controls/labelledby 自指

> 严重级别：P1（读屏得到“tabpanel 里套 tablist”的循环结构；每个 tab 的面板语义错误）｜发现：2026-12-09（源码审计 + 实机/DOM 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- memory-hub-panel.tsx:603-623 tablist 属于 pageShell 的 body。
- :1054-1055 把整个 body 包进 role=tabpanel id=dsha-memhub-panel-${tab}。
- primitives.tsx:257-268 tailSlots(body) 在 tabpanel 内。

## 根因（读码确认）

tab 语义加在了整页容器上，而不是每个 tab 的内容区。

## 复现

1. 打开记忆与成果。
2. 读屏/检查 DOM：tablist 是 tabpanel 的后代；aria-controls 指向祖先。

## 修复方案（选定）

tablist 移到 panel 外；每个 tab 内容单独 role=tabpanel；或移除整页 tabpanel 角色。

## 修好定义

- 卡面修复方案落地；键盘/读屏可完成对应路径，或失败动作有可见/可听反馈。
- 现有 `pnpm check` / `pnpm check:ui` 保持全绿，补最小行为/可访问性断言。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
