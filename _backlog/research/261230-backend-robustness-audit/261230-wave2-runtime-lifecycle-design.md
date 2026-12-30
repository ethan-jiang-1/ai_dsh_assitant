---
topic: Wave 2 敲打方案（T3 + T4 + T6）：搬家/轮转/停用互斥、DSH 0.3.0 子代理续聊与生命周期收口
intent: 基于源码与 vendor/dsh 上游语义，给出 Track A 运行态骨架的 L1 重构方案、防死锁锁序设计与待主人确认分叉点
---

# Wave 2 敲打定论：运行态生命周期、并发锁序与 DSH 0.3.0 续聊（已拍板）

> 状态：设计已拍板（F1=A 透明迁新、F2=A 接通上游冷恢复 `sendMessage`）｜ 覆盖：T3（`B1-P0-2`、`B1-P0-3`、`B1-P1-2`、`B1-P2-4`）+ T4（`B1-P0-1`、`B1-P1-1`）+ T6（`B1-P1-3`、`B1-P1-4`、`B1-P1-6`、`B1-P2-1`–`B1-P2-3`、`B1-P2-5`）｜ 依据：[B1 工作流与生命周期审计](261230-b1-workflow-lifecycle-audit.md)

## 一、实查 `vendor/dsh` 确认的两条上游铁事实（`dsh-v0.3.0-rc.4` 只读）

1. **`WorkspaceRegistry` 按不可变 `header.cwd` 过滤归属**（`vendor/dsh/packages/workspace/workspace/src/entity.ts:110-111`）：
   - `ws.sessionIds` 实时执行 `candidateMatches(id, this.record.path)`；单靠 `workingDirectory.set` 无法把旧 `header.cwd` 的会话真正迁入新 workspace，一旦删除旧 workspace，被恢复的归档会话就会成为无归属孤儿。
2. **`SubagentManager` 销毁在前，但原生支持冷恢复 `sendMessage`**（`vendor/dsh/packages/subagent/subagent/src/manager.ts:1277-1315, 1387-1560`）：
   - `finishDisposal` 在 `1277` 行先 `await activation.handle.dispose()`（触发 `agent/disposed`，清空我们内存中的 `specialistChildSignatures`），再在 `1315` 行 resolve `activation.result`，因此当前 `existingChildAgent !== undefined` 判定在真实 DSH 0.3.0 上命中率为 `0%`。
   - **但** `deliverToMember`（`1387-1390`）在 `this.resident.get(childId)` 缺失时，会原生调用 `restoreTarget(root, childId, signal)`（即 `agents.resume`）→ `submitMaterialized` 冷恢复历史子会话！

## 二、T3 · 跨协调器无环锁序、搬家归档事项与单一 `isSeatBusy`

### 2.1 无环锁序与 `*Locked` 拆分（避开 `updateSeat → rotateSeat` 自死锁陷阱）
实读 `src/host/seat-lifecycle.ts` 发现：`updateSeat` 已持有 `'manifest:all'`，期间又调了 `syncSeatPresetOrRotate` → `rotateSeat`；`createSeat`/`cloneSeat`/`updateSeat` 又调了 `reconcileSeats`。如果直接把 `rotateSeat`/`reconcileSeats` 外壳再套一层 `'manifest:all'` 会立刻自死锁。

- **L1 方案**：
  1. **严格拆分为公共入口与 `*Locked` 内部方法**：公共 `rotateSeat` / `reconcileSeats` / `ensureSeatSession` / `relocateDeskDir` 统一经 `host.writeQueue.run('manifest:all', ...)` 进入；已持锁的 `updateSeat`/`createSeat`/`cloneSeat` 只调 `*Locked` 版本。
  2. **全局无环锁序**：`matters:archive-sync` → `manifest:all` → `matters:all` → `brain:all` / `routines:sync` → `routines:all`（逐条核对无反向嵌套边）。
  3. **`relocateDeskDir` 封闭竞态（封堵 `B1-P0-2` 路径 A/C）**：`runRelocateDeskDir` 持有 `'manifest:all'` → `'matters:all'` 并立起同步 `relocateInFlight` 闸门；`openMatter`、`reopenMatter`、`ensureSeatSession` 入口统一拒絶搬家期间的写入（返回明确中文 409）。
  4. **`executeSeatRotation` Step 4 校验收紧（封堵 `B1-P1-2`）**：提交前同时断言 `currentSeat.currentSessionId === oldSessionId && currentSeat.disabled !== true && currentSeat.preset === seat.preset`，防止并发停用或改档造成的分裂提交。
  5. **`migrateDeskContents` 延后 / 幂等化（封堵 `B1-P2-4` 搬家半程失败）**：先通过全部前置检查与 Phase 0 巩固，搬家失败时不留残片阻挡重试（或在临时暂存/按 mtime+hash 区分旧失败副本与用户新文件）。

