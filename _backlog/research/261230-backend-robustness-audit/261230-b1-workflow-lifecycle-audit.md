---
topic: 边界 1 审计：事项生命周期、并行子代理派单、席位轮转/搬家与 HMR
intent: 用真实与对抗用户故事核查工作流与并发协调层，沉淀带源码行号的缺陷证据与 L1 重构方向
---

# 边界 1 审计报告：事项、派单、席位生命周期与工作台搬家

> 审计范围：`packages/dsh-smart-assistant/src/host/{matter-coordinator,dispatch-coordinator,dispatch-settlement,seat-lifecycle,roster-bridge,roster-shared,serial-queue}.ts`、`src/host/tools/open-matter-tool.ts`、`src/host/routes/{workflow-routes,state-and-seat}.ts`、`src/core/roster/{matter-state-kernel,dispatch-state-kernel,seat-state-kernel,matters,dispatches,rotation,store}.ts` 及只读 `vendor/dsh/packages/subagent/subagent/src/manager.ts`。

## P0 缺陷

### B1-P0-1 · 旧根会话 `cabinet_ask(wait: true)` 在同专席有第二单排队时自锁 90s 并永久泄漏
- **错误类**：M7 / M9
- **位置**：`src/host/dispatch-coordinator.ts:1617-1638`（`waitForSessionTurn` / `hasOtherOpenDispatch`）、`1376-1476`（`createDispatchTool` 旧根会话分支）
- **用户故事与触发路径**：
  1. 无 `ctx.subagents` 的旧根会话模式下，Matter 1 调 `cabinet_ask({ to: 'finance', wait: true })` 建立 `D1`（`running`，`activeDispatchBySession.set(targetSid, D1)`）。
  2. `D1` 运行期间，Matter 2 调 `cabinet_ask({ to: 'finance', wait: false|true })` 建立 `D2`（`queued`）并调用 `targetAgent.followup(msg2)`（`1387-1404`）。
  3. `D1` 完成回合发出 `assistant/message` 与 `turn/end`。
  4. `D1` 的监听器调 `hasOtherOpenDispatch()`（`1617-1630`），扫全表发现 `D2` 为 `queued|running|waiting_approval`，**哪怕 `activeDispatchBySession.get(targetSid) === D1` 仍返回 `true`**。
  5. 第 `1638` 行直接 `return` 丢弃 `D1` 自身的事件；`D1` 不在 `asyncDispatchIds` 中，`handleAsyncTurnEnd` 也不会接手。
  6. `D1` 挂满 90s 后退入 `asyncDispatchIds`（`1462`），但再无 `turn/end` 能结算它，永久卡在 `running` 并钉死 Matter 1 为 `active`；两单同时 `wait: true` 则相互死锁。
- **L1 方向**：监听器归属判定改为只认 `activeDispatchBySession.get(targetSid) === dispatchId`（队列中未启动的其他记录不应屏蔽当前执行者），并核对退入异步时是否已错过终态事件。

### B1-P0-2 · `relocateDeskDir` 缺跨协调器互斥且删除含归档事项的旧 workspace，导致在办/重开事项被永久困死在 `oldDeskDir`
- **错误类**：M7 / M9
- **位置**：`src/host/seat-lifecycle.ts:969-1013`（`runRelocateDeskDir`）、`730-736`（`pruneStaleCabinetWorkspaces`）、`642-703`（`runEnsureSeatSession`）；`src/core/roster/rotation.ts:412-545`（`executeDeskRelocation`）；`src/host/matter-coordinator.ts:1007-1202, 1308-1337`；`src/host/host-fs-gateway.ts:62`
- **用户故事与触发路径**：
  - **路径 A（搬家途中并发 `openMatter` / `reopenMatter`）**：搬家前检查完 `liveMatters.length === 0`（`969`）后未持有 `'matters:all'` 或 `'manifest:all'`；在 `migrateDeskContents` 与 Phase 0 巩固（最长 8s）期间，`openMatter`/`reopenMatter` 仍用旧 `host.deskDir` 创建/恢复事项；搬家提交后新事项不可变 `header.cwd` 永久留在旧目录，`verify_deliverable` 报错 `Workspace outside allowed desk/authorized roots`，日常相对写盘反复弹授权。
  - **路径 B（搬家后重开 30 天内归档事项）**：`M1` 已归档 → 搬家通过 → `pruneStaleCabinetWorkspaces`（`731`）判定旧 workspace 内全为归档会话而直接 `wsReg.delete(oldWs.id)`。之后用户恢复或主理人续接 `M1`，DSH unarchive 仅移出 `archivedSessionIds`，导致 `M1` 在无 workspace 且 `sessionCwd = oldDeskDir` 下复活，同样撞围栏。
  - **路径 C（搬家途中并发懒唤醒 `ensureSeatSession`）**：懒席位 `ops` 不在 `executeDeskRelocation` 的 `activeSeats` 中；期间调用 `ensureSeatSession('ops')` 不查 `relocateInFlight`、不锁 `'manifest:all'`，把 `ops` 建在 `oldDeskDir`。搬家完成时内存 `sessionCwd` 被误覆写为 `/new/desk`，重启后又回退到 `oldDeskDir`。
