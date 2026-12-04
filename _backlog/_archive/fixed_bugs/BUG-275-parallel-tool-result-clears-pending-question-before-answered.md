---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-275：同轮并发工具调用中任一 `tool/result` 无条件清零 `matter.pendingQuestion`，令未回答的 `ask_user_question` 提前熄灭状态

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（`session/event` 监听器对所有 `tool/result` 一视同仁调用 `clearMatterPendingQuestion(sid)`，未检查剩余待答列表或工具名）｜发现：2026-12-04（源码深度审计（`packages/dsh-smart-assistant/src/host/roster-bridge.ts`））｜状态：排查中

## 现象与现场证据

1. [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L334-L342) 收到任意 `tool/result` 时执行 `this.pendingInteractions.get(sid)?.delete("question:" + callId)` 并无条件调用第 339 行 `this.clearMatterPendingQuestion(sid)`。
2. 同文件的 `maybeResumeRunningAfterInteraction`（第 1010 行）明确先检查 `remaining.size > 0`，第 339 行却未作判断。

## 根因（读码确认）

- 默认假定每一步只有一个工具调用完成，忽略模型同轮并发 `ask_user_question` + 其他只读/写工具的场景。

## 复现

1. 专事内模型同一步发出 `ask_user_question`（`callId=q1`）与 `read`（`callId=r1`）。
2. `read` 先完成发出 `tool/result`，观察 `matters.json` 中该专事 `pendingQuestion` 立即被置 `false`。

## 修复方案（候选，未选定）

- **方案 A**：仅当 `this.pendingInteractions.get(sid)` 中已不存在任何 `question:*` 前缀条目（或本次就是最后一个提问返回）时才调用 `clearMatterPendingQuestion(sid)`。
- **方案 B**：按 `toolName === 'ask_user_question'` 匹配并结合剩余问题计数共同决定（代价：仅多一行前缀检查）。

## 修好定义

- 按 Slice 4 根因修复 `RosterBridge` 派单、子代理生命周期、专事状态机、轮转及日程编排竞态，补齐并发/混沌回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 4）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts) · [cabinet-service-contracts.spec.ts](../../../tests/host/cabinet-service-contracts.spec.ts) · [cabinet-host-hmr-safety.spec.ts](../../../tests/host/cabinet-host-hmr-safety.spec.ts) · [real-loop-replay-and-chaos.spec.ts](../../../tests/host/real-loop-replay-and-chaos.spec.ts)
- 验证结果：`pnpm test:spec` + HMR-safety & REAL composition replay/chaos suites；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
