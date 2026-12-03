---
status: 已修
severity: P1
opened: 2026-12-03
---

# BUG-183：`executeDeskRelocation` 在并发轮转重试中止及单席 Staging 中途失败时跳过回滚，泄漏孤儿会话与日程

> 严重级别：P1（状态一致性 / 孤儿根会话与重复定时日程泄漏）｜发现：2026-12-03（Charter c2 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`rotation.ts`](../../../packages/cabinet-core/src/roster/rotation.ts#L333-L416) 的 `executeDeskRelocation` 存在两处回滚遗漏：（1）Phase 4 重试循环内检测到并发轮转时直接 `throw` 跳出循环，绕过了 `if (committed === undefined)` 的清理段；（2）Phase 1–3 在当前席位的全部日程创建完成之后才将条目 `staged.push(...)`，若同席第 N 条 `createSchedule` / `pinSession` 抛错，`catch` 中的 `rollbackStaged(staged)` 会漏掉当前正在处理席位已创建的会话与前 N-1 条日程。

## 现象与现场证据

2026-12-03 实跑 `runtime/tmp/explore-c2/repro-batch1.ts`（`TEST 1A`、`TEST 1B`）：

```sh
TSX_TSCONFIG_PATH=tsconfig.tsx.json node --import tsx/esm runtime/tmp/explore-c2/repro-batch1.ts
```

实际输出：

```text
=== TEST 1A: executeDeskRelocation concurrent rotation on retry leaks staged sessions & schedules ===
Caught error: executeDeskRelocation: seat "a" was concurrently rotated
Created sessions: sess-new-1, sess-new-2
Rolled back archived sessions: []
Rolled back deleted schedules: []

=== TEST 1B: executeDeskRelocation failure mid-seat leaks current seat session & schedules ===
Caught error: schedule #2 failed
Created sessions: sess-new-1; Created schedule #1: sch-1-sess-new-1
Rolled back archived sessions: []
Rolled back deleted schedules: []
```

## 根因（读码确认）

1. [`rotation.ts`](../../../packages/cabinet-core/src/roster/rotation.ts#L378-L381)：Phase 4 的 `for (let attempt = 0; attempt < maxAttempts; attempt += 1)` 循环检测到 `current.currentSessionId !== item.oldSessionId` 时直接 `throw new Error(...)`，跳过了 `406-416` 行的 `if (committed === undefined)` 回滚逻辑（对比单席 `executeSeatRotation` 第 `207-210` 行是赋值 `commitError = ...; break` 后走统一回滚）。
2. [`rotation.ts`](../../../packages/cabinet-core/src/roster/rotation.ts#L334-L366)：Phase 1–3 循环中，只有当 `createSession`、`renameSession`、`pinSession`、`listSchedules` 与全部 `createSchedule` 都完成后才执行 `staged.push(...)`（第 `354` 行）。若 `createSession` 之后、push 之前任意一步抛错，`catch` 块（第 `363-367` 行）调用 `rollbackStaged(staged)` 时，`staged` 中不含当前席位已创建的新会话与日程。

## 复现

1. （场景 1A）调用 `executeDeskRelocation` 时，让 `saveManifest` 第 1 次抛出 `RevisionConflictError`，重试读取 `readManifest()` 返回某席位 `currentSessionId` 已被并发修改；观察全部已创建的 `staged` 新会话和日程均未被归档/删除。
2. （场景 1B）调用 `executeDeskRelocation` 时，在某席位迁移第 2 条日程时 `createSchedule` 抛错；观察该席位已创建的 `newSessionId` 与第 1 条新建日程均未被回滚清理。

## 修复方案（候选，未选定）

- **方案 A（对齐 `executeSeatRotation` 赋值 `commitError` + 立即记录当前席位已创建资源）**：
  - 第 `380` 行改为 `commitError = new Error(...); break`，确保进入 `if (committed === undefined)` 统一回滚；
  - 在第 `336` 行 `createSession` 成功后立即创建并推进可变 `currentItem` 到 `staged`（或把 `createdNewScheduleIds` 原地 `push` 进该条目），使任何中途失败都能被 `rollbackStaged(staged)` 完整收回。
  - **代价**：最小改动，零外部接口变化，完全复用现有回滚流程。
- **方案 B（抽取共享 `StagedResourceTracker` 供单席轮转与整台搬家共用）**：
  - 将资源登记与逆序回滚抽成独立 helper 统一管理 `executeSeatRotation` 与 `executeDeskRelocation`。
  - **代价**：消除两处轮转逻辑漂移风险，但代码重构范围略大于方案 A。

## 修好定义

1. 搬家在后续席位创建/日程迁移失败或并发 revision 冲突时，已新建的根会话与日程全量回滚清除，不留孤儿；
2. 正常搬家 6 步成功后返回 `ok: true` 并切换所有席位与日程。

## 验收证据

- [rotation.ts](../../../packages/cabinet-core/src/roster/rotation.ts): `createSession` 成功后立即记录 `staged` 状态，Phase 4 并发冲突转为 `commitError` 统一执行回滚分支。
- [bug-138-rotation-rollback.spec.ts](../../../tests/core/bug-138-rotation-rollback.spec.ts): 新增第 2 席失败及并发轮转中止回滚验证。