### 2.2 搬家后重开归档事项（`B1-P0-2` 路径 B · **分叉点 F1**）
- **背景**：`pruneStaleCabinetWorkspaces` 清理旧 workspace 后，30 天内恢复的旧事项因 `header.cwd` 仍指 `oldDeskDir`，会撞上 `verify_deliverable` 围栏与静默写盘授权边界。
- **前提**：在 `MatterRecord` 增记可选 `deskDir?: string`（新建写入 `host.deskDir`，存量缺省按当前搬家前 `oldDeskDir` 回填）。
- **Owner 推荐选项 A（透明迁新）**：保持 `pruneStaleCabinetWorkspaces` 清掉旧 workspace（左栏不留两个同名「私人幕僚台」）；当 `reopenMatter` / `continueMatter` 命中 `matter.deskDir !== host.deskDir` 时，在新 `host.deskDir` workspace 创建新专事会话，迁移标题、已搬运的 `deliverableDirs` 与归档摘要上下文，更新 `matter.sessionId`（保留旧 `sessionId` 于历史字段供 `session_recall` 检索）。
- **备选方案 B（保守拒绝）**：搬家后拒绝原地重开旧事项，明确提示「旧工作台已迁移，请以新事项续接并附摘要」。

### 2.3 `isSeatBusy` 单一定义（封堵 `B1-P0-3`）
- **单一定义**：`isSeatBusy(seatId)` = `(seat.currentSessionId !== undefined && isAgentBusy(seat.currentSessionId).busy)` **OR** `dispatches.hasOpenDispatchForSeat(seatId)`（覆盖 `queued | running | waiting_approval`）。
- **移除绕过口**：删掉 `src/core/roster/seat-state-kernel.ts:681` 的 `existing.currentSessionId !== undefined &&` 与 `618` 行的同类前置，让懒席位在子代理执行途中同样受 `seat_busy` 与 `rotation_required` 约束。
- **搬家全覆盖**：`runRelocateDeskDir` 除 `liveMatters` 与 `manifest.seats[].currentSessionId` 外，同步检查活跃 `primary-topic` 会话与任意在途派单子代理。
- **纵深防御**：`guard.ts` 若检测到 `ctx.seat.disabled === true`，直接同步硬拒一切工具调用。

## 三、T4 · DSH 0.3.0 子代理真续聊、并发回滚与旧根会话 `wait: true` 死锁

### 3.1 同事项同专席续聊策略（`B1-P1-1` · **分叉点 F2**）
- **Owner 推荐选项 A（接通上游原生冷恢复 `sendMessage`）**：
  1. 在 `MatterRecord`（`matters.json`）与 `specialistChildren` 同层持久化 `specialistChildSignatures?: Record<string, string>`（以 `childSessionId` 为键），不再在 `agent/disposed` 时删掉签名；仅在签名失配、事项归档或被新子代理替代提交时清理。
  2. 移除 `dispatch-coordinator.ts:922` 的死条件 `existingChildAgent !== undefined`，只要 `!activeDispatchBySession.has(existingChildId)` 且持久化签名与当前 `targetChildSig` 全等（100% 保留 BUG-889 防降级/撤销不变量），即调 `subagents.sendMessage(agent, SessionId(existingChildId), ...)` 走 DSH 0.3.0 原生 `restoreTarget` 冷恢复续聊。
  3. 同步补 `subagent/end` / 异常退出兜底结算监听，确保冷恢复子代理异常退出绝不泄漏 `running`。
  4. **并发同专席派单防护**：对激活准备阶段按 `'dispatch-seat:<matterId>:<to>'` 串行化；新子代理提交成功前不删 `prevBoundChild` 签名；`rollbackMatterSpecialistChild` 改做 CAS（仅当当前映射仍等于 `childSid` 时才回滚）。
- **备选方案 B（诚实单次隔离）**：彻底删掉 `sendMessage` 续聊死分支，明确每单派生全新子代理，仅在 `brief` 中显式带入上一轮结论摘要（代码更简，但失去专席多轮深挖连续性）。

