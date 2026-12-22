---
status: 已修
severity: P2
opened: 2026-12-22
source: audit
---

# BUG-879：`selectActiveGrowthProposals` 的 `.slice(-8)` 截掉最老的 pending：第 9 条起在 state/growth 路由里永久消失

> 严重级别：P2（pending 可 confirm/dismiss，但第 9 条最老的 pending 没有 UI 入口、没有其它 HTTP 读口，`getAllProposals` 无调用方）｜发现：2026-12-22（Round-5 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round5-s8-memory-boundaries.spec.ts 23/23 绿（修前 13 红），fresh-context 对抗复核 PASS ｜ 去向：none

## 抓法

Round-5 边界探针：造 9 条 pending growth proposal，调 `selectActiveGrowthProposals`（即 `getActiveProposals()`），看返回长度与缺失 id。

```
node_modules/.bin/tsx runtime/tmp/scratch/round5/leftovers/probe-core-boundaries.ts
```

## 现象与现场证据

```
C3-active-9-pending {"input":9,"visible":8,"visibleIds":["gp-1","gp-2","gp-3","gp-4","gp-5","gp-6","gp-7","gp-8"]}
```

- 源码：`packages/dsh-smart-assistant/src/core/growth/proposals.ts:296-311` 在 pending+recent applied 过滤后 `.slice(-8)`（`:310`）；`getActiveProposals()` 是 `host/growth-coordinator.ts:389` → `host/routes/state-and-seat.ts:506`、`host/routes/growth-routes.ts:170/200/229` 的唯一 active 投影；`getAllProposals()` 没有 HTTP 调用方。
- 合同：`docs/contracts/data-model.md:14`「`pending` 可 `confirm`（`skill`/`knowledge`/`prune`/`rule`）与 `dismiss`」；BUG-812 的修复明确保护**所有** pending 不被淘汰。

## 根因（读码确认）

活跃提案投影对全表（含 pending）取了尾部 8 条，pending 没有单独配额或分页；写入保留的 pending 永远回不到界面。

## 复现

1. 造 9 条 pending `GrowthProposalRecord`（createdAt 升序），`saveGrowthProposals`（BUG-812 后保留全部 pending）。
2. 调 `selectActiveGrowthProposals(records)`。
3. 返回 8 条、缺 `gp-0`；`/api/cabinet.state` 与 growth 路由都没有它。

## 修复方案（候选，未选定）

- 方案 A：pending 永不 cap（照 `selectActiveMemoryProposals`：pending 全取、只裁最近 applied）。代价：pending 堆积时 payload 变大。
- 方案 B：先排 pending 再 applied，只 `applied.slice(-8)`。代价：pending 仍无界。
- 方案 C：pending 优先 + 返回 `pendingTotal/hasMore`，客户端给「显示更多」。代价：客户端要加 affordance。

## 修好定义

- 值域：9 条 pending 的 `selectActiveGrowthProposals` 返回全部 9 条（第 9 条不被 `.slice(-8)` 截掉）。`it('BUG-879 值域: 9 条 pending 全部可见')`
- 表示：applied 收据仍只保留最近 8 条（截断只降在非 pending 上）。`it('BUG-879 表示: applied 收据仍限 8 条')`
- 时序：pending 新增到第 9 条仍可见；pending 永不被裁。`it('BUG-879 时序: 新增 pending 不被截')`
- 相反证据：BUG-812 的「pending 不被淘汰」与 data-model.md:14 pending 可 confirm/dismiss。
