---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-562：脱敏导出在 markdown 为空时仍 toast“已生成脱敏打法包”，界面无内容

> 严重级别：P1（假成功；用户找不到导出物）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- memory-hub-panel.tsx:735-741 `if (r.markdown) setExportMd(r.markdown)` 然后无条件 toastOk。
- 空导出时既没有 box 也没有错误。

## 根因（读码确认）

成功提示不检查结果是否为空。

## 复现

1. 在没有任何可导出技能的状态点脱敏导出。
2. 看到成功 toast，但没有导出框。

## 修复方案（选定）

空结果视为错误/空态提示，不报成功；或导出后自动滚动到 box。

## 修好定义

空导出不报成功；有明确空态；测试覆盖。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
