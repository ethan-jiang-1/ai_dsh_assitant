---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-609：进展与成果/记忆与成果的手动刷新仍用 silent refresh，state 失败无提示，旧数据冒充最新

> 严重级别：P1（用户点刷新无反应；部分故障时继续展示旧交付/冲突）｜发现：2026-12-09（源码/计算证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- session-views.tsx:90-96/207 刷新按钮 void store.refresh(true)，本视图从不渲染 state.error。
- memory-hub-panel.tsx:157/586 store.refresh(true)+loadAll；loadFilesStatus 不 reject，Promise.catch 几乎不触发；无 state.error 分支。
- api.ts:216-220 silent 失败不发布 error。

## 根因（读码确认）

手动刷新复用了轮询的 silent 语义；视图没有消费 state.error。

## 复现

1. 让 state 端点失败但 file 端点正常。
2. 在进展或记忆面板点刷新。
3. 无横幅/toast，旧数据仍在。

## 修复方案（选定）

手动刷新调用非 silent store.refresh()；两个视图渲染 state.error + 重试；旧数据标 stale；承诺空态在 err 时不再显示。

## 修好定义

- 卡面修复落地；对比度/枚举/状态/空态/刷新语义可验证。
- `pnpm check` / `pnpm check:ui` 全绿，补最小行为/视觉负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
