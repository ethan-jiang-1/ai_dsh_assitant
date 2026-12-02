---
status: 已修
severity: P1
opened: 2026-12-02
---

# BUG-138：6 步会话轮转与工作台搬家在步骤 1–3 失败时零回滚泄漏置顶孤儿会话与重复日程，且搬家重试盲覆盖并发轮转会话

> 严重级别：P1（状态一致性与定时任务双倍触发风险）｜发现：2026-12-02（RE-03 探索式测试 E2 故障注入探针确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
[data-model.md](../../docs/contracts/data-model.md) §三定义 6 步幂等轮转与换目录协议必须保证「若最终失败则回滚新会话日程与孤儿会话，绝不误删旧会话日程」。实测故障注入表明 `executeSeatRotation` 与 `executeDeskRelocation` 仅保护了 Step 4 提交失败，在 Steps 1–3 任一步失败、搬家与轮转并发、或 Step 5 单条旧日程删除报错时，均会泄漏未归档置顶孤儿会话、双倍存活的定时任务或中断旧会话归档。

## 现象与现场证据

运行 `node --import tsx runtime/tmp/explore/e2-routes-concurrency/probe-01-rotation-rollback.ts` 实测结果：

1. **`executeSeatRotation` 在 Step 3（第 2 条 `createSchedule`）抛错**：`manifest.chief.currentSessionId` 仍为 `old-chief`，但 `new-s1` 保持 `pinned: true, archived: false`，已拷贝的第 1 条日程 `new-sch-1` 留在 `new-s1` 上与 `old-chief` 的 `[sch-c1, sch-c2]` 同时存活。
2. **`executeSeatRotation` 在 Step 2（`pinSession`）抛错**：新建会话 `new-s1` 未被归档（`archived: false`），永久泄漏在工作区中。
3. **`executeDeskRelocation` 在第 2 个席位 `createSession` 抛错**：第 1 个席位已暂存的 `new-s1`（`pinned: true, archived: false`）及其 2 条已复制日程 `[new-sch-1, new-sch-2]` 全部未回滚，与旧会话 `[sch-c1, sch-c2]` 双重触发。
4. **`executeDeskRelocation` 与并发 `rotateSeat` 竞态**：`RevisionConflictError` 重试未检查 `seat.currentSessionId === item.oldSessionId`，静默覆盖并发提交的 `concurrent-chief-sid`，仅归档了过期的 `old-chief`，将 `concurrent-chief-sid` 及其活跃日程 `sch-concurrent` 永久泄漏为孤儿。
5. **`executeDeskRelocation` 在 Step 5 单条 `deleteSchedule` 抛错**：清单已不可逆提交至 `/tmp/desk-new`，但函数直接中止，导致 `old-chief` 与 `old-finance` 均未归档且残留旧日程 `[sch-c1, sch-c2]`、`[sch-f1]`，同时向调用方抛错（与已落盘状态分裂）。

## 根因（读码确认）

