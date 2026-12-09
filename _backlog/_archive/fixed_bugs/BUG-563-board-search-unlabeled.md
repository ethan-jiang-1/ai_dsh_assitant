---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-563：左栏事项搜索输入只有 placeholder，无可访问名称

> 严重级别：P1（a11y：读屏无法可靠识别搜索框；placeholder 输入后消失）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- action-board.tsx:343-347 input[data-testid=dsha-board-search] 无 aria-label/label。
- 其他搜索框（记忆）已有 aria-label。

## 根因（读码确认）

搜索框用 placeholder 代替标签。

## 复现

1. 点左栏搜索。
2. Tab 到输入框；读屏只报编辑框。

## 修复方案（选定）

加 aria-label「搜索事项与话题」/英文。

## 修好定义

搜索框有可访问名称；搜索行为不变。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
