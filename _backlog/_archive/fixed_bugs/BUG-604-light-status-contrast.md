---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-604：浅色主题下成功/等待/错误状态文字对比度不足（低至 2.09:1），徽章/横幅/阅读器状态不可读

> 严重级别：P1（a11y：默认浅色下“已机械复核/等你拍板/失败”等 10.5-12.5px 文字低于 WCAG AA）｜发现：2026-12-09（源码/计算证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- theme-surface.css:4/11/12 用 state-success-primary/warn-label 原色，tint 为浅底。
- shared.module.css:407-450 .cabTag.ok/warn/err、.cabNotice；reader.module.css:115-126/196-202；conversation.module.css:243-247/284-296；board.module.css:299-317/391-393。
- 计算：success #22c55e on #e9f9ee=2.09:1；warn #dd8629 on #fef5e7=2.58:1；error #ec1313 on #fdeaea=3.88:1。

## 根因（读码确认）

状态色直接当文字色，没有为浅底准备更深的 text token；深色主题正常。

## 复现

1. 切浅色主题。
2. 打开记忆与成果/事项卡/阅读器，查看 Verified/待拍板/错误横幅。
3. 文字明显发灰/发亮，计算对比度 <4.5:1。

## 修复方案（选定）

增加 --dsha-success-text/--dsha-warn-text/--dsha-neg-text（浅色深、深色亮），只用于文字；点/环仍用亮色；补 11-12.5px 对比度测试。

## 修好定义

- 卡面修复落地；对比度/枚举/状态/空态/刷新语义可验证。
- `pnpm check` / `pnpm check:ui` 全绿，补最小行为/视觉负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
