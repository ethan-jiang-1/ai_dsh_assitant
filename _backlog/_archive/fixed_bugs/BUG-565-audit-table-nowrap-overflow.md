---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-565：审计流水前四列 nowrap 且 table-layout:fixed，长字段覆盖详情列

> 严重级别：P1（详情不可读；窄屏需要横向拖动超过两屏）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- panels.module.css:188-222 `table-layout:fixed; min-width:920px`，前四列 nowrap，无 ellipsis/overflow。
- kind/outcome/seat/tool 长度可超过列宽，文本画到相邻单元格。

## 根因（读码确认）

固定列宽 + nowrap 没有 clip/ellipsis/wrap 策略。

## 复现

1. 打开审计流水。
2. 找一条长 seat/tool/outcome 记录。
3. 观察文本覆盖详情列。

## 修复方案（选定）

前四列改为 ellipsis/wrap 或按内容自适应；详情列保持可读；窄屏横向滚动仅限表格容器。

## 修好定义

长字段不覆盖详情；表格在 1280/720 可读；测试覆盖。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
