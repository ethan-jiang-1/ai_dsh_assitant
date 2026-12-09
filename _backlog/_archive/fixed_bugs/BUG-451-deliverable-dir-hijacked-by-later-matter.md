---
status: 已修
severity: P1
opened: 2026-12-07
---

# BUG-451：交付目录所有权仅按 `matter.deliverableDirs` 声明裁决，导致后建专事抢占成果、原主专事丢交付卡死

> 严重级别：P1（跨专事成果串台：原主专事丢失交付物卡在未交卷，无关专事混入他人的交付物与待决项）｜发现：2026-12-07（用户截图反馈 + 实查 live `/api/cabinet.state` + 读码确认）｜状态：已修 ｜ 审查：agent — 根因证据、回归测试、`pnpm check` 与 `pnpm cdp:journeys` 均通过 ｜ 去向：none

## 现象与现场证据

- 用户截图与实时查询 `GET /api/cabinet.state` 证实：`mtr-d1e5e5b8-a`（户外Party采购方案，`createdAt: 2026-11-30`）产出的 `deliverables/2026-12-01-outdoor-party-procurement` 被晚两天创建的 `mtr-a169b777-a`（芭比主题派对策划，`createdAt: 2026-12-03`）占据，原主 `deliverableDirs` 为 `[]`，且后者混入前者的 3 条采购待定项。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/host/matter-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/matter-coordinator.ts) `dirOwners()` 仅扫描既有 `matter.deliverableDirs`，不采信派单记录（`dispatches`）与本会话工具观察到的直接归属，也未把当前候选专事纳入裁决；当 `eligible`（`createdAt <= dirDate`）为空时直接回退给后建专事，令后建专事独占早于其创建日的目录并永久拦截原主。

## 复现

1. 专事 A（建于 `2026-11-30`）对应 `deliverables/2026-12-01-*`，但尚未写入 A 的 `deliverableDirs`。
2. 专事 B（建于 `2026-12-03`）因跨引用将该目录记入 B 的 `deliverableDirs`。
3. 后续 `reconcileActiveMatters` 或回合结束时，A 被 `ownedDeliverableDirs` 永久拒收，B 持续保留该目录。

## 修复方案（选定）

- 在 `matter-coordinator.ts` `dirOwners()` 中建立分层所有权裁决：
  1. Tier 1a 派单归属（`getDispatches()` 中 `matterId + deliverableDir`，同时受日期护栏约束以防历史误打标派单反向抢占旧专事成果）；
  2. Tier 1b 本会话工具直接观察归属（`observedDeliverableDirs(matter.sessionId)`）；
  3. Tier 2 持久声明与当前候选声明裁决：当存在早于目录前缀日期（`> 1` 个自然日时区容错）的其他专事时，拒绝后建专事对历史日期目录的被动认领；
  4. `reconcileActiveMatters` 当专事因剔除错挂目录而无活交付物时，同步清掉其残留的 `source === 'deliverable'` 待决项。

## 修好定义

1. 后建专事不得在存在更早专事时被动占住早于自身创建日 `>1` 天的交付目录；已有错挂目录经一次 `reconcileActiveMatters` 自动剔除。
2. 原主专事通过派单归属或自身工具事件可正常取回其交付目录；历史上误打标到后建专事的派单也不得反抢更早专事的成果。
3. 回归测试覆盖「派单归位 + 后建剔除」「历史误标派单不抢占」「单专事带历史日期目录工具呈现仍放行」及 `BUG-439` 原用例。

## 验收证据

- `tests/host/matter-reconcile-and-routine-rmw.spec.ts` 新增 `BUG-451` 双用例（通过）；`tests/host/cabinet-host-and-roster.spec.ts` 原有 `present` 用例保持全绿。
- `docs/contracts/data-model.md` 同 diff 更新 `deliverableDirs` 归属裁决契约。
- `pnpm start --fresh` 后实查 live `/api/cabinet.state` 确认 `mtr-a169b777-a` 剔除 `2026-12-01-outdoor-party-procurement`，`mtr-0935c6f8-3` 不再抢占 `2026-12-03-rd-cost-roi`；`pnpm check` 与 `pnpm cdp:journeys` 全绿。
