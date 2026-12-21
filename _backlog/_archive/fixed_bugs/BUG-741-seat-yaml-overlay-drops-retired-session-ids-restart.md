---
status: 已修
severity: P0
opened: 2026-12-21
source: contract
---

# BUG-741：seat.yaml 覆盖层丢弃 retiredSessionIds：轮转旧章重启后回落 primary-topic（BUG-714/726 回归）

> 严重级别：P0（重启后轮转旧章重新被判 primary-topic，旧席私密对话可被并入主理人 MEMORY.md，BUG-714 的 P0 泄漏前提复活）｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/host/round3-r1-seat-overlay-retired.spec.ts` 1/1 绿 · `roster-and-rotation` 32/32 绿 · `round2-r1-archive-ownership` 7/7 绿 ｜ 去向：none

## 抓法

合同定向探索：读 `loadEffectiveCabinetManifest` 的 seat.yaml 覆盖合并；用真实 harness 轮转 secretary 席后再按下次启动路径 `loadEffectiveCabinetManifest` 重载，对比 `classifySessionRole` / `resolveEffectiveSeat` 的前后差分。探针：`runtime/tmp/scratch/round3/neighbor-audit/probe1-seat-yaml-overlay.ts`、`probe2-seat-yaml-restart-classify.ts`（`pnpm exec tsx …` 实跑）。

## 现象与现场证据

- 读码 `core/roster/pack.ts:738-741`：seat.yaml 的 seat 覆盖 cabinet.yaml seat 时只回填 `currentSessionId`（`...(seat.currentSessionId !== undefined ? { currentSessionId: seat.currentSessionId } : {})`），没有保留 `retiredSessionIds`。
- 每个默认席都有 `advisors/<id>/seat.yaml`（默认蓝图 4 席都有；seed 会复制）；轮转只写 `cabinet.yaml`（`core/roster/rotation.ts:311-313` 只改内存 manifest），`writeSeatYaml` 只在 `host/routes/state-and-seat.ts:163` 的 UI 编辑路径调用，`rotateSeat` 不写 seat.yaml。探针 1：`seat.yaml has retiredSessionIds: false`。
- 实跑 probe2 输出：
  ```
  classify before rotate: bound-seat
  in-memory retired count after rotate: 1
  reloaded retired count: 0
  classify after reloaded manifest: primary-topic
  effective seat after reload: chief
  ```
- 同一探针确认旧章在 `workspaceRegistry.archivedSessionIds` 里（`old archived? true`），但重载后的 manifest 已经没有这个 retired 绑定；`classifySessionRole` 走到 desk 的 `primary-topic` 分支，`resolveEffectiveSeat` 回退到 chief。

## 根因（读码确认）

- `loadEffectiveCabinetManifest` 的 seat.yaml 覆盖是「整席替换」，只手工保留了 `currentSessionId`，把同属运行时状态的 `retiredSessionIds` 丢了。
- `retiredSeatIdOf` / `sessionSeatId` 重建（`host/service.ts:1497-1515`，Round-2 BUG-714 修复）完全依赖 manifest 里的 `retiredSessionIds`，manifest 一丢就退回旧行为：旧章被 `classifySessionRole` 判为 `primary-topic`，`resolveEffectiveSeat` 回退 chief。
- 这是 Round-2 BUG-714/726 修复后的回归：BUG-714 的测试只测了内存 manifest，从未过 `loadEffectiveCabinetManifest` 的启动往返。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round3/neighbor-audit/probe2-seat-yaml-restart-classify.ts`
2. 看 `in-memory retired count after rotate: 1` → `reloaded retired count: 0` → `classify after reloaded manifest: primary-topic` → `effective seat after reload: chief`。
3. 等价最小化：`rotateSeat('secretary')` 后调用 `loadEffectiveCabinetManifest(dataDir, …)`，取 `seats.find(id==='secretary').retiredSessionIds` 应为 1 实为 0。

## 修复方案（候选，未选定）

- 方案 A：`loadEffectiveCabinetManifest` 合并 seat.yaml 时把 base seat 的运行时字段（至少 `retiredSessionIds`）带回；新增「rotate → loadEffectiveCabinetManifest → classifySessionRole」的往返回归测试（代价：要定义运行时字段清单）。
- 方案 B：把 seat.yaml 覆盖改为只覆盖声明式字段（`RUNTIME_SEAT_FIELDS` 白名单反向剔除），别只回填 `currentSessionId`（代价：改合并语义，需审其它运行时字段）。
- 方案 C：`rotateSeat` 同步写 seat.yaml（`serializeSeatYaml` 未剔除 retiredSessionIds，能落盘）；但 seat.yaml 是可手改的声明面，易被编辑回退（代价：双写一致性）。

## 修好定义

- 值域：`retiredSessionIds` 存在 / 缺失 / 空数组、`currentSessionId` 有 / 无、seat.yaml 有 / 无同名字段——`loadEffectiveCabinetManifest` 合并后 base seat 的 `retiredSessionIds` 原样保留，`currentSessionId` 仍由 base 胜出；空串/非 string 仍由既有 `validateSeatEntry` 过滤。`tests/host/round3-r1-seat-overlay-retired.spec.ts` 的 `it('BUG-741 seat.yaml overlay preserves retiredSessionIds across restart')`。
- 表示：seat.yaml 覆盖仍是整席替换，但两个运行时字段（`currentSessionId`、`retiredSessionIds`）统一由 cabinet.yaml base 回填；声明式字段仍以 seat.yaml 为准（既有 overlay 测试继续绿）。已 retired 的 id 判定与 current 同判：`classifySessionRole → bound-seat`、`resolveEffectiveSeat → 原席`。
- 时序：`rotateSeat` → `loadEffectiveCabinetManifest`（下次启动）→ `commitManifest` → `classifySessionRole(oldAgent)` 仍为 `bound-seat`；重启后旧章不会回落 `primary-topic`，不会触发归档巩固写进主理人 `MEMORY.md`。
- 相反证据：`tests/core/roster-and-rotation.spec.ts` 的 overlay 测试（seat.yaml roleSummary 更新 + currentSessionId 保留）必须继续绿；`tests/host/round2-r1-archive-ownership.spec.ts` 的 BUG-714 测试仍绿；不放松 retired 归属语义。

## 修复落地（2026-12-21）

- 变更：`core/roster/pack.ts` 的 `loadEffectiveCabinetManifest` 在 seat.yaml 覆盖时回填 base seat 的 `retiredSessionIds`（与 `currentSessionId` 一样以 cabinet.yaml 为权威）。
- 回归：`tests/host/round3-r1-seat-overlay-retired.spec.ts` → `it('BUG-741 seat.yaml overlay preserves retiredSessionIds across restart')`（修前红 `expected [] to include 'sess-test-0002'`；修后绿）。相关 suite：`roster-and-rotation` 32/32、`round2-r1-archive-ownership` 7/7。
