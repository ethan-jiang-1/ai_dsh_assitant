---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-751：BUG-735 的新 matterSeq 守卫会丢掉更「新」的快照：请求序号不等于提交后的服务端快照新度

> 严重级别：P1（`api.ts:351` 用「请求发出序号 < lastAppliedMatterSeq」丢响应；但服务端快照是请求异步提交后才取的，后提交的响应可能是较小 seq，最终把最新归档状态丢掉（m1:delivered））｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/host/round3-r5-archive-neighbors.spec.ts` 4/4 绿（修前 4/4 红）· `tests/client/round3-r5-client-order.spec.ts` 4/4 绿（修前 4/4 红）· 相关 Round-2 suite 23/23 绿 ｜ 去向：none

## 抓法

合同定向探索：让两个 close-and-archive 并发、服务端按「先来的请求后提交」返回（真实并发下服务端 `withBrainWriteLock` 排队顺序可反），看客户端最终 matters 是否与磁盘一致。探针：`runtime/tmp/scratch/round3/neighbor-audit/probe3-matter-seq-guard.ts`。

## 现象与现场证据

- 实跑 probe3：
  ```
  close results: m1 archived m2 archived
  final client view: m1:delivered,m2:archived
  refreshCalls: 1
  ```
  服务端两件都已归档（磁盘/响应都是 archived），但客户端视图 m1 还是 delivered（过时）。
- 读码 `client/contract/api.ts:345-357`：`const seq = ++this.matterSeq`；回调 `if (res.matters != null && seq < this.lastAppliedMatterSeq) return Promise.resolve()`；`if (res.matters != null) this.lastAppliedMatterSeq = seq`。
- `seq` 是客户端请求发起顺序，不是服务端提交顺序；并发 `close-and-archive` 两个请求都进服务端 `withBrainWriteLock`，其响应快照的「新鲜度」由提交时间决定，与 seq 无关。

## 根因（读码确认）

- BUG-735 的修复把「到达顺序」误当成「数据新鲜度」：当较晚发出的请求先提交、较早发出的请求后提交时（服务端锁顺序 / 响应乱序），后提交的「最新」快照带较小 seq 会被丢弃；直到下一次 6s 轮询才纠正。
- 这与 BUG-735 的合同目标（不丢最新）相反，是修复引入的新回归。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round3/neighbor-audit/probe3-matter-seq-guard.ts`
2. 看服务端两次提交都 archived，但客户端 `final client view: m1:delivered,m2:archived`。
3. 现有 `round2-r5-batch-response-order.spec.ts` 只编码了「低 seq 先到被丢」的方向，未测「低 seq 后提交」。

## 修复方案（候选，未选定）

- 方案 A：不要按客户端 seq 丢响应；改用服务端 revision/单调版本（matters 的 revision），或每次响应后直接 `refresh()` 收口（代价：多一次读，但正确）。
- 方案 B：按服务端响应里的 `revision`（或 `updatedAt` 最大值）比较，只接受更新版本（代价：需要 host 回传 revision）。
- 方案 C：对并发批量操作做客户端串行化（一次只发一个 closeMatter），从源头消灭乱序（代价：批量归档变慢）。

## 修好定义

- 值域：并发 `closeMatter(m1)` / `closeMatter(m2)` 的两种响应到达顺序 → 最终 matters 都 archived；响应里 `updatedAt` 相等时保留当前（不倒退）；新 matterId 追加。`tests/client/round3-r5-client-order.spec.ts` 的 `it('BUG-751 a late-arriving fresher matters response is applied (updatedAt merge, not client seq)')`。
- 表示：不再用客户端请求 seq 判新旧；按每件 matter 的 `updatedAt` 取新（`m.updatedAt > prev.updatedAt`）。
- 时序：后发先至 / 先发后至都能收敛到服务端最新状态；旧快照不会覆盖新记录。
- 相反证据：`tests/client/round2-r5-batch-response-order.spec.ts` 的 BUG-735 仍绿（fixture 补上真实 host 会做的 updatedAt 递增）；`round2-r5-archive-undo`、`round2-r6` 绿。

## 修复落地（2026-12-21）

- 变更：`client/contract/api.ts` 去掉 `matterSeq/lastAppliedMatterSeq` 守卫，改为 `mergeMatters` 按 `updatedAt` 合并；`markMatterSeen` 同样走 merge。
- 回归：`tests/client/round3-r5-client-order.spec.ts` 的 BUG-751 it（修前红 → 修后绿）；同步更新 BUG-735 fixture 的 `updatedAt` 使其贴合真实 host。
