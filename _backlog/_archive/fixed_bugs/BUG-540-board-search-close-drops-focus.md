---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-540：关闭左栏搜索（Esc 或“清空搜索”）后焦点掉到 body

> 严重级别：P1（搜索按钮打开后无法键盘返回；下一次 Tab 从页面顶部重来）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- action-board.tsx:348 Esc 与 :355-362 清空按钮都 setQuery("")+setSearchOpen(false)，卸载当前焦点元素。
- 没有 focus 回 dsha-board-search-btn。

## 根因（读码确认）

关闭路径只改状态，没有把焦点还给 disclosure。

## 复现

1. 点搜索图标，输入查询。
2. 按 Esc（或点清空搜索）。
3. document.activeElement 为 body。

## 修复方案（选定）

关闭后 focus 到 dsha-board-search-btn；清空按钮路径同样；全局快捷键路径也一致。

## 修好定义

Esc/清空后焦点回到搜索按钮；Tab 顺序连续；测试覆盖。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
