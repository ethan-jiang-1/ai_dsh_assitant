---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-501：搜索态下「已归档」折叠按钮 `aria-expanded` 恒为 true 且点击 no-op

> 严重级别：P1（读屏宣告“已展开”，用户按 Enter 想折叠，界面与状态都不变；这是明确的控件契约破坏）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 源码 `board/action-board.tsx`：`aria-expanded={archOpen || q !== ''}`；渲染条件也是 `archOpen || q !== ''`；`onClick` 只执行 `setArchOpen(o => !o)`。
- 当 `q !== ''` 时，`aria-expanded` 恒为 `"true"`，列表恒渲染，点击只改一个被搜索条件覆盖的 state。

## 根因（读码确认）

搜索态把归档组强制展开作为“结果可见”的实现，但没有同步禁用/改写折叠控件，导致控件宣告的状态与可执行动作不一致。

## 复现

1. 左栏点击搜索，输入一个能命中已归档事项的查询。
2. 聚焦「已归档（N）」`[data-testid="dsha-board-arch-toggle"]`。
3. 连按 Enter：`aria-expanded` 保持 `"true"`，列表不收起。

## 修复方案（选定）

搜索态下把该按钮设为 `disabled`（或 `aria-disabled="true"`）并说明“清空搜索后可折叠”，保留 `aria-expanded="true"` 的真实状态；或在点击时清空搜索再按 `archOpen` 折叠。二者选一并补测试。

## 修好定义

搜索态下按钮不再接受无效折叠动作且状态可解释；清空搜索后折叠恢复正常；`aria-expanded` 与列表实际可见性一致。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
