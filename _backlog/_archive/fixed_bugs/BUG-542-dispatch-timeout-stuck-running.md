---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-542：派发等待超时/中断后记录永久停在 running，dock 与头部无限“幕僚办理中”

> 严重级别：P1（无限流光/呼吸、无可用操作；重启后依旧）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- dispatch-coordinator.ts:1345-1360 只对 approval_asked/ask_user_question 落库；timeout/abort 不写记录也不 cleanup。
- api.ts:337 isDispatchRunning 对任何年龄 queued/running 成立；getActiveDispatches 无陈旧过滤。
- ambient-dock 只在非 running 时给可点动作。

## 根因（读码确认）

超时/中断没有收口路径，running 状态没有年龄兜底。

## 复现

1. 触发 wait=true 超时/中断。
2. 观察输入框上方和头部一直显示办理中。
3. 重启后仍在。

## 修复方案（选定）

超时/中断写 interrupted/timeout 记录并 cleanup；getActiveDispatches 对超龄 running 降级；UI 提供“已知悉/重发”。

## 修好定义

超时不再永久 running；有收口动作；重启后不复活。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
