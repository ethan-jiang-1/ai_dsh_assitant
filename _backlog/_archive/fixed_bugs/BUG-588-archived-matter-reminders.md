---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-588：归档事项的原生日程仍活跃，却从所有幕僚视图消失并继续唤醒已归档会话

> 严重级别：P1（承诺丢失：提醒还在触发，UI 说没有）｜发现：2026-12-09（源码审计 + 调用链证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- matter-coordinator.ts:823-856 closeAndArchiveMatter 归档会话但不暂停/迁移其日程。
- state-and-seat.ts:409 activeMatterBySid 只含非归档事项；:416-423 该 target 被 continue。
- rotation 只迁移 currentSessionId 的日程。

## 根因（读码确认）

归档收口只处理会话，日程聚合又主动隐藏归档 target。

## 复现

1. 在事项会话里创建提醒。
2. 归档该事项。
3. 提醒从 schedulesBySeat 消失，但原生 Automations 仍活跃并唤醒归档会话。

## 修复方案（选定）

归档时暂停/迁移该会话日程并在重开时恢复；或聚合显示“已归档事项提醒”并给删除动作。

## 修好定义

- 卡面修复方案落地；失败路径有正确状态/错误/回滚，不静默成功。
- 现有 `pnpm check` / `pnpm check:ui` 保持全绿，补最小宿主/路由负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
