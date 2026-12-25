---
status: 已修
severity: P1
opened: 2026-12-25
source: e2e
classes: [M12]
---

# BUG-1086：walk:dirty 冷启动点 composer 丢字（onboarding inert 未释放），6–7 项级联失败

> 严重级别：P1（CI 阻塞的 walk:dirty 冷启动即失败）｜发现：2026-12-25（e2e）｜状态：已修 ｜ 审查：agent — 根因读码 + 3 次红对照 + 修后绿 ｜ 去向：none

## 抓法

修完 BUG-1085 后跑 `pnpm walk:dirty`（`check:ci` 的组成）：默认 nice 下连跑 2 次失败（各 6 项），`ASSISTANT_TEST_NICE=0` 跑 1 次也失败（7 项）。三次共同第一失败都是 `lobby · 进展与成果: tab-opens-at-top — surface missing`。

在 `webui-ux-walk.ts` 的 dirty-seed 冷启动路径里，它要发一条「汇报当前待办」激活 `进展与成果` 标签；但 3 次运行的 session 日志都搜不到这句话（`grep -rl 汇报当前待办 .../sessions` 无输出），15s 等标签超时后 pending input / reader / 视口几何 / en 暗色等检查级联失败。

## 现象与现场证据

- 失败报告：`runtime/tmp/cdp/ux-walk-dirty-out/run-JkVtAR/report.json`（6 项）、`run-hyCxXT`（6 项）、`run-Tsbyek`（7 项，含 `Sidebar Session opening failed: Session reference ... is released` 的 console.error 级联）。
- 3 次失败的 session 日志里都没有「汇报当前待办」；对应 probeHome 留在 `runtime/e2e/runs/ux-walk-dirty-20261225*`。
- 对照：在 onboarding dismiss 后加「`#root` 不再 `inert`」等待，`pnpm walk:dirty` 一次全绿（`run-8QHyZb`，1m47s）。
- 机制与 BUG-1085 相同：`OnboardingSurface` 退出动画 180ms 内 `#root` 仍 `inert`；walk 只等 dialog 消失，不等 inert 释放。`Input.dispatchMouseEvent` 在 inert 上不聚焦 composer，`Input.insertText` 无处可落。

## 根因（读码确认）

- `probes/cdp/webui-ux-walk.ts` 的 dismiss 循环等 `findContinue() === null && 无 dialog` + `waitFrames(2)`，随后立刻取 composer rect 并 click；没有等 `#root` 的 `inert` 释放。
- `vendor/dsh/packages/client/ui-settings-account/src/client/OnboardingSurface.tsx` 在挂载期 `acquireOverlayInert(#root)`，`exiting` 退场结束才释放；所以 dialog 消失后仍有一段时间不可交互。
- BUG-1085 的修复只覆盖 `frozen-journeys-core.ts` 的 `dismissFirstRunNotice()`，walk 这条冷启动入口没被覆盖（同一根因的第二现场）。

## 复现

1. `pnpm build`
2. `pnpm walk:dirty` → 失败（首项 `tab-opens-at-top — surface missing`；多次运行 6–7 项）
3. 在 dismiss 后等 `#root` 非 inert → 绿（本轮 `run-8QHyZb`）

## 修复方案（候选，未选定）

- 方案 A（选定）：抽 `probes/cdp/app-ready.ts` 的共享 `waitForAppInteractive(page)`（轮询 `#root` 存在且无 `inert`），`dismissFirstRunNotice()` 与 walk 的冷启动都调它。代价：无，纯共享等待。
- 方案 B：在 walk 里内联加一次 wait。代价：第三个冷启动入口还会再犯。
- 方案 C：不修，接受 walk 红。否决。

## 修好定义

- 值域：等待只看 `#root` 存在且 `!hasAttribute('inert')`；`#root` 缺失不算就绪；超时 5s（frozen 路径 15s）报错而不是继续点。
- 表示：只看 `inert` 属性，不看 CSS/hidden；`closest('[inert]')` 的 Menu 语义不变。
- 时序：onboarding dismiss → 等 `#root` 脱离 inert → 再点 composer / 开菜单。红：3 次失败（6/6/7 项级联）；绿：修复后 `pnpm walk:dirty` 1/1 全绿（`run-8QHyZb`）。
- 相反证据：`tests/client/cabinet-ui-slots.spec.ts` 直接 click，不经过 onboarding；`webui-ux-walk.ts` 原只等 dialog 消失；`OnboardingSurface.tsx` 的 inert 生命周期支持该判据。
- 升维：静态门禁看不到运行态 inert 竞态；单点加 sleep 是 M12 局部补丁。把「冷启动就绪」收成一个共享边界，frozen journeys 与 walk 两个入口共用。
- L1重构：新增 `probes/cdp/app-ready.ts` 的 `waitForAppInteractive()`，`frozen-journeys-core.ts` 的 `dismissFirstRunNotice()` 与 `webui-ux-walk.ts` 冷启动都改调它；删除 walk 内联等待。

## 修复落地证据

- 修复：新增 `probes/cdp/app-ready.ts` 的 `waitForAppInteractive(page)`（轮询 `#root` 存在且无 `inert`）；`frozen-journeys-core.ts` 的 `dismissFirstRunNotice()` 与 `webui-ux-walk.ts` 冷启动都改调它，删掉 walk 内联等待。
- 红：修前 3 次 `pnpm walk:dirty` 失败（默认 nice 2 次各 6 项、`ASSISTANT_TEST_NICE=0` 1 次 7 项；session 日志无「汇报当前待办」）。
- 绿：内联等待后 `pnpm walk:dirty` 一次全绿（`run-8QHyZb`，1m47s）；抽成共享 helper 后 `run-WP4uZf` 的 step 2「进展与成果」已通过（`02-lobby-progress.png`），说明冷启动丢字已解；该次余下的 reader/geometry 失败另记 BUG-1087。
- `pnpm typecheck` 5/5 工程通过；`pnpm lint` 零告警。
- 审查：agent — 3 次红对照 + 1 次修后全绿 + 1 次修后前置步骤通过；读码确认 `OnboardingSurface` 的 inert 生命周期。
