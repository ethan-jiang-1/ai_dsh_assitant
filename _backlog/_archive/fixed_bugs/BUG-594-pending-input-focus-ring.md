---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-594：待拍板输入的 `:focus` 直接移除 outline，键盘用户看不到焦点

> 严重级别：P1（决策输入是核心路径；键盘/开关用户 Tab 进入后只有 1px 边框色变化）｜发现：2026-12-09（源码/CSS）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- shared.module.css:620-623 `.pendingInput:focus { outline: none; border-color: var(--dsha-accent); }`。
- cards.tsx:225 的每项待拍板输入使用 `.pendingInput`；matter-cards.tsx:264-271 同。
- 宿主全局 `:focus-visible` 2px ring 因 `outline:none` 被禁用。

## 根因（读码确认）

`:focus` 而不是 `:focus-visible`，且显式清空 outline；容器边框色不足以满足 2.4.7。

## 复现

1. 打开事项待拍板卡。
2. 只用 Tab 进入输入框。
3. 除边框微变色外看不到焦点环。

## 修复方案（选定）

移除 `outline:none`，或仅对 `:focus:not(:focus-visible)` 抑制；新增 `.pendingInput:focus-visible { outline: 2px solid var(--dsha-accent); outline-offset: 1px; }`，与 BUG-492 的 `.cabTa` 一致。

## 修好定义

- 键盘 focus 有 ≥2px 可见 ring；鼠标 focus 不突兀。
- `pnpm check:ui` 焦点巡检保持全绿。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
