---
status: 排查中
severity: P2
opened: 2026-12-25
source: audit
classes: [M4, M8]
---

# BUG-1061：`growth-proposals.json` 损坏时 `/api/cabinet.state` 静默投影为 `growthProposals: []` 且无 error 标记

> 严重级别：P2（RE-51 双投影/空态说谎：账本 corrupt/unreadable 与「没有任何能力建议」不可区分；UI 无法提示修复。R7 已给 memory proposals 加了 `memoryProposalsError`，growth 没有对应字段）｜发现：2026-12-25（Round-8 对抗审计 · r8-host-runtime）｜状态：排查中

## 抓法
同时写坏两份账本 → `handleGetState` 返回体对比。

## 现象与现场证据
```
state ok = true | memoryProposalsError = true | growthProposalsError = undefined
growthProposals = [] | memoryProposals = []
growthTelemetry = {"schemaVersion":1,"skills":{},"knowledge":{},"memories":{},"goldenDeliverables":[],"knowledgeGaps":[]}
```
（同一时刻 `memoryProposalsError === true`，而 growth 侧既无 error 标记，telemetry 也静默空表。）

## 根因（读码确认）
`host/growth-coordinator.ts:410-413` 的 `getActiveProposals()` 只认 `kind === 'ok'`，其余（corrupt/escaped/unreadable）一律 `[]`；`host/routes/state-and-seat.ts:481` 的 `toGrowthProposalViews(growth?.getActiveProposals() ?? [])` 没有 error 字段。`getTelemetry`/`loadGrowthTelemetry` 同理静默 EMPTY。R7 的 `selectMemoryProposalView`（`routes/shared.ts:174-188`）已建立「非 ok 必须带 error 布尔」的兄弟范式。

## 复现
1. 启动真实 harness（`mountRoster:true, reconcileRoster:true`）。
2. 把 `shared/growth-proposals.json` 与 `shared/memory-proposals.json` 都写成 `{ not json`。
3. 调 `handleGetState(...)` → body 中 `memoryProposalsError:true`，但 `growthProposals: []`、`growthProposalsError === undefined`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：照 `selectMemoryProposalView` 加 `selectGrowthProposalView(dataDir)` → `{growthProposals, growthProposalsError}`，`handleGetState` 返回该 error 布尔（UI 显示错误横幅）。代价：小；需 client 面板识别该字段。
- 方案 B：`getActiveProposals()` 改为抛出/返回 Result 让调用方区分；`handleGetState` 在 catch 里写 `growthProposalsError:true`。代价：中，改公开 API。
- 方案 C：只在 `growthTelemetry` 里加 error 位（最小）。代价：语义不完整。
