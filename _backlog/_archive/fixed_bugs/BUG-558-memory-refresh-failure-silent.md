---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-558：记忆与成果刷新失败无任何提示，页面继续显示旧数据

> 严重级别：P1（断网/5xx 时用户以为看到最新记忆/交付）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- memory-hub-panel.tsx:498-503 刷新按钮 `void Promise.all([store.refresh(true), loadAll()])`，refresh(true) 失败不写 error；loadAll 只覆盖文件状态。
- 面板没有 state.error 分支；失败时无 toast/banner。

## 根因（读码确认）

记忆面板只处理文件读取失败，不处理 store.refresh 失败；静默刷新语义错误。

## 复现

1. 打开记忆与成果。
2. 断网，点刷新。
3. 页面无提示，仍显示旧内容。

## 修复方案（选定）

刷新改为非 silent 并渲染 error/重试；或用 toast + 保留旧数据标记 stale。

## 修好定义

刷新失败有可见提示/重试；旧数据不被冒充最新；测试覆盖。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