- **L1 方向**：引入显式搬家租约/跨面门禁（搬家期间拒绝 `openMatter`/`reopenMatter`/`ensureSeatSession`），`pruneStaleCabinetWorkspaces` 保留仍被可重开归档事项引用的 workspace（或明确禁止搬家后原地重开并给出迁档/新建路径）。

### B1-P0-3 · `isSeatBusy` 与 `finalizeSeatUpdate` 忽略活跃子代理派单，可在子代理执行中途停用席位或热改安全边界
- **错误类**：M7 / M8
- **位置**：`src/host/seat-lifecycle.ts:224-228`（`isSeatBusy`）、`979-985`（`runRelocateDeskDir`）；`src/core/roster/seat-state-kernel.ts:618, 681, 722`（`buildUpdatedSeatFields`、`finalizeSeatUpdate`、`planToggleSeatDisabledTransaction`）
- **用户故事与触发路径**：
  1. 默认 V5 模式下专席是懒席位（`currentSessionId === undefined`），实际任务跑在子代理 `childSessionId` 里。
  2. `finance` 正在 Matter（或 `primary-topic`）内执行 `cabinet_ask` 子代理任务。
  3. 用户停用 `finance` 或调整其 `preset`/`clearance`/`authorizedDirs`/`capabilities`/`knowledge`：
     - `isSeatBusy('finance')` 只查 `seat.currentSessionId`，返回 `{ busy: false }`。
     - `finalizeSeatUpdate`（`681`）显式写死 `existing.currentSessionId !== undefined && isSeatBusy`，彻底放过懒席位。
     - `buildUpdatedSeatFields`（`618`）同理绕过 `rotation_required`。
  4. 结果：停用后已运行子代理既未中断、`checkHardGuardSync` 也不拦 `disabled` 席位，继续执行工具写盘；改密级/权限则直接在运行中换掉安全边界。`runRelocateDeskDir`（`979-985`）也漏检 `primary-topic` 会话及其派出的在途子代理。
- **L1 方向**：以 `dispatch-coordinator` 中归属 `toSeatId` 的活跃派单（`queued|running|waiting_approval`）∪ `currentSessionId` 忙碌态作为「席位忙碌」的唯一定义；并在 `checkHardGuardSync` 或停用流程中决定对停用席位在途子代理是拒绝停用还是立即中断。

## P1 缺陷

### B1-P1-1 · DSH 0.3.0 下 `SubagentManager.finishDisposal` 让同事项同专席 `sendMessage` 续聊变成死分支，且并发 spawn 会写坏签名/回滚
- **错误类**：M7 / M9
- **位置**：`src/host/dispatch-coordinator.ts:274-276, 900-927, 1065-1074, 1291-1300`；`src/host/roster-bridge.ts:343-352`；上游 `vendor/dsh/packages/subagent/subagent/src/manager.ts:582, 1050, 1188-1315, 1370-1404`
- **触发路径**：
  1. DSH 0.3.0 的 `watchLocalSettlement` → `finishDisposal`（`1277`）**先** `await activation.handle.dispose()` 销毁子代理并触发 `agent/disposed`（`roster-bridge.ts:351` 立即删除 `specialistChildSignatures.delete(childSid1)`），**再**在 `1315` 行 resolve `activation.result`。
  2. 因此 `existingChildAgent !== undefined && !activeDispatchBySession.has(existingChildId) && specialistChildSignatures.get(existingChildId) === targetChildSig`（`922-926`）在真实 DSH 0.3.0 上窗口为零，每次 `cabinet_ask` 都重新派生空白子代理，丢失同事项专席上下文。
  3. 并发同专席派单时，第 2 次在 `startActivation` 前就删掉了 `prevBoundChild` 的签名且失败不恢复；若两者都在 `resolveSupportedEffortForModel` 前读到 `undefined`，第 2 次失败回滚会直接抹掉第 1 次已绑定的活子代理。
