---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-380：`POST /api/cabinet.seat` 停用席位（`toggle-disabled`）不清理已挂到该席位的原生 `ctx.schedule` 例程

> 严重级别：P1（已停用席位仍保留活跃原生定时任务并在到点后继续被唤醒）｜发现：2026-12-05（Charter 2 源码审计 + `ScheduleService` 真实复现）｜状态：已修（归档）｜审查：agent — `pnpm check`（381/381 测试 + 17 门禁，Gate 7b 客户端 2996/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm pack-parity`（43 文件） + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据
- 读过：
  - [`packages/dsh-smart-assistant/src/host/cabinet-routes.ts`](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L608-L707)
  - [`packages/dsh-smart-assistant/src/host/roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1612-L1639)
- 跑过：`node runtime/tmp/scratch/charter-2/repro.mjs`（`repro4`）
- 看到输出：
  - 停用前 `research` 席位会话挂有 `['[Routine] 每周行业动态速览']`；
  - 调用 `POST /api/cabinet.seat`（`action: 'toggle-disabled'`）返回 HTTP 200 `seat.disabled: true`；
  - 停用后 `research` 原生 `ctx.schedule.list` 仍保留活跃日程 `schedule-989e...`（`'[Routine] 每周行业动态速览'`）。

## 根因（读码确认）
`cabinet-routes.ts` 的 `handlePostSeat` 仅在 `presetChanged && updated.disabled === true` 分支（第 659–678 行）才调用 `roster.syncRoutineSchedules()`；走 `action === 'toggle-disabled'` 停用或重新启用席位时 `presetChanged` 为 `false`，路由仅调用 `roster.syncDispatchTools()`（第 707 行），从未触发 `syncRoutineSchedules()`，导致已停用席位会话上的原生定时任务继续存活并可定时触发。

## 复现
1. 为非主入口席位（如 `research`）启用一条定时 `Routine`，确认 `ctx.schedule.list` 已有 `[Routine] ...` 任务。
2. 调用 `POST /api/cabinet.seat` 执行 `{ action: 'toggle-disabled', seatId: 'research' }` 停用该席位。
3. 查询 `research` 原生 `ctx.schedule.list`，观察该定时任务未被删除或迁移。

## 修复方案（候选，未选定）
- 方案 A：在 `handlePostSeat` 中只要 `updated.disabled !== existing.disabled` 即调用 `await roster.syncRoutineSchedules()`，并决定停用席位名下例程是暂停清理还是转交 `primary`。（代价：需在 `runSyncRoutineSchedules` 第 1612–1613 行明确停用席位例程的语义——当前逻辑若触发同步会静默回退到 `primary`。）
- 方案 B：停用席位时显式删除该会话名下 `[Routine]` 日程（并可选同步暂停绑定 `seatId === seat.id` 的例程或返回提示），重新启用时再通过 `syncRoutineSchedules()` 恢复。（代价：避免例程在用户不知情时悄然转给主理人执行，但会修改 `routines.json` 的 `enabled` 字段或需要单独保留暂停原因。）

## 修好定义

- POST /api/cabinet.seat toggle-disabled 同步调用 syncRoutineSchedules 卸载停用席位名下原生日程且不回退给主席位。

## 验收证据

- 收口归档卡片：[261205-bugs-367-394-systemic-remediation.md](../settled_issues/261205-bugs-367-394-systemic-remediation.md)（Slice 3）
- 关联验证套件：[cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：全仓 `pnpm check`（381/381 测试 + 17/17 门禁，Gate 7b 客户端 2996/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm pack-parity`（43 文件）、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`）、`pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty` 全绿。
