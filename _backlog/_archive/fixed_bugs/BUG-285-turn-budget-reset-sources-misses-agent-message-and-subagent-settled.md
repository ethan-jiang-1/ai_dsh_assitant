---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-285：`TURN_BUDGET_RESET_SOURCES` 漏收子代理续聊 `'agent-message'` 与 `'subagent-settled'`，致写盘计数跨轮累积提前撞墙

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（专事续问子代理触发的 `user/message` 使用 `'agent-message'` 来源，导致前轮写盘计数不被重置、下一轮首写即触发限额告警）｜发现：2026-12-04（源码深度审计（`ifc-hooks.ts`、`roster-bridge.ts` + 上游 `continuation-messages.ts`））｜状态：排查中

## 现象与现场证据

1. [ifc-hooks.ts](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts#L74-L85) `TURN_BUDGET_RESET_SOURCES` 仅包含 `user`、`cabinet-consult`、`DISPATCH_RESULT_SOURCE_KIND`、`schedule`。
2. [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L2539-L2560) 调用 `subagents.sendMessage` 不传自定义 source 时，上游 [continuation-messages.ts](../../../vendor/dsh/packages/subagent/subagent/src/continuation-messages.ts#L49) 发射 `source.kind === 'agent-message'`；原生子代理回传则发 `'subagent-settled'`。

## 根因（读码确认）

- `BUG-096` 补齐了 `schedule` 与 `派单回传`，遗漏 `SubagentManager` 续聊及原生回传使用的内置来源枚举。

## 复现

1. 在专事内首次派 `finance` 写 5 个文件，结束后再通过 `cabinet_ask` 向同一 `finance` 追问触发第 2 轮写第 1 个文件。
2. `writeBudget.currentCount(childSid)` 仍停在 5，首写即变成 6 触发限额或交互确认。

## 修复方案（候选，未选定）

- **方案 A**：将 `'agent-message'` 与 `'subagent-settled'` 纳入 `TURN_BUDGET_RESET_SOURCES`（并在 `user/message` 来源判定加测试覆盖）。
- **方案 B**：除显式注入消息来源外，也可在非 `internal` 工具回注的正常 `turn/start` 复位回合预算（代价：需区分用户轮次与审批后恢复同轮）。

## 修好定义

- 按 Slice 4 根因修复 `RosterBridge` 派单、子代理生命周期、专事状态机、轮转及日程编排竞态，补齐并发/混沌回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 4）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts) · [cabinet-service-contracts.spec.ts](../../../tests/host/cabinet-service-contracts.spec.ts) · [cabinet-host-hmr-safety.spec.ts](../../../tests/host/cabinet-host-hmr-safety.spec.ts) · [real-loop-replay-and-chaos.spec.ts](../../../tests/host/real-loop-replay-and-chaos.spec.ts)
- 验证结果：`pnpm test:spec` + HMR-safety & REAL composition replay/chaos suites；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
