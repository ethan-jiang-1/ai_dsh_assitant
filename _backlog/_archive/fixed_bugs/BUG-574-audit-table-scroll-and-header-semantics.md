---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-574：审计表横向滚动容器不可键盘访问，表头无 scope/caption/可访问名称

> 严重级别：P1（窄屏/200% 下键盘用户永远看不到右侧列；读屏不知道列含义）｜发现：2026-12-09（源码审计 + 实机/DOM 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- cabinet-panel.tsx:963-992：wrapper 无 tabindex/role/aria-label；table min-width:920px。
- th 无 scope，table 无 caption/aria-label。
- BUG-565 修了视觉溢出，但把溢出变成了不可达。

## 根因（读码确认）

滚动容器只支持鼠标/触控；表头关联未写。

## 复现

1. 1280 或 200% zoom 打开审计。
2. 只用键盘尝试横向滚动；不可达。
3. 读屏表格模式列名缺失。

## 修复方案（选定）

wrapper tabIndex=0 + role=region + aria-label；th scope=col；table 加 caption/aria-labelledby。

## 修好定义

- 卡面修复方案落地；键盘/读屏可完成对应路径，或失败动作有可见/可听反馈。
- 现有 `pnpm check` / `pnpm check:ui` 保持全绿，补最小行为/可访问性断言。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
