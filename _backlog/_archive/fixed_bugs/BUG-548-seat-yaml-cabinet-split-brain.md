---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-548：席位保存失败回滚只写 cabinet.yaml，seat.yaml 仍是新值；重启后失败修改复活

> 严重级别：P1（失败保存重启后生效；下一次启动甚至可能因非法组合拒绝）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- state-and-seat.ts:716-719 先 commitManifest 再 syncSeatYamlIfTracked(updated)。
- :734-746 轮转失败 restoreSeatSpec 只 commitManifest，不重写 seat.yaml。
- pack.ts:403-408 启动时 seat.yaml 覆盖 cabinet.yaml（除 currentSessionId）。

## 根因（读码确认）

双存储没有统一写穿/回滚；boot 信任 seat.yaml。

## 复现

1. 编辑席位改档位，同时制造轮转失败（并发/搬家）。
2. 界面回滚到旧档位。
3. 重启后档位变回失败的新值。

## 修复方案（选定）

统一 seat mutation helper 同时写/回滚两处；或删除 seat.yaml 的声明所有权，boot 检测不一致并显式告警。

## 修好定义

失败保存重启后仍是旧值；成功保存两处一致；boot 不再静默选边。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
