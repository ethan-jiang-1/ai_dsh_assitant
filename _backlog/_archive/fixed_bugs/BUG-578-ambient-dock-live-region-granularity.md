---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-578：ambient dock 整个可交互容器是 role=status，且内部嵌套 role=alert，导致重复/噪声播报

> 严重级别：P1（每次任意 pill 变化都播报整条 dock；错误被 polite+assertive 双重播报）｜发现：2026-12-09（源码审计 + 实机/DOM 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- ambient-dock.tsx:128-129 dockBar 带 role=status aria-live=polite，包含所有动作按钮。
- :131-141 错误 pill 又带 role=alert。
- BUG-545 把“没有 live 区”修成了“整块 live 区”。

## 根因（读码确认）

live region 粒度太粗，且 alert 嵌套在 polite 内。

## 复现

1. 让一个派发 running，dock 步骤文本每 2s 变化。
2. 读屏每次播报整条 dock，包括无关按钮文字。
3. 同时触发错误 pill；错误被播报两次。

## 修复方案（选定）

dockBar 去 role/aria-live；增加视觉隐藏的短 status 节点只播报增量；错误 alert 移到 status 子树外。

## 修好定义

- 卡面修复方案落地；键盘/读屏可完成对应路径，或失败动作有可见/可听反馈。
- 现有 `pnpm check` / `pnpm check:ui` 保持全绿，补最小行为/可访问性断言。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
