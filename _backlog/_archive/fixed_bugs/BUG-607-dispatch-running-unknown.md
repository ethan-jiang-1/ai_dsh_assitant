---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-607：queued/running 派发在交接轨显示“状态未知/Unknown”，error 与等待审批同为琥珀色

> 严重级别：P1（用户看委派进度时，所有进行中任务都成了未知；失败与等待同色）｜发现：2026-12-09（源码/计算证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- session-views.tsx:69-74 DISPATCH_BADGE 只有 waiting_approval/interrupted/error/done。
- :211 兜底 ['warn','状态未知','Unknown']。
- types.ts:221 DispatchStatus 含 queued/running；matter-cards 同一派发显示 Working。

## 根因（读码确认）

BUG-543 补 error 时把默认从 Running 改成 Unknown，遗漏 queued/running。

## 复现

1. 发起一个 cabinet_ask，停在 running/queued。
2. 打开进展与成果 → 幕僚协作记录。
3. 显示“状态未知”，而工具卡显示“办理中”。

## 修复方案（选定）

补 queued/running 映射（排队中/办理中），error 用 err 色调；只有真正未知才 Unknown；补全状态表测试。

## 修好定义

- 卡面修复落地；对比度/枚举/状态/空态/刷新语义可验证。
- `pnpm check` / `pnpm check:ui` 全绿，补最小行为/视觉负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