- **L1 方向**：注：上游 `deliverToMember`（`manager.ts:1370`）支持对已落盘子会话 `restoreTarget` → `agents.resume`，或改由宿主把 `specialistChildSignatures` 随子会话持久化（或在 `cabinet_ask` 层按事项单专席串行/显式传续聊摘要）——需与主人拍板要「真恢复历史子会话」还是「诚实声明单次隔离 + 显式续接上下文」。

### B1-P1-2 · `rotateSeat` 在 `'manifest:all'` 外运行且 Step 4 不重校验 `disabled` 与 `preset`
- **错误类**：M7
- **位置**：`src/host/seat-lifecycle.ts:385-445, 848-913`；`src/core/roster/rotation.ts:296-330`；`src/core/roster/seat-state-kernel.ts:766-785`；`src/host/routes/state-and-seat.ts:46-57`
- **触发路径**：
  - **路径 A**：`rotateSeat('finance')` 进行中并发 `toggleSeatDisabled('finance')`（未检查 `rotatingSeats`）→ 停用成功 → 轮转 Step 4 只查 `currentSessionId === oldSessionId` 未查 `disabled`，把新活会话与迁移日程挂到已停用席位。
  - **路径 B**：`rotateSeat('finance')` 按旧 `cabinet-sealed` 建新会话期间，并发 `updateSeat` 把 manifest 改为 `cabinet-external`；轮转提交后 `updateSeat` 的回滚 `restoreSeatSpec` 因 `session_rebound` 拒回滚，造成 manifest=`cabinet-external` 而活会话=`cabinet-sealed` 的分裂。

### B1-P1-3 · `wait: true` 派单途中归档事项，会把 `'interrupted'` 覆写为 `'error'`/`'waiting_approval'` 并泄漏跟踪 Set
- **错误类**：M7 / M9
- **位置**：`src/host/dispatch-coordinator.ts:993-1006, 1182-1210, 1461-1500`
- **触发路径**：`closeAndArchiveMatter` 将记录标为 `interrupted` 并移出跟踪集合。随后若 `exec.signal` 先 abort，`onBeforeResolve` 无条件把已中断 `dispatchId` 重新加回 `subagentActivationDispatchIds`/`asyncDispatchIds`（因 `settleDispatchInKernel` 对 `interrupted` 直接跳过清理，永久泄漏）；若 `activation.result` 先返回 `aborted`，第 `1202` 行漏判 `cur.status !== 'interrupted'` 将其覆写为 `'error'`；`recordErroredDispatch`/`recordWaitingQuestionDispatch` 完全无终态守卫。

### B1-P1-4 · HMR 卸载时 `syncDispatchTools()` 缺 `disposed` 守卫泄漏僵尸工具与监听器，且多项席位异步操作未被 `drainWrites()` 等待
- **错误类**：M9
- **位置**：`src/host/roster-bridge.ts:353-365, 874-903`；`src/host/seat-lifecycle.ts:207-210, 502-586, 633-703, 848-1015`
- **触发路径**：`cabinet-roster` 卸载时**先**清理工具与监听器 disposer，**再** `await drainWrites()`。drain 期间正在收尾的 `openMatter` 或席位写操作调用 `syncDispatchTools()`，在已死的 `CabinetRosterService` 实例上重新注册工具与 `agent/request` 监听器且永不释放。另外 `reconcileSeats`/`rotateSeat`/`relocateDeskDir`/`ensureSeatSession` 未纳入 `writeQueue`/`trackDiskWrite`，HMR 新旧实例可能并发撞 `cabinet.yaml`。

