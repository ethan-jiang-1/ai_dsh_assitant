---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-608：流程规则页在 state 未就绪/失败时显示“尚未配置规则”，无加载/错误/重试

> 严重级别：P1（自动化面板假空；离线/5xx 时用户以为规则丢了）｜发现：2026-12-09（源码/计算证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- routines-panel.tsx:38 挂载只 silent refresh；:201-204 !routines.length 直接空态。
- api.ts:95 ready:false 默认；:193-221 silent 失败不设 error。
- 面板无 state.ready/error 分支。

## 根因（读码确认）

空态判断只看数组长度，没有区分 loading/error/ready。

## 复现

1. 冷启动时让 /api/cabinet.state 失败。
2. 打开流程规则。
3. 显示“当前尚未配置流程规则”，无错误/重试。

## 修复方案（选定）

!ready && !error → 加载；error → 错误+重试；ready 后才显示空态；空态提供新建入口并移除 shared/routines.json 用户指令。

## 修好定义

- 卡面修复落地；对比度/枚举/状态/空态/刷新语义可验证。
- `pnpm check` / `pnpm check:ui` 全绿，补最小行为/视觉负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
