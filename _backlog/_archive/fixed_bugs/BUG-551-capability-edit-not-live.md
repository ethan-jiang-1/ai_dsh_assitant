---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-551：编辑席位文件写入/会话召回/calc 后，活 Agent 的 schema/execute 仍是旧能力

> 严重级别：P1（撤销能力后工具仍可用；恢复能力后工具仍被隐藏）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- verify-tool.ts:83-91 bindAgent 只执行一次；:649-657 只在 dispose 重跑。
- state-and-seat.ts:698-706/764-765 只 syncDispatchTools/syncSeatEffort，没有重新 bind。
- session_recall/cabinet_calc 的 execute 也不重查 effective caps。

## 根因（读码确认）

能力只在 bind 时解析；保存路径没有触发重新绑定。

## 复现

1. 编辑席位把文件写入改为只读并保存。
2. 在同一活会话里让专席尝试 write；仍被 hard guard 拒绝（说明 schema 仍有 write）或仍可调用 session_recall。
3. 反向改回读写，write 仍被 restrict 隐藏。

## 修复方案（选定）

能力变更对活会话重新绑定工具（schema/prompt/execute gate），或强制轮转并明确提示；不允许保存后仍用旧能力。

## 修好定义

能力变更立即生效或强制轮转；deny/grant 双向一致；测试覆盖。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