1. [rotation.ts:163-185](../../packages/cabinet-core/src/roster/rotation.ts#L163-L185)：`executeSeatRotation` 仅在 Step 4（[rotation.ts:221-230](../../packages/cabinet-core/src/roster/rotation.ts#L221-L230)）执行回滚，Steps 1–3（`renameSession`/`pinSession`/`listSchedules`/`createSchedule`）完全无 `try/catch` 回滚保护。
2. [rotation.ts:297-336](../../packages/cabinet-core/src/roster/rotation.ts#L297-L336)：`executeDeskRelocation` 遍历所有活跃席位暂存新会话与日程的循环无任何 `try/catch` 回滚，中途任意席位抛错即泄漏此前所有已暂存席位的会话与日程。
3. [rotation.ts:343-361](../../packages/cabinet-core/src/roster/rotation.ts#L343-L361)：`executeDeskRelocation` 的 `RevisionConflictError` 重试循环未像 [rotation.ts:198](../../packages/cabinet-core/src/roster/rotation.ts#L198) 那样校验 `seat.currentSessionId === item.oldSessionId`；同时 [roster-bridge.ts:1593-1597](../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1593-L1597) 与 [roster-bridge.ts:1686-1695](../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1686-L1695) 中 `rotateSeat` 与 `relocateDeskDir` 未互斥。
4. [rotation.ts:233-244](../../packages/cabinet-core/src/roster/rotation.ts#L233-L244) 与 [rotation.ts:376-395](../../packages/cabinet-core/src/roster/rotation.ts#L376-L395)：Step 5 `deleteSchedule` 无逐条容错保护，清单已提交后单条删除失败直接中断其余旧日程删除与旧会话归档。

## 复现

1. 在仓库根目录执行 `node --import tsx runtime/tmp/explore/e2-routes-concurrency/probe-01-rotation-rollback.ts`。
2. 观察 Test 1–3：失败后 `new-s1` 仍为 `archived: false, pinned: true`，且 `new-sch-1` 与旧会话日程并存。
3. 观察 Test 4–5：并发轮转会话 `concurrent-chief-sid` 泄漏且保留活跃日程；Step 5 抛错后 `manifest.deskDir` 已切到 `/tmp/desk-new` 但旧会话均未归档。

## 修复方案（选定）

- **方案 A（推荐：统一 `rollbackStaged()` + 互斥锁 + Step 5/6 best-effort 清理）**：将 `executeSeatRotation` 与 `executeDeskRelocation` 的 Steps 1–3 纳入 `try/catch`，按已创建记录倒序删除新建日程并归档/取消置顶孤儿会话；在 `executeDeskRelocation` 重试循环中校验每个席位 `currentSessionId === item.oldSessionId`（不匹配则中止并全量回滚），并在 `roster-bridge.ts` 中令 `rotateSeat` 与 `relocateDeskDir` 共享互斥守卫；Step 5–6 在清单提交后对每条旧日程/旧会话做逐条 `try/catch` 尽力清理并汇总告警，不因单条删除失败中断归档。代价：需在 `RotationPorts` 可选补 `unpinSession` 并增补各步故障注入单测。
- **方案 B（最小接口改动）**：保持 `RotationPorts` 不变，仅给 Steps 1–3 补齐 `deleteSchedule` + `archiveSession` 回滚，并为 `executeDeskRelocation` 重试增加 `currentSessionId` 一致性校验与 `roster-bridge.ts` 互斥。代价：若宿主 `archiveSession` 不自动取消置顶，仍可能残留置顶孤儿；Step 5 失败仍会中断清理。

## 修好定义

1. 轮转步骤 1–3 任一步失败：删除已建的新日程、归档新会话，不提交清单，旧会话与旧日程原样保留。
2. 搬家过程中任一席位失败：回滚此前所有已暂存的新会话与新日程，不提交清单。
3. 搬家重试遇到「该席位已被并发轮转」（`currentSessionId` 与暂存时不一致）时中止并报错，不盲写旧快照。
4. 旧日程删除逐条容错：一条失败不阻断其余删除与旧会话归档。
5. `rotateSeat` 与 `relocateDeskDir` 互斥，任一进行中拒绝另一操作并给出可读原因。
6. 测试：`tests/core/bug-138-rotation-rollback.spec.ts` 覆盖以上 1–4。

## 验收证据

- 代码：`rotation.ts` 的步骤 1–3 包进 `try/catch`（失败即删新建日程 + 归档新会话）；搬家暂存循环同样回滚；重试前校验席位 `currentSessionId` 仍等于暂存时的旧值；两处旧日程删除逐条容错后仍归档。`roster-bridge.ts` 增加 `rotateSeat`/`relocateDeskDir` 互斥。
- 单测：`tests/core/bug-138-rotation-rollback.spec.ts`（rename 失败归档孤儿；schedule 复制失败回滚；脏日程不阻断清理；搬家第二席失败回滚首席；并发轮转被拒）。
