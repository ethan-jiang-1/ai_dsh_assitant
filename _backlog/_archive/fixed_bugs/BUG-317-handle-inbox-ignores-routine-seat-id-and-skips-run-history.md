---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-317：`POST /api/cabinet.inbox` 拆解来件无视匹配例程的 `seatId` 且不更新例程运行历史状态

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P2（点击收件箱「交给主理人拆解」始终唤醒 `primary`（无 `cabinet_calc` 权限）而不转交给例程声明席（如 `finance`），流程规则卡片也永显示「尚未运行」）｜发现：2026-12-04（源码深度审计（`packages/dsh-smart-assistant/src/host/cabinet-routes.ts`））｜状态：排查中

## 现象与现场证据

1. [cabinet-routes.ts](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L1044-L1075) 仅取 `resolvePrimarySeat` 后拿 `inboxRoutine = roster.findEnabledInboxRoutine()` 的提示词发进 `primarySid`，未路由至 `inboxRoutine.seatId`（如启用 `finance` 的财务分析例程），也未记录 `lastRunAt`/`lastTrigger`/`lastSummary`（对比 `runRoutineNow`）。

## 根因（读码确认）

- `handleInbox` 独立拼装提示词并只写主会话，未对齐例程执行链的席位路由与运行状态落盘。

## 复现

1. 向 `inbox/` 投递 `.csv` 文件并在 Dock 点「交给主理人拆解」。
2. 观察始终仅唤醒主会话而未记录 `inboxRoutine` 的最近运行记录。

## 修复方案（候选，未选定）

- **方案 A**：若匹配到 `inboxRoutine` 且其非主理人有效启用席（或明确需要转交），按统一例程/派单机制记录 `lastRunAt`/`lastTrigger`（或在主理人引导中明确交接目标席）。
- **方案 B**：明确在 UI 按钮与提示文案标明由主理人统一收单再自行决定是否 `cabinet_ask`，并在命中 `inboxRoutine` 时补写例程 `lastTrigger` 留痕（代价：最小改动保持客厅入口一致）。

## 修好定义

- 按 Slice 5 根因修复例行任务日程同步、收件箱监听/拆件、HTTP 路由读写锁与校验及诊断/名册边界，补齐核心与宿主回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 5）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [bug-157-inbox-watcher.spec.ts](../../../tests/host/bug-157-inbox-watcher.spec.ts) · [observability.spec.ts](../../../tests/host/observability.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (5/5 Slice 5 suites, 48/48)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
