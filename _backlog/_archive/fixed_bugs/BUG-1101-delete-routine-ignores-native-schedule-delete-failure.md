---
status: 已修
severity: P1
opened: 2026-12-27
source: audit
classes: [M9, M4]
---

# BUG-1101：删除例行后底层定时删除失败被吞，幽灵定时仍会触发

> 严重级别：P1｜发现：2026-12-27（audit）｜状态：已修 ｜ 审查：agent — fresh-context 对抗复核补测后 PASS（同厂商）｜ 去向：none

## 抓法
- 静态审计（2026-12-27）：读 `routine-coordinator.ts` 的 `deleteRoutine` 与 `schedule-helpers.ts` 的 `deleteScheduleById`；对照宿主 `schedule.edit({action:delete})` 在 vendor 测试里可 reject / 返回 `deleted:false`。

## 最早可拦截层
- 层：host 协调器失败矩阵（`tests/host/coordinator-failure-matrix.spec.ts` 的 RoutineCoordinator 段已有 create 失败回滚、delete 并发 RMW；缺 delete 失败注入）。注入 `ctx.schedule.edit = async () => { throw new Error(...) }`，断言 `deleteRoutine` 不返回成功（或保留 routine 可重试）。

## 现象与现场证据
- `routine-coordinator.ts:713-733`：`deleteRoutine` 先在 `routines:all` 里把 `routines.json` 的记录删掉，`removed.scheduleId` 存在时 `try { await deleteScheduleById(schedSvc, id) } catch { log.warn(...) }`——**catch 后仍 `return true`**；`deleteScheduleById` 返回的 `{deleted:false}` 也没人用。
- `schedule-helpers.ts:116-122` 只是 `{ deleted: 'deleted' in res && res.deleted }`，调用方无视。
- 后果：用户点「删除」（确认后 toast 已删）→ 例程记录删了，但原生定时还在；下次触发跑的是来历不明的 prompt（还花一次模型调用）。刷新/sync 可能补清，但在此之前是幽灵定时。

## 根因（读码确认 / 假设）
`deleteRoutine` 先提交 `routines.json` 删除，再在 catch 中吞掉 `schedule.edit(delete)` 的异常，且无视 `deleted:false`，最后 `return true`。

## 复现
1. 在例行面板创建/启用一条 `trigger: schedule` 的例程（已绑定 `scheduleId`）。
2. 令 `ctx.schedule.edit` 的 delete 抛错（或返回 `deleted:false`）——模拟 ScheduleService 写失败。
3. 点该例程「删除 → 确认删除」：HTTP 200、toast「已删除」、`routines.json` 已无该条。
4. 查 `ctx.schedule.list()`：原 schedule 仍在；到点仍会送 prompt。期望：要么删失败如实报错并保留记录可重试，要么继续删并把孤儿暴露出来。

## 修复方案（候选，未选定）
- 方案 A（最小）：删前/删失败时把 `deleted` 结果与异常当作失败，回滚 `routines.json` 删除（保留记录）并 409/500 报错；重试能再删。
- 方案 B：先让 routine 进入 `deleted_pending`/保留 tombstone，待 schedule 删除确认后再收尾；需要状态机扩展。
- 共同：`deleteScheduleById` 的 `deleted:false` 也要当失败（not found 可当 idempotent 成功时需区分）。

## 修好定义
- 值域：无 `scheduleId` 的 routine → 直接删除；native `schedule.edit(delete)` 抛错 → 409 `CabinetDomainError`，routine 记录仍在、schedule 仍在；`deleted:false` 且 `code:'schedule_not_found'` → 幂等成功并删除 routine；`deleted:false` 其它原因 → 失败保留记录。
- 表示：native 删除结果以 `{deleted, notFound}` 统一判定；not-found 与真删除同判成功，异常与非 not-found 失败同判失败。
- 时序：先删 native schedule，再删 `routines.json`；删除中抛错不写 `routines.json`；失败后重试成功；`routines:sync` 锁内跨 await 期间并发 `createRoutine` 的记录仍保留。
- 相反证据：`tests/host/coordinator-failure-matrix.spec.ts` 既有「deleteRoutine async RMW 并发创建保留」与 `routine-schedule-invariants` 测试保留；新增 `deleteRoutine keeps the routine when native schedule delete fails and treats schedule_not_found as idempotent success (BUG-1101)`。
- 升维：删除例程的跨资源顺序由协调器唯一决定（先原生后本地），失败不再用 catch 吞；同类删除调用共用 `deleteScheduleById` 的 notFound 语义。
- L1重构：`deleteRoutine` 删除前先读目标、先删 native schedule 并以 `{deleted, notFound}` 判定成败，失败抛出而非吞掉；`routines.json` 仅在 native 删除确认后移除。

## 修复关联
- 改动：`src/host/schedule-helpers.ts` 的 `deleteScheduleById` 返回 `{deleted, notFound}`；`src/host/routine-coordinator.ts` 的 `deleteRoutine` 先读目标、先删 native schedule，异常或未确认删除抛 409 `CabinetDomainError` 且保留记录，`schedule_not_found` 幂等成功后移除 `routines.json` 记录。
- 红：`pnpm exec tsx checks/test/run.ts tests/host/coordinator-failure-matrix.spec.ts` → 新增 BUG-1101 用例失败（`deleteRoutine` resolved true 而非拒绝）。
- 绿：同命令 → 19 passed，含 `deleteRoutine keeps the routine when native schedule delete fails and treats schedule_not_found as idempotent success (BUG-1101)`；`tests/host/routine-schedule-invariants.spec.ts` 3 passed。
- 兄弟面：既有 `deleteRoutine` 并发 create 保留测试与 schedule 替换回滚测试保持绿；`syncRoutineSchedules` / `seat-lifecycle` 只读取 `deleted`，新 `notFound` 字段向后兼容。
