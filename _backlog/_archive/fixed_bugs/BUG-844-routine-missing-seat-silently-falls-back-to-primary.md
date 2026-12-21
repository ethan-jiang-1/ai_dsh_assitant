---
status: 已修
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-844：routine 的 `seatId` 指向已不存在席位时静默回落 primary 执行（与 BUG-380 的「不得回落 primary」同类）

> 严重级别：P2（routine-coordinator.ts:199-204 的 assignedSeat !== undefined ? ... : primary；runRoutineNow 的 assignedSeat ?? primary；ghost-seat routine 会落到主理人）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/host/round4-r8-*.spec.ts 12/12 绿（修前 12 红） ｜ 去向：none

## 抓法

值域：造一条 seatId 指向不存在席位的 routine，调 runRoutineNow 看 resolved seatId。

```
TSX_TSCONFIG_PATH=tsconfig.tsx.json pnpm exec tsx runtime/tmp/scratch/round4/coordinators/probe-unknown-seat-fallback.ts
```

## 现象与现场证据

```
runRoutineNow resolved: seatId= chief sessionId= sess-chief followed= true
```

- `host/routine-coordinator.ts:199-204`（assignedSeat !== undefined ? ... : primary）；`:450-456` 的 runRoutineNow assignedSeat ?? primary。
- 对照 `:199-203` 的 BUG-380 注释（disabled 不回落 primary）；`tests/host/cabinet-routes.spec.ts:1649-1657` 只测 disabled。
- 相反证据：无 missing-seat 测试。

## 根因（读码确认）

- 找不到 seat 时和「未指定 seat」走同一条 primary 兜底；ghost seat 的例行会由主理人执行（能力/密级都错）。

## 复现

1. `probe-unknown-seat-fallback.ts` → resolved chief。
2. 手工：routines.json 里把 seatId 改成已删除席位 → 手动试跑 → 落到主理人会话。

## 修复方案（候选，未选定）

- 方案 A：seatId 存在但找不到 seat → skip + notice/error（与 disabled 一致）（代价：小）。
- 方案 B：在 loadRoutines 校验 seatId 存在，ghost routine 标 needs_attention（代价：中）。

## 修好定义

> 回归落点：`tests/host/round4-r8-routine-coordinator.spec.ts`

- **值域**：seatId 未写（→primary）/ 存在 / disabled / 不存在（ghost）。`it('BUG-844 ghost seatId never falls back to primary (run + sync)')` 覆盖 ghost：runRoutineNow 409 拒绝、sync 不在 primary 建 schedule；seatId 未写仍走 primary。
- **表示**：显式 seatId 找不到 seat 与 disabled 同路（targetSeat undefined → 不回落 primary），`syncErrors` 记 unknown seat；`runRoutineNow` 抛 CabinetDomainError(409)。同测试。
- **时序**：席位删除/改名后下一次 sync 只清掉自己的 schedule、绝不创建 primary 副本；run 立即拒绝。同测试。
- **相反证据**：`tests/host/cabinet-routes.spec.ts` 的 `BUG-379/380/381 ...`（disabled 席位不得回落 primary，且 re-enable 恢复）；`tests/host/coordinator-failure-matrix.spec.ts` 的 `RoutineCoordinator: fails loud on schedule list error, refuses primary fallback, ...`。

## 修复落地（2026-12-21）

- **变更**：`packages/dsh-smart-assistant/src/host/routine-coordinator.ts` — 显式 `seatId` 在 manifest 中找不到时 `targetSeat` 置 `undefined`（不再回落 primary）、`syncErrors` 记 `Unknown seat "..."` 并 warn；`runRoutineNow` 对该情形抛 `CabinetDomainError('INVALID', 409, …)`。未写 seatId 仍走 primary。
- **回归**：`tests/host/round4-r8-routine-coordinator.spec.ts` → `BUG-844 ghost seatId never falls back to primary (run + sync)`。修前红：`promise resolved "{ routine: { …(11) }, …(2) }" instead of rejecting`（`pre-fix-red-clean.log`）；修后绿：`Tests 12 passed (12)`（`post-fix-green2.log`）。
- **相邻 suite**：同 BUG-834 的三组 host suite（55 + 22 + 13 全绿）与 host typecheck。
