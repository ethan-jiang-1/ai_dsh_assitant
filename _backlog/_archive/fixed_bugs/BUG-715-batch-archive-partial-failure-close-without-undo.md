---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-715：批量归档部分失败（closeMatter 成功 + archiveSession 失败）后事项已 archived 却被报「失败」且不在「撤销全部」集合

> 严重级别：P1（违反产品合同「部分失败安全的撤销全部」：已提交的归档状态被排除在 Undo 之外，用户无法一次恢复）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：已修 ｜ 审查：agent — 新回归 34/34 绿（3 文件）· typecheck/lint 绿 ｜ 去向：none

## 抓法

合同定向探索：读 `archiveReadyMattersBatch` 的 `Promise.allSettled` 失败语义，构造「`store.closeMatter` 成功但 `ctx.uiWorkspace.archiveSession` 抛错」的夹具实跑。

## 现象与现场证据

- 读码 `src/client/contract/cards.tsx:480-535`：`Promise.allSettled(matters.map(async m => { await store.closeMatter(m.matterId); await ctx.uiWorkspace.archiveSession(m.sessionId, …); return m }))`；只有两个 await 都 resolve 才进 `succeeded`，Undo 只映射 `succeeded`。
- 实跑（临时 vitest 探针，已存档 `runtime/tmp/scratch/round2/probes/batch-partial.spec.ts`）：
  ```
  returned success count: 1 closed: [ 'm1', 'm2' ] archived: [ 's1' ]
  ```
  → m2 的 closeMatter 已成功（matter 已 archived），但 archiveSession 失败后整件被计「失败」，不在 Undo 集合。
- 子代理探针 `runtime/tmp/scratch/round2/client-board/archive-partial.spec.tsx`：`after batch: m1 archived, m2 archived`；toast `"Archived 1, 1 failed" + "Undo all"`；点 Undo 后 `unarchived: ["sess-1"]`，`after undo: m1 delivered, m2 archived`。
- 单件路径 `archiveMatterWithToast`（cards.tsx:418-450）同样：close 成功后 archiveSession 抛错 → `toastWarn('事项已结案，但会话归档失败…')`、`return false`，**无 Undo action**（`single-archive-partial`：`return = false`、`matter status = archived`、`undo buttons = []`）。
- 现有测试 `tests/client/action-board-and-native-ux.spec.ts:2375-2389` 的「partial failure only undoes succeeded items」只模拟了 closeMatter 500 失败，从未覆盖 close 成功 + archive 失败。

## 根因（读码确认）

- `closeMatter`（`/api/cabinet.matter close-and-archive`）在 host 端先 `commitMatter({status:'archived'})`，再把 `archiveSession` 的异常 catch 成 warn（`matter-coordinator.ts:1024-1057`）；客户端随后再调一次 `uiWorkspace.archiveSession`。第二次调用失败时 `closeMatter` 已落盘 → 状态是 archived，但该 matter 被归入 failed，Undo 不覆盖。
- `archiveReadyMattersBatch` 没把「close 已成功」这一半当作可撤销的状态；失败后也没有 refresh 按真实 state 重算。

## 复现

1. 造 store：`closeMatter(id)` resolve 为 archived；ctx.uiWorkspace.archiveSession 对 sess-2 抛错。
2. 调 `archiveReadyMattersBatch(ctx, store, [m1/s1, m2/s2], 'en')`。
3. 观察返回值 1，但 `m2` 已 archived；点 Undo 只 unarchive `s1`；`m2` 仍 archived 且无 toast 可撤销。

## 修复方案（候选，未选定）

- 方案 A：拆开 `closeOk` / `archiveOk`，closeOk 的条目也进 Undo 集合；失败提示按真实状态给「撤销已归档 N 件」（代价：Undo 语义要能恢复「已 close 未 archive」的中间态）。
- 方案 B：失败后立即 `store.refresh(true)`，并按 refresh 后的 archived 事实重算可撤销集合并显示相应 toast（代价：一次额外 state 读）。
- 方案 C：先 `archiveSession` 再 `closeMatter`，失败即无需回滚 close（代价：host close-and-archive 本身也 archive，需重排路由顺序并重新验证幂等）。

## 修好定义

- 值域：closeMatter 500 失败 / close 成功 + archiveSession 失败 / 两者成功 / 无 archiveSession（`tests/client/round2-r5-archive-undo.spec.ts` 的 `it('BUG-715 …')`）。
- 表示：不适用。
- 时序：close 成功即进 Undo 集合（含 archiveSession 失败者），点 Undo all 能恢复；单件 `archiveMatterWithToast` 在 archiveSession 失败时仍给 Undo。
- 相反证据：既有 `tests/client/action-board-and-native-ux.spec.ts` 的 partial-failure 段按新语义改断言（BUG-724）。

## 修复落地（2026-12-21）

- 变更：`cards.tsx` 的 `archiveReadyMattersBatch` 拆开 closeOk / archiveOk：close 成功即进 Undo 集合（archiveSession 失败只记 incomplete 并在消息标注）；`archiveMatterWithToast` 在 archiveSession 失败时仍给 Undo（返回 false，保留 BUG-518 语义）。
- 回归：`tests/client/round2-r5-archive-undo.spec.ts` → `it('BUG-715 close-ok + archive-failed matter stays in the Undo-all set and is restored')`。
