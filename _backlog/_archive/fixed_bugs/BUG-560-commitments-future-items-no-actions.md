---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-560：承诺待办里未到期的承诺没有任何改口径/延期/作废入口

> 严重级别：P1（用户只能等逾期后才能管理承诺；日常维护不可用）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- memory-hub-panel.tsx:750-760 只对 overdue 渲染改口径等操作；commitmentRows 段只有状态标签。
- overdueCommitments 只返回到期项。

## 根因（读码确认）

承诺操作只绑定在 overdue 集合，正常承诺行没有 action 渲染。

## 复现

1. 创建一条未来到期承诺。
2. 打开承诺待办。
3. 找不到改口径/延期/作废。

## 修复方案（选定）

为所有未完成承诺提供操作（或明确仅逾期可操作并说明）；复用 commitmentsOp。

## 修好定义

未来承诺可管理；操作成功后刷新；测试覆盖。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
