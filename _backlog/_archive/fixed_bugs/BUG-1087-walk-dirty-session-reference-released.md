---
status: 已修
severity: P1
opened: 2026-12-25
source: e2e
classes: [未归类]
---

# BUG-1087：walk:dirty 专席 1v1 后回主场失败（session reference is released），reader/geometry 级联失败

> 严重级别：P1（CI 阻塞的 walk:dirty 失败）｜发现：2026-12-25（e2e）｜状态：已修 ｜ 审查：agent — 读码确认 DSH SidebarSessionViews release 竞态 + walk 不等 surface 就切席；修后 walk 3/3 绿 ｜ 去向：none

## 抓法

修完 BUG-1086 后，`pnpm walk:dirty` 的一次运行 `run-WP4uZf`（16m21s）在 step 10 起失败：`seeded-deliverable-opened-in-reader` 与 1440 / 1280 / 1024×768 / 1024×560 / 720×450 五个 geometry。失败时页面停在「财务与数据官」专席 1v1 空态（`08-viewport-1440x900.png`），不是主理人。

另一条 `run-Tsbyek`（`ASSISTANT_TEST_NICE=0`）出现 console.error：`Sidebar Session opening failed: Error: Session reference "session-98befd07-..." is released at ClientSessionReference.release`。

## 现象与现场证据

**最早可拦截层**：`webui-ux-walk.ts` 在 `clickExactTestId('dsha-home-anchor')` 后没有等主理人 surface；client 侧 `openPrimaryAssistant` 的失败返回值也没被消费。一条 client spec 或 walk 自检可接住；若确认是 session reference 被释放的产品问题，则修在 host/client 状态层。


- `run-WP4uZf`：step 2–9 全过（BUG-1086 的冷启动已修好），step 10 reader 失败；geometry 从 1440 起都报 `dsha-hero-back-primary width 93`（专席 hero 里出现的主理人返回 pill，被 `data-dsha-hero-starter` 当作网格卡）。
- `run-Tsbyek`：7 failures，含 `Sidebar Session opening failed: ... is released`。
- 对照：`run-8QHyZb`（BUG-1086 修后）全绿；这些失败是间歇的，不是稳定复现。
- 截图：`runtime/tmp/cdp/ux-walk-dirty-out/run-WP4uZf/07-seat-blank.png`、`08-viewport-1440x900.png`。

## 根因（假设）

- 专席 1v1 步骤（`webui-ux-walk.ts` 的 seat 循环）之后，`clickExactTestId('dsha-home-anchor')` → `openPrimaryAssistant` 用 `primary.currentSessionId` 调 `ctx.uiWorkspace.openSession`；该 session reference 可能已被 release，`openSession` 失败后 walk 不重试也不记录，直接落入后续 reader/geometry 级联失败。
- 待确认：`primary.currentSessionId` 何时被 release、是否与切席 / `openSeatDirect` 相关；`openPrimaryAssistant` 的返回值在调用点被忽略（`clickAndWait` 只看 click 是否 ok，不看是否真的切回）。

## 复现

1. `pnpm build`
2. `pnpm walk:dirty` 若干次（本轮 1 次 16m21s 后到该失败；另 1 次 7 项含 session reference error）
3. 失败时页面停在专席 hero，`[data-testid="dsha-home-anchor"]` 点击未切回主理人

## 修复方案（候选，未选定）

- 方案 A（先确认）：在 `openPrimaryAssistant` 加失败回退（`store.openSeatDirect(primary.id)`）或处理 released session；先确认这是不是产品 bug。
- 方案 B（测试侧）：walk 点 home anchor 后等待主理人 surface；失败即记录明确错误，不把错状态带进后续步骤。
- 方案 C：若确认是 DSH 原生 reference 失效，转上游 / 适配层绕行。

## 修好定义

- 值域：`data-dsha-surface` 三值 `lobby | specialist | matter`；点开专席后等 `specialist` + seat hero（`dsha-hero-seat` / `dsha-specialist-onboarding`）再检查/切换；回主场等 `lobby`，回不去就带 `backPrimary` 诊断 throw，不再把专席 surface 带进 reader/geometry。
- 表示：就绪判据是 `document.documentElement.dataset.dshaSurface` 与 seat hero 元素；不是固定 sleep。
- 时序：点 seat → 等 specialist + hero → 看 onboarding → 回「我的幕僚」→ 下一个 seat；循环结束点 `dsha-home-anchor` → 等 lobby → 失败则按名导航重试 → 仍失败 fail-loud。原实现 clickAndWait 只等 3 帧。
- 相反证据：`SidebarSessionViews.select()`（vendor `ui-sidebar-right/src/client/session-views.ts`）每次前景会话变化都会淘汰旧 view；旧 view 的 `reference.ready` 仍 pending 时 release 会 reject → `SidebarSessionView` 打 `console.error('Sidebar Session opening failed:', ...)`（vendor `session-view.ts:34`）。原 walk 的 seat 循环不等 surface 就切下一个；`openPrimaryAssistant` 的返回值也没被消费。
- 升维：不是产品缺陷（DSH 原生在快速切换时会打这个 console.error），也不改 vendor。把「切席/回主场」做成显式就绪等待 + fail-loud，而不是加 sleep 或吞 console。
- 证据：修后 `pnpm walk:dirty` green（`run-WRiIMJ`，1m06s）；typecheck 5/5、lint 0。

## 修复落地证据

- 修复 1（seat 切换就绪）：`probes/cdp/webui-ux-walk.ts` seat 循环点开专席后等 `data-dsha-surface === "specialist"` + seat hero/onboarding 再检查/切换；回「我的幕僚」等 cabinet panel；循环后 `dsha-home-anchor` → 等 `data-dsha-surface === "lobby"` → 按名导航重试 → 仍失败 fail-loud。
- 修复 2（复验时发现 composer 发送仍会丢字）：把 frozen journey 的「DOM focus + 验字 + execCommand fallback + 重试」形状搬进 dirty walk 的「汇报当前待办」发送（之前只 click 一次 + insertText + 不等落字）。两次修后失败（run-0wRLL4 / run-1TrNDt）的 session 日志均无「汇报当前待办」→ 确认是丢字而非 replay。
- 绿：修后 `pnpm walk:dirty` 3/3 green（run-Z04qth 1m43s / run-OOhQiV / run-eSH44J）；更早的 run-WRiIMJ 也绿。`pnpm cdp:journeys` 12/12（2m15s）；`pnpm typecheck` 5/5（106.94s）；`pnpm lint` 0。
- 审查：agent — 读码确认 DSH `SidebarSessionViews.select()` 的 release 竞态 + walk 不等 surface 就切席；修后 3/3 绿。
