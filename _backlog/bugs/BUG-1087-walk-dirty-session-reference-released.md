---
status: 排查中
severity: P1
opened: 2026-12-25
source: e2e
classes: [未归类]
---

# BUG-1087：walk:dirty 专席 1v1 后回主场失败（session reference is released），reader/geometry 级联失败

> 严重级别：P1（CI 阻塞的 walk:dirty 失败）｜发现：2026-12-25（e2e）｜状态：排查中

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
