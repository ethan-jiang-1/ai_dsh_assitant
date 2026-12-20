---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-728：对已归档事项再次 closeAndArchiveMatter 会重置 updatedAt → 30 天续接窗口被续期（API 可达）

> 严重级别：P1（30 天自动续接边界可被重复 close-and-archive 无限续期：`updatedAt: nowIso()` 无条件写，归档窗口只看 updatedAt）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：已修 ｜ 审查：agent — `tests/host/round2-r1-archive-ownership.spec.ts` 7/7 绿 · 相关 host/core suite 65/65 绿 ｜ 去向：none

## 抓法

合同定向探索：读 `closeAndArchiveMatter` 无「已 archived 幂等返回」守卫；HTTP 路由 `workflow-routes.ts:258-263` 的 `close-and-archive` 对任意 matterId 可调。用真 harness 造 40 天前归档的 matter，再调一次 `closeAndArchiveMatter` 看窗口判定。

## 现象与现场证据

- 读码 `src/host/matter-coordinator.ts:1024-1057`：`const latest = host.getMatterById(matterId) ?? current; const archived = { ...latest, …(latest.status !== 'archived' ? { archivedFromStatus: latest.status } : {}), status: 'archived', updatedAt: nowIso() }; host.commitMatter(archived)` —— 无 status==='archived' 的幂等早退。
- 实跑 `runtime/tmp/scratch/round2/archive-host/probe9-rearchive-window.log`：
  ```
  before: within window? false updatedAt 2026-11-10T22:29:41.240Z
  after closeAndArchiveMatter on already-archived: updatedAt changed? true within window? true
  ```
- 同源窗口依赖：`isMatterWithinContinuationWindow` 只读 updatedAt（`src/core/roster/matters.ts:33-41`）；`continueMatter` 与 `session_recall` 的 `matterId` 输出都按它判定（`matter-coordinator.ts:963`、`verify-tool.ts:667`）。

## 根因（读码确认）

- closeAndArchiveMatter 不检查已归档状态；每次调用都写 updatedAt=now。
- 没有独立 archivedAt 字段，窗口以 updatedAt 为唯一时间源，任何写都续期（另见 BUG-719）。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round2/archive-host/probe9-rearchive-window.ts`
2. 或最小化：commitMatter 一个 40 天前 archived 的 matter → `await roster.closeAndArchiveMatter(matterId)` → `isMatterWithinContinuationWindow(matter)` 由 false 变 true；`updatedAt` 变 now。

## 修复方案（候选，未选定）

- 方案 A：`if (current.status === 'archived') return current`（幂等），并让 route 对 archived matter 拒绝（409）（代价：调用方需处理 409）。
- 方案 B：独立 `archivedAt` 字段，窗口只读它，updatedAt 的其它写不再影响窗口（代价：数据迁移 + 读点改造）。
- 方案 C：`commitMatter` 层对 archived matter 的 updatedAt 写入做保护（保留 archivedAt）（代价：需盘点所有写点）。

## 修好定义

- 值域：已 archived 再 close → 幂等返回、不写 updatedAt；active → 原行为（`tests/host/round2-r1-archive-ownership.spec.ts` 的 `it('BUG-728 …')`）。
- 表示：不适用（无别名）。
- 时序：重复 `closeAndArchiveMatter` 后 updatedAt 不变、`isMatterWithinContinuationWindow` 保持 false；reopen → 再 archive 仍正常更新。
- 相反证据：`reopenMatter` 的 `status !== 'archived'` 早退同源；既有 reopen 测试保留。

## 修复落地（2026-12-21）

- 变更：`matter-coordinator.ts` 的 `closeAndArchiveMatter` 对 `current.status === 'archived'` 幂等早退，不再写 updatedAt。
- 回归：`tests/host/round2-r1-archive-ownership.spec.ts` → `it('BUG-728 re-archive of an archived matter is idempotent and keeps the 30d boundary')`（修前探针见本卡「抓法」的 pre-fix 输出）。
