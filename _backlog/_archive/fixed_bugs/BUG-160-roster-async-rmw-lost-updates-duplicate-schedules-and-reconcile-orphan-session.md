---
status: 已修
severity: P1
opened: 2026-12-02
---

# BUG-160：`CabinetRosterService` 多处跨 `await` 读改写缺少并发串行化与重读，致重复原生定时任务、丢开关状态、复活已答复待决项、归档丢交付物与启动泄漏置顶孤儿会话

> 严重级别：P1（多入口并发操作数据丢失与重复定时触发）｜发现：2026-12-02（RE-03 探索式测试 E2 并发探针确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
在 Web 界面多按钮快速操作、多标签页或后台巩固与前台操作并发时，`CabinetRosterService` 有五处读-等-写（read-await-write）路径在 `await` 后直接拿过期内存快照整文件覆盖磁盘或未回滚新建会话，实测全部稳定触发丢更新、重复定时任务或孤儿会话。

## 现象与现场证据

运行 `node --import tsx runtime/tmp/explore/e2-routes-concurrency/probe-03-reconcile-and-concurrency.ts`（CASE 3G–3J）与 `probe-03b-routine-sync-race.ts`（CASE 3F-real）实测输出：

1. **并发 `toggleRoutine` 产生重复原生定时任务（CASE 3F-real）**：并发开启 `morning-brief` 与 `evening-wrap`，实际创建 **3 条**原生 schedule：`['sch-2:[Routine] Morning Brief', 'sch-3:[Routine] Morning Brief', 'sch-4:[Routine] Evening Wrap']`，`routines.json` 只记 `sch-3`，`sch-2` 成为永久失联重复任务。
2. **并发 `runRoutineNow` + `toggleRoutine` 丢失开关修改（CASE 3G）**：`toggleRoutine(r-other, false)` 已落盘 `false`，待并发 `runRoutineNow(r-manual)` 完成后将磁盘 `r-other.enabled` 覆写回 **`true`**。
3. **并发 `answerMatterPendingItems` 复活已答复项（CASE 3H）**：连续答复 `pi-1` 与 `pi-2`，两条 `followup` 均已发给专席，但最终 `matters.json` 仍残留 `[{ id: 'pi-1', label: 'Decision 1' }]`。
4. **`closeAndArchiveMatter` 覆盖结案沉淀期新交付物（CASE 3I）**：等待最长 8s 的 `consolidateSessionNow` 期间派单写入的 `deliverableDirs` 与 `summary` 在归档提交时被清空为 `[]` 与 `undefined`。
5. **`reconcileSeats()` 遇并发清单修改泄漏置顶孤儿会话（CASE 3J）**：`commitManifest` 抛 `RevisionConflictError` 后，已创建并置顶的新会话 `sess-1`（`Pinned: ['sess-1'], Archived: []`）从未回收，而清单中主理人 `currentSessionId` 仍为 `undefined`。

## 根因（读码确认）

1. [roster-bridge.ts:1268-1345](../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1268-L1345)：`syncRoutineSchedules()` 无单飞/尾随队列保护，并发调用均读到空 schedule 列表并各自 `create()`，末尾拿旧 `routines` 数组整文件写回。
2. [roster-bridge.ts:1371-1429](../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1371-L1429)：`runRoutineNow()` 在 `await` 前读取 `list`，`await` 后直接写回旧 `list`。
3. [roster-bridge.ts:600-631](../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L600-L631)：`answerMatterPendingItems()` 在 `await resolveAgent` 后用旧 `matter` 快照提交。
4. [roster-bridge.ts:1926-1944](../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1926-L1944)：`closeAndArchiveMatter()` 在 `await consolidateSessionNow` 后用旧 `current` 快照提交。
5. [roster-bridge.ts:1196-1243](../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1196-L1243)：`runReconcileSeats()` 缺少类似 `ensureSeatSession()`（第 1483–1506 行）的乐观锁重试与失败归档回收。

## 复现

1. 执行 `node --import tsx runtime/tmp/explore/e2-routes-concurrency/probe-03-reconcile-and-concurrency.ts` 观察 CASE 3G–3J。
2. 执行 `node --import tsx runtime/tmp/explore/e2-routes-concurrency/probe-03b-routine-sync-race.ts` 观察 CASE 3F-real 创建 3 条原生 schedule（含 2 条重复 `[Routine] Morning Brief`）。

## 修复方案（选定）

- **方案 A（推荐：写前同步重读字段级 patch + `syncRoutineSchedules` 单飞尾随队列 + `runReconcileSeats` 重试回收）**：在 `runRoutineNow`、`answerMatterPendingItems`、`closeAndArchiveMatter` 所有 `await` 结束后的同步段内重新读取最新记录并仅合并本操作改动的字段；为 `syncRoutineSchedules` 加单飞 + `dirty` 尾随重跑机制并在关闭时清理全部同名重复 schedule；为 `runReconcileSeats` 补齐乐观锁重读重试及失败取消置顶/归档回收。代价：需在 `tests/host/` 增补 5 条异步交错回归单测。
- **方案 B（粗粒度 Promise 队列串行锁）**：为 routines/matters/manifest 操作建全局异步互斥链。缺点：若锁覆盖长达 8s 的 `consolidateSessionNow` 或 `resolveAgent`，会阻塞不相关并发操作。

## 修好定义

1. `syncRoutineSchedules` 单飞 + 一次尾随重跑；两次并发只创建一份原生日程。
2. 日程投影只合并本次拥有的 `scheduleId` 字段，不覆盖并发写入的 `lastRunAt`/`enabled`。
3. `runRoutineNow` 的两次写回改为「按 id 合并进最新文件」。
4. `answerMatterPendingItems` / `closeAndArchiveMatter` 在 `await` 之后重新取当前记录再提交。
5. `runReconcileSeats` 的清单提交用乐观重试（最多 4 次），不拿过期快照覆盖并发席位修改。
6. 测试：并发两次 sync 只 `create` 一次且 `routines.json` 只有一个 `scheduleId`。

## 验收证据

- 代码：`syncRoutineSchedules` 拆为单飞包装 + `runSyncRoutineSchedules`，尾随重跑一次；写回只合并 `scheduleId`；`runRoutineNow` 两次写回改走 `commitRoutineFields`（读最新后按 id 合并）；`answerMatterPendingItems` 与 `closeAndArchiveMatter` 在 `await` 后重取快照；`runReconcileSeats` 的清单提交改为基于最新 revision 的乐观重试。
- 单测：`tests/host/matter-reconcile-and-routine-rmw.spec.ts` 并发两次 `syncRoutineSchedules()` → 原生 `create` 仅 1 次、`routines.json` 只有一个 `scheduleId`（尾随重跑在真实 list 语义下收敛）。
