---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-750：归档后派单仍回写 updatedAt：`dispatch-coordinator.ts` 两处 commitMatter 无 archived 守卫，30 天续接窗口被重开

> 严重级别：P1（Round-2 BUG-719/728 只堵了 matter-coordinator 的 2 处；dispatch-coordinator:998（success）与 :1252（spawn 失败回滚）在 await 之后直接 commitMatter 并 `updatedAt: nowIso()`，可把已归档旧事重新判进 30 天窗口）｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/host/round3-r5-archive-neighbors.spec.ts` 4/4 绿（修前 4/4 红）· `tests/client/round3-r5-client-order.spec.ts` 4/4 绿（修前 4/4 红）· 相关 Round-2 suite 23/23 绿 ｜ 去向：none

## 抓法

合同定向探索：真实 harness 上先 `closeAndArchiveMatter`，再用 `cabinet_ask`（wait:true）触发派单，观察 archived 事 updatedAt 与 `isMatterWithinContinuationWindow` 的变化。探针：`runtime/tmp/scratch/round3/neighbor-audit/probe5-archived-dispatch-window.ts`（前置：BUG-715 的 archiveSession 失败可让 archived 事的会话仍 live，`probe4`）。

## 现象与现场证据

- 实跑 probe5：
  ```
  before dispatch: status archived updatedAt 2026-11-11T04:12:53.514Z within30d false
  dispatch status: dispatched
  after dispatch: status archived updatedAt 2026-12-21T04:12:53.542Z within30d true
  ```
- 读码 `host/dispatch-coordinator.ts:998-1003`（spawn 成功前写 `specialistChildren`）与 `:1252-1257`（spawn 失败回滚）：都 `host.commitMatter({... latestMatter, updatedAt: nowIso(), …})`，没有 `latestMatter.status === 'archived'` 的 early return。
- 对照已修的 `syncMatterFromDispatch`（matter-coordinator.ts:552 `if (current === undefined || current.status === 'archived') return`）、`clearMatterPendingQuestion`（:731）与 `closeAndArchiveMatter` 的 BUG-728 守卫（:1039）。
- 可达路径：BUG-715 的 archiveSession 失败后事项已 archived 但会话仍 live、`cabinet_ask` 仍可执行（probe4）；或归档与在途派单并发。

## 根因（读码确认）

- 和 BUG-719 / BUG-728 完全同根因：归档记录的 `updatedAt` 是 30 天自动续接窗口的判据（`isMatterWithinContinuationWindow`），任何归档后的写都必须守卫；Round-2 的邻格回扫没有覆盖 dispatch-coordinator 的这两个 commit。
- 这还会把 `specialistChildren` 写到已归档事项上。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round3/neighbor-audit/probe5-archived-dispatch-window.ts`
2. 看 before `within30d false` → after `within30d true`（updatedAt 被改成今天）。
3. 最小读码：`grep -n "commitMatter" host/dispatch-coordinator.ts` → 两处带 `updatedAt: nowIso()` 的调用都没有 archived 检查。

## 修复方案（候选，未选定）

- 方案 A：两处 commit 前都加 `if (latestMatter.status === 'archived') { …不写 updatedAt/不写 specialistChildren，或直接 return }`（代价：小）。
- 方案 B：把 archived 守卫收口到 `host.commitMatter` 本身（拒绝/剥离 archived 事的 updatedAt 变更），一处解决所有邻格（代价：要审所有合法 archived 写，如 reopen/close 本身）。
- 方案 C：在 dispatch 入口就拒绝 archived matter（`cabinet_ask` 的 matter 判定），再加 commit 守卫（代价：仍要防并发归档）。

## 修好定义

- 值域：archived 事上发生 dispatch spawn 成功 / 失败回滚两条 commit 路径 → 不再 `commitMatter`（`updatedAt` 与 `specialistChildren` 不变）；非 archived 事照旧。`tests/host/round3-r5-archive-neighbors.spec.ts` 的 `it('BUG-750 a dispatch after archive never bumps the archived updatedAt / reopens the 30-day window')`。
- 表示：两处 commit 都加 `latestMatter.status !== 'archived'` 守卫，与 `syncMatterFromDispatch`/`clearMatterPendingQuestion` 同判。
- 时序：先 archive 再 dispatch → `isMatterWithinContinuationWindow` 保持 false；`updatedAt` 逐字不变。
- 相反证据：`tests/host/round2-r1-archive-ownership.spec.ts` 7/7（BUG-719/728 守卫）与 `round2-r5-*` 23/23 继续绿。

## 修复落地（2026-12-21）

- 变更：`host/dispatch-coordinator.ts` 的 spawn 成功写 `specialistChildren` 与 spawn 失败回滚两处 `host.commitMatter` 前加 archived 守卫。
- 回归：`tests/host/round3-r5-archive-neighbors.spec.ts` 的 BUG-750 it（修前红 → 修后绿）。
