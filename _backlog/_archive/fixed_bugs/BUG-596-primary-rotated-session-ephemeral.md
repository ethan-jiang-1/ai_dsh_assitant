---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-596：主理人轮转后的上一篇章仍被判为“临时对话”，成果/记忆/核验全被隐藏（BUG-544 残留）

> 严重级别：P1（用户打开主理人旧篇章，看到“临时对话·不写入长期记忆”，交付与记忆消失）｜发现：2026-12-09（源码审计 + 调用链证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- api.ts:385 isEphemeral；:383 specialistSeat 要求 seat.id !== primary.id。
- BUG-544 只修了 :356 findSeatBySession 的 retiredSessionIds 查找。
- session-views.tsx:99/135 与 reader-tab.tsx:194/210 依赖 isEphemeral 隐藏成果/记忆。

## 根因（读码确认）

分类器只把 specialistSeat 当席位身份；primary 的 retired chapter 落在 isLobbyMain=false、specialistSeat=undefined，被判 ephemeral。

## 复现

1. 主理人开启新篇章。
2. 取消归档旧篇章并打开。
3. 看到临时对话卡，成果/记忆/核验隐藏。

## 修复方案（选定）

isEphemeral 只在“无 seat、无 matter、非 topic”时为 true；为 primary 旧篇章增加 seatOwned 分支，保留成果/记忆；补 scopeSessionContext 测试。

## 修好定义

- 卡面修复落地；失败/负载路径可观察、可恢复，不静默假绿。
- `pnpm check` / `pnpm check:ui` 全绿，补最小行为/负载负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
