---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-601：/api/cabinet.state 失败时左栏行动看板显示真空，头部“0 位待命/0 告警”，无错误无重试

> 严重级别：P1（主侧栏假空：持久故障与“没有事项”不可区分）｜发现：2026-12-09（源码审计 + 调用链证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- action-board.tsx:167-189 只用 state.matters/primaryTopicSessionIds，无 ready/loading/error 分支；:323/352 无行时整块不渲染。
- sidebar-slots.tsx:666-670 空 manifest 时显示 0 位待命；footer 角标归零。
- api.ts:214-221 silent refresh 失败不设 error，首次失败 error 也无人消费。

## 根因（读码确认）

看板/头部只按数据数组渲染，没有把 store 的 ready/loading/error 纳入。

## 复现

1. 让 /api/cabinet.state 返回 500（或断网）。
2. 冷启动或等一次轮询。
3. 左栏只有 home 锚点/旧行，无错误/重试；头部 0 位待命。

## 修复方案（选定）

看板消费 state.loading/error/ready：加载骨架、错误+重试、陈旧标记；header 在 !ready 时不断言 0 位/0 告警。

## 修好定义

- 卡面修复落地；写操作有真实成功/失败/排队语义，读操作不假空。
- `pnpm check` / `pnpm check:ui` 全绿，补最小行为/负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
