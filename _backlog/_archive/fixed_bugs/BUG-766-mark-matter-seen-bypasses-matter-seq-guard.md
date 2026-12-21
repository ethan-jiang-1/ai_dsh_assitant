---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-766：BUG-735 的 matterSeq 守卫漏了 `markMatterSeen`：迟到 seen 响应可把刚归档的 matters 快照盖回旧状态

> 严重级别：P2（`api.ts:361-365` 的 markMatterSeen 直接把 `res.matters` publish，没有 matterSeq 比较（同一根因的另一个写入口））｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/host/round3-r5-archive-neighbors.spec.ts` 4/4 绿（修前 4/4 红）· `tests/client/round3-r5-client-order.spec.ts` 4/4 绿（修前 4/4 红）· 相关 Round-2 suite 23/23 绿 ｜ 去向：none

## 抓法

合同定向探索：读 `client/contract/api.ts` 里所有会 publish `matters` 的写入口，检查是否都走 `matterSeq` 守卫。

## 现象与现场证据

- 读码 `client/contract/api.ts:345-357`（matterOp 有 seq 守卫）对照 `:361-365` 的 `markMatterSeen`：
  `markMatterSeen(matterId) { return this.postMut(...).then(res => { if (res.matters != null) this.publish({ ...this.snapshot, matters: res.matters }); return res }) }` —— 没有 `matterSeq`。
- 场景：`closeMatter` 与 `markMatterSeen` 并发，seen 的 `res.matters` 快照在 close 提交前取 → 迟到后把归档状态盖回 active；与 BUG-735 同型。

## 根因（读码确认）

- 与 BUG-751 同属「并发响应乱序覆盖 matters」；BUG-735 只给 `matterOp` 加了 seq 守卫，`markMatterSeen` 未覆盖。

## 复现

1. 读 `client/contract/api.ts:361-365`，确认没有 matterSeq / lastAppliedMatterSeq 比较。
2. 并发 `store.closeMatter(id)` 与 `store.markMatterSeen(id)`，让 seen 的响应最后到 → matters 快照回退（可用假 fetchFn 复现）。

## 修复方案（候选，未选定）

- 方案 A：让 markMatterSeen 也走 `matterOp` 的 seq 守卫（代价：小）。
- 方案 B：把「接受 matters 快照」的统一入口抽出来，所有写路径共用（代价：要改 api 结构）。
- 方案 C：修掉 BUG-751 的 seq 语义后，这类守卫自然统一（代价：与 751 一起做）。

## 修好定义

- 值域：`markMatterSeen` 的迟到响应带旧快照（m1 delivered 旧 updatedAt）不能覆盖刚归档的 m1（archived 新 updatedAt）；正常 seen 仍更新 lastSeenAt。`tests/client/round3-r5-client-order.spec.ts` 的 `it('BUG-766 a late markMatterSeen snapshot cannot clobber a newer archive (updatedAt merge)')`。
- 表示：markMatterSeen 改走同一个 `mergeMatters`（updatedAt 比较），不再整包 `publish(res.matters)`。
- 时序：close 与 seen 并发、seen 后到 → 最终 archived。
- 相反证据：BUG-735/751 测试绿；既有 seen/lastSeenAt 行为不变。

## 修复落地（2026-12-21）

- 变更：`client/contract/api.ts` 的 `markMatterSeen` 改走 `mergeMatters`。
- 回归：`tests/client/round3-r5-client-order.spec.ts` 的 BUG-766 it（修前红 → 修后绿）。
