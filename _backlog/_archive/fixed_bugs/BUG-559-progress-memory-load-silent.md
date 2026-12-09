---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-559：进展与成果的承诺/记忆文件读取失败静默为空，无错误与重试

> 严重级别：P1（失败显示为空承诺/空记忆；用户会误判）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- session-views.tsx:86 refreshCommitments 的 catch 为空；:318 loadFilesMap().then 无 rejection 分支。
- 同视图其他 action 有 setNotice，但初始加载没有。

## 根因（读码确认）

初始读取只挂成功回调，失败被吞/未处理；空对象被当无内容。

## 复现

1. 让 /api/cabinet.file 失败。
2. 打开进展与成果。
3. 承诺/记忆区块为空，无错误。

## 修复方案（选定）

增加加载/错误/重试状态；失败不显示空态；无未处理 rejection。

## 修好定义

失败有提示与重试；ready 空态仍正确；测试覆盖。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