### 3.2 旧根会话 `cabinet_ask(wait: true)` 死锁修复（`B1-P0-1`）
- 废除 `dispatch-coordinator.ts:1617-1638` 的 `hasOtherOpenDispatch()`（扫描全表误把 `queued` 兄弟单当冲突）。
- 改为单一精确归属判据：`this.kernel.activeDispatchBySession.get(targetSid) === dispatchId`（只有真正占着当前会话执行槽的 dispatch 才能拦截他人事件；排队中的 `D2` 永不屏蔽正在跑的 `D1`）。

## 四、T6 · 归档终态守卫、HMR Teardown 顺序与 CAS 恢复

1. **归档中断态防覆写（`B1-P1-3`）**：
   - 在 `src/core/roster/dispatch-state-kernel.ts` 集中定义 `TERMINAL_DISPATCH_STATUSES = new Set(['done', 'error', 'interrupted'])`。
   - 所有 `wait: true` 的超时/取消/报错/提问回落写入全部经由纯状态核迁移函数，遇到终态一律 no-op（绝不把 `'interrupted'` 改成 `'error'`/`'waiting_approval'`，绝不把已中断 `dispatchId` 重新加回 `asyncDispatchIds` / `subagentActivationDispatchIds`）。
2. **HMR `disposed` 守卫与全操作进 `drainWrites`（`B1-P1-4`）**：
   - `CabinetRosterService` 新增 `private disposed = false`，卸载 effect **第一步**先置 `this.disposed = true`，`syncDispatchTools` / `bindDispatchTool` / `bindOpenMatterTool` 入口一律 `if (this.disposed) return`。
   - 将 `reconcileSeats` / `ensureSeatSession` / `rotateSeat` / `relocateDeskDir` 全部接入 `host.writeQueue('manifest:all')`，于是 `drainWrites()` 自动等完所有席位生命周期操作后再执行最终清理扫尾。
3. **CAS 永久卡死自愈（`B1-P1-6`）**：
   - 暴露 `rehydrateDispatches()` 到 `CabinetRosterService` 与 `POST /api/cabinet.dispatch { action: 'rehydrate' }`，同时在 `persistDispatches()` 遇 CAS 冲突时先执行有界合并重试（保留本进程新变更、不吞外部修补）。
   - 在 `CabinetHostService` 增加 `reloadManifestFromDisk()`，各 4 次 `RevisionConflictError` 重试循环内先重载再重试，避免人工编辑 `cabinet.yaml` 递增 `revision` 后永久卡死。
4. **Wave 2 P2 收尾打包（`B1-P2-1`–`B1-P2-5`）**：
   - `createDispatchWaitHandle` 与旧根会话异步路径在 `addEventListener('abort', ...)` 前先判 `if (signal.aborted)`。
   - `continueMatter` / `forwardMatterUpdate` 补 `input.signal?.aborted` 检查、重开失败回滚、`followup` 外包 `try/catch` 清 `pendingMatterTurnSids`，并把 `'turned'`/`'pending_confirm'` 切回 `'active'`。
   - 把 `preAnswerDraftSuppressed` 统一提取进 `matter-state-kernel.ts` 供 `TurnEnd` / `SyncFromDispatch` / `Reconcile` 共用；`markMatterPendingQuestion` 走 `computeMatterStatus` 而非写死 `'turned'`。
   - `user-question-reply` 恢复时重置 `consecutiveWakes`；区分宿主注入的 `source: { kind: 'user' }` 避免误触发 `onHumanMessage`；`flushSettlements` 立即清掉同会话旧 `coalesceTimers`。
   - `attributeScheduleDelivery` 补 `try/catch`；`runRoutineNow` 在落盘 `'running'` 前登记内存运行态，消除 `recoverStaleRunningRoutines` 微任务误杀。

## 五、已拍板分叉点（2026-12-30）

| 分叉点 | 最终拍板 | 被否备选 |
|---|---|---|
| **F1 · 搬家后重开 30 天内归档事项** | **A：透明迁新会话**（保留旧 ws 可删，重开时自动落到新 `host.deskDir` 并带入摘要与已迁交付物，旧 `sessionId` 留作检索） | B：明确拒绝原地重开，指引用户新建续接事项 |
| **F2 · DSH 0.3.0 同事项同专席续聊** | **A：接通原生冷恢复 `sendMessage`**（持久化 `specialistChildSignatures` 保留多轮专席上下文与 BUG-889 签名校验 + 并发激活串行/CAS 回滚） | B：移除死分支，统一单次全新派生并在 `brief` 显式带摘要 |
