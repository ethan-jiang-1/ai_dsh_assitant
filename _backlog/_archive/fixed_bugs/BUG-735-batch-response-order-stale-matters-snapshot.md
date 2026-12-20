---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-735：并行批量归档的 closeMatter 响应乱序时用旧 matters 快照覆盖新快照 → UI 把已归档事项显示回「已交卷」

> 严重级别：P1（`archiveReadyMattersBatch` 的 `Promise.allSettled` 并发发起多个 closeMatter，每个响应整包回写 `matters`；响应乱序时较旧快照最后到达，客户端把已归档的 m2 显示回 delivered，最长 6s 才被轮询纠正）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：已修 ｜ 审查：agent — 新回归 34/34 绿（3 文件）· typecheck/lint 绿 ｜ 去向：none

## 抓法

差分探针：mock fetch 让 m1 的响应（含旧快照 A：只有 m1 archived）比 m2 的响应（快照 B：两者 archived）晚 30ms 到达，调用 `archiveReadyMattersBatch` 后看 store 快照。

## 现象与现场证据

- 读码 `src/client/contract/cards.tsx:488-493`（`Promise.allSettled(matters.map(async m => { await store.closeMatter(m.matterId); … }))` 并发）；`src/client/contract/api.ts:245-246` 的 `applyOrRefresh('matters', res.matters)` 直接 `publish({...snapshot, matters: val})`，无 epoch/序号检查；`postMut` 的 `trackMutation` 只在 activeMutations 归零后处理 droppedRefresh（不会重读）。
- 实跑 `runtime/tmp/scratch/round2/client-board/batch-response-order.spec.ts`：
  ```
  final matters = ["m1:archived","m2:delivered"]
  ```
  服务端两个都已 archived（快照 B），但客户端最终把 m2 显示回 delivered。
- 客户端无 `setInterval` 轮询（只有 `registerClientPolling` 的 6s setTimeout，且 hidden 时停）。

## 根因（读码确认）

- 每个响应携带的是「服务端当时」的完整 matters 列表；客户端用最后到达的整包覆盖本地，没有按 matterId 合并或按 mutation 序号丢弃过期响应。
- 单件操作也走同一条 `applyOrRefresh`，但并发批量归档是 v0.5.0 新引入的（`Promise.allSettled`）→ 乱序概率首次显著。

## 复现

1. `pnpm exec vitest run --config runtime/tmp/scratch/round2/client-board/vitest.scratch.config.ts batch-response-order`
2. 或最小化：fetch mock 让 m1 的 `{matters: snapA}` 延迟 30ms，m2 的 `{matters: snapB}` 先回；`archiveReadyMattersBatch` 后 `store.getSnapshot().matters` 的 m2 是 delivered。

## 修复方案（候选，未选定）

- 方案 A：串行执行 closeMatter（代价：批量耗时线性增长）。
- 方案 B：按 matterId 合并响应（`mergeMatters(local, resp.matters)`），或带请求序号丢弃旧响应（代价：合并语义需定义删除）。
- 方案 C：响应后触发一次 `refresh(true)`，用最新 state 收敛（代价：多一次请求）。

## 修好定义

- 值域：批量响应顺序 m1→m2 / m2→m1（延迟）两条（`tests/client/round2-r5-batch-response-order.spec.ts` 的 `it('BUG-735 …')`）。
- 表示：不适用。
- 时序：后发先至的旧快照（seq 较小）被忽略；最终 snapshot 两件都 archived；正常顺序不受影响。
- 相反证据：既有 `api.ts` 的 `refreshSeq`/`mutationEpoch` 机制保留（matter 序号只用于 matters 快照）。

## 修复落地（2026-12-21）

- 变更：`api.ts` 的 `matterOp` 引入响应序号：`lastAppliedMatterSeq` 之后到达的较旧 `matters` 快照被忽略（undefined 仍走 refresh）。
- 回归：`tests/client/round2-r5-batch-response-order.spec.ts` → `it('BUG-735 a stale matters snapshot arriving last does not undo the newer archive state')`。
