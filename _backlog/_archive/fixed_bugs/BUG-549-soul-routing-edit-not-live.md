---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-549：编辑 SOUL.md/何时请托/可咨询席位后，活会话仍用冻结 charter，却提示“已在下轮生效”

> 严重级别：P1（安全红线/路由更新不生效；模型被提示 apply 一份它看不到的 charter）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- service.ts:964-985 refreshSeatSnapshot 跳过 nonBlankSessions；只记录 ≤140 字 delta。
- brain-routes.ts:92-94 写入 “apply revised advisor charter on subsequent turns”。
- snapshot.ts:128-132 的 roster 来自冻结 snapshot。

## 根因（读码确认）

为 KV cache 冻结快照是设计；但变更提示声称已生效，且没有强制轮转的 UI/失效路径。

## 复现

1. 专席有已发消息的会话。
2. 改 SOUL.md 加一条红线并保存。
3. 在同一会话追问，仍按旧 charter 回答；提示却说已生效。

## 修复方案（选定）

SOUL/routing 变更时对活会话显式失效快照（接受 cache miss）或弹“需开启新篇章”，并停止虚假 apply 文案。

## 修好定义

编辑后活会话使用新 charter，或明确要求轮转；提示不再撒谎。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
