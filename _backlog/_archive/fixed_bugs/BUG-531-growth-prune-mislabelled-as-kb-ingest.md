---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-531：瘦身/退役提案被渲染成「📚 资料入库 / 确认存入」，点击却删除技能文件

> 严重级别：P1（破坏性删除被文案伪装成新增入库，且无删除确认）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- memory-hub-panel.tsx:639/655-656 只区分 kind==="skill" 与 else；prune/rule 都走「📚 资料入库 / 确认存入」。
- growth-coordinator.ts:756-758 在 confirm 时调用 pruneLearnedSkillOnDisk；proposals.ts:413-422 会 rmSync 技能文件。
- sleep.ts:242-255 会自动生成 prune 提案，用户可能按「存入」时删掉技能。

## 根因（读码确认）

growth 卡渲染只按 kind skill/else 二分，没有 prune/rule 的破坏性语义。

## 复现

1. 等夜间 sleep 生成 prune 提案（或构造 kind:prune pending）。
2. 打开「记忆与成果」，点击该卡的「确认存入」。
3. 观察 skills/<slug>/SKILL.md 被删除。

## 修复方案（选定）

prune 卡显示「退役/删除该打法」，使用危险样式与二次确认；rule 卡显示「合并到跨幕僚共识」；确认按钮文案按 kind 分支。

## 修好定义

prune 不会伪装成入库；删除前有确认；rule/知识入库文案正确。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
