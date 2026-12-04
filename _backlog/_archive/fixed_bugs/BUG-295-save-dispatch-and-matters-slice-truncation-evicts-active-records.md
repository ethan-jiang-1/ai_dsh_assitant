---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-295：`saveDispatchRecords` 与 `saveMatters` 按插入顺序 `.slice(-N)` 裁切，超 50 条派单或 200 条事项后从盘静默删掉早期活跃项

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（原位更新保留早期活跃条目在数组下标 0 处，一旦后续累计满定额即被尾部截断整条抹除）｜发现：2026-12-04（源码深度审计（`packages/cabinet-core/src/roster/dispatches.ts`、`matters.ts`））｜状态：排查中

## 现象与现场证据

1. [dispatches.ts](../../../packages/cabinet-core/src/roster/dispatches.ts#L88-L90) `records.slice(-MAX_DISPATCH_RECORDS)`（上限 50）。
2. [matters.ts](../../../packages/cabinet-core/src/roster/matters.ts#L168-L179) `upsertMatter` 原位保留原下标，而 `saveMatters` 截断 `matters.slice(-MAX_MATTERS)`（上限 200）。

## 根因（读码确认）

- 容量驱逐未优先保留非终态/未归档记录，仅以插入排序尾切。

## 复现

1. 创建处于 `waiting_approval` 的 `dsp-1`，后续再新建完成 50 条 `dsp-2..51`：`dispatches.json` 将 `dsp-1` 永久踢出。
2. 同理创建活跃 `m-1` 后新建并归档 200 条后续专事：`m-1` 从 `matters.json` 消失。

## 修复方案（候选，未选定）

- **方案 A**：优先全量保留所有活跃/未归档（`running`/`waiting_approval`、`status !== 'archived'`）记录，仅在已终结/已归档记录内部按 `updatedAt` 淘汰最旧项。
- **方案 B**：在 `upsertMatter` 与派单写入时按 `updatedAt` 排序后再行分层淘汰（代价：微调数组展示序，需确保 UI 不依赖创建序）。

## 修好定义

- 按 Slice 4 根因修复 `RosterBridge` 派单、子代理生命周期、专事状态机、轮转及日程编排竞态，补齐并发/混沌回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 4）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts) · [cabinet-service-contracts.spec.ts](../../../tests/host/cabinet-service-contracts.spec.ts) · [cabinet-host-hmr-safety.spec.ts](../../../tests/host/cabinet-host-hmr-safety.spec.ts) · [real-loop-replay-and-chaos.spec.ts](../../../tests/host/real-loop-replay-and-chaos.spec.ts)
- 验证结果：`pnpm test:spec` + HMR-safety & REAL composition replay/chaos suites；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
