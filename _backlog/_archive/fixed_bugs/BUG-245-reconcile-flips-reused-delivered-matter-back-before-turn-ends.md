---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-245：复用已交付专事追加任务后，`reconcileActiveMatters` 在下一次轮询时立刻把状态翻回 `delivered`

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. 当主人在大厅对一个已经处于 `status: 'delivered'`（且磁盘已有 `deliverables/` 正式定稿包）的专事追加后续要求时，`openMatter`（复用分支）会向该专事窗口发送新用户消息并将状态切回 `status: 'active'`。
2. 但只要紧接着任意一次 `/api/cabinet.state` 轮询到达，`reconcileActiveMatters()` 根据磁盘上尚未更新的旧交付物状态（`confirmed`）重新派生 `status = 'delivered'` 并立即覆盖回磁盘。
3. 结果该专事才刚开始执行追加任务，界面看板/徽章就再次显示为「✓ 已交付」。

## 复现线索

1. 源码位置：
   - [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L2047-L2053)：`openMatter` 复用分支只改 `status: 'active'`，保留旧 `deliverableDirs` 与 `deliverableState: 'confirmed'`；
   - [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L844-L851)：`reconcileActiveMatters` 仅对 `!hasDeliverables` 的 `active` 专事豁免回写，有交付物且当前为 `active` 时直接用磁盘 `confirmed` 覆盖成 `delivered`。
2. 隔离 CDP 探针实测输出（`explore_r2.mjs` 对含交付物的 `delivered` 专事调用 `/api/cabinet.matter` `create` 复用）：
   - `[R2] reuseFlipBack: {"statusOnCreate":"active","statusAfterStatePoll":"delivered"}`

## 修复方案（候选，未选定）

- 当 `openMatter` 复用已交付专事追加需求时，记录重开基准时间或将活跃中由追加任务触发的 `active` 状态纳入保护（直至该轮新 `turn/end` 或新交付完成后才再进入 `delivered`）。

## 修好定义

- 按 Slice 4 根因修复 `RosterBridge` 派单、子代理生命周期、专事状态机、轮转及日程编排竞态，补齐并发/混沌回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 4）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts) · [cabinet-service-contracts.spec.ts](../../../tests/host/cabinet-service-contracts.spec.ts) · [cabinet-host-hmr-safety.spec.ts](../../../tests/host/cabinet-host-hmr-safety.spec.ts) · [real-loop-replay-and-chaos.spec.ts](../../../tests/host/real-loop-replay-and-chaos.spec.ts)
- 验证结果：`pnpm test:spec` + HMR-safety & REAL composition replay/chaos suites；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