### B1-P1-5 · `RoutineCoordinator.runSyncRoutineSchedulesLocked` 只遍历当前 `currentSessionId`，删席/换会话会永久遗留孤儿日程并抹除 `scheduleId`
- **错误类**：M8 / M9
- **位置**：`src/host/routine-coordinator.ts:288-293, 488-537`
- **触发路径**：删席、停席清理失败后轮转/搬家、或外部归档导致 `reconcileSeats` 清空 `currentSessionId` 后，`existingBySession` 丢弃了所有不在当前 `manifest.seats[].currentSessionId` 中的活日程。清理循环误以为旧日程已删并抹掉 `routines.json` 的 `scheduleId`，修剪循环也跳过它，导致孤儿日程在 `ctx.schedule` 中永久触发（场景 c 还会给新会话再建一份重复日程）。（与 B4-F5 互证）

### B1-P1-6 · `DispatchCoordinator.persistDispatches()` 遇单次 CAS 冲突永久卡死（`rehydrateDispatches()` 为死代码）；`CabinetHostService.getManifest()` 同类卡死
- **错误类**：M4 / M7
- **位置**：`src/host/dispatch-coordinator.ts:213-238, 395-421`；`src/host/service.ts:340-366`；`src/core/roster/store.ts:471-505`
- **触发路径**：外部改动 `dispatches.json` 后 `lastDiskSha256` 失配，`persistDispatches` 不重载重试，后续派单静默丢写、取消返回 409 直至重启；`rehydrateDispatches` 全仓零调用者。`cabinet.yaml` 若被人工改版号，所有 4 次重试都读旧内存快照并永久失败（若未改版号则被静默覆盖）。

## P2 缺陷

1. **B1-P2-1**：`createDispatchWaitHandle` 与旧根会话异步路径（`dispatch-coordinator.ts:1315, 1353, 1585-1587`）未检查 `signal.aborted` 已置位场景，挂监听器前若已 abort 会白等 90s。
2. **B1-P2-2**：`continueMatter` / `forwardMatterUpdate`（`matter-coordinator.ts:1174-1252`）未检查 `input.signal?.aborted`，恢复归档后若 `resolveAgent`/`followup` 抛错不回滚也不清 `pendingMatterTurnSids`，且第 `1245` 行漏将 `'turned'`/`'pending_confirm'` 切回 `'active'`。
3. **B1-P2-3**：事项状态机不一致——`computeMatterTurnEnd`/`computeMatterSyncFromDispatch`（`matter-state-kernel.ts:276-374`）缺 `preAnswerDraftSuppressed` 导致在 `'pending_confirm'` 与 `'turned'` 间震荡；`markMatterPendingQuestion`（`matter-coordinator.ts:929`）写死 `status: 'turned'` 会覆盖 `'waiting_approval'`/`'running'`。
4. **B1-P2-4**：`maxConsecutiveWakes` 在 `user-question-reply` 恢复时未重置（`roster-bridge.ts:207-222`），而宿主注入的 `source: { kind: 'user' }` 会误重置并立刻 `flushSettlements` 且不清旧 debounce timer；`migrateDeskContents` 在搬家执行前落盘导致重试时把旧失败副本计为冲突跳过（`seat-lifecycle.ts:988`、`host-fs-gateway.ts:1126`）。
5. **B1-P2-5**：`attributeScheduleDelivery`（`routine-coordinator.ts:174-180`）在 `session/event` 中缺 `try/catch`，`routines.json` 损坏会抛未捕获异常；`runRoutineNow`（`916-926`）先落盘 `'running'` 再登记 `pendingRoutineRunsBySession`，微任务窗口会被 `recoverStaleRunningRoutines` 误杀为 `'error'`。

## 已加固良好（须保留）

- `KeyedSerialQueue`（`serial-queue.ts`）异常隔离与无环锁序。
- 同轮多事项 `turnSiblings` 防误拦与新事项失败清理（`matter-coordinator.ts:1098-1166`）。
- 启动中断恢复 `markInterruptedDispatchesOnBoot` 与损坏 `dispatches.json` 拒绝覆写。
- 原生归档/取消归档快切防逆转（`requireWorkspaceArchived`）与客户端按 `updatedAt`/`lastSeenAt` 幂等合并。
- `createSeat`/`cloneSeat` 预校验、快照与回滚（`seat-lifecycle.ts:255-315`）。
- `validateDeskDir` 与 `migrateDeskContents` `lstatSync` 防软链逃逸。
- `inbox-watcher` 的 `tryClaimInboxArrival` 互斥防双发。
- `installPresetSelectGuard` 的属性描述符卸载复原。
