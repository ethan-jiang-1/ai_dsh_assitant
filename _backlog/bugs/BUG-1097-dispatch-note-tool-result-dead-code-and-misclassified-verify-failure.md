---
status: 排查中
severity: P1
opened: 2026-12-26
source: audit
classes: [M8, M12]
---

# BUG-1097：`noteDispatchToolResult` 读取不存在的 `ToolResultMessage.name` 致运行态死代码且误判 `verify_deliverable` 失败态

> 严重级别：P1（专席派单 Handoff Rail 的交付核验里程碑在运行态永不触发，且判定失败态字段有误）｜发现：2026-12-26（读码审计）｜状态：排查中

## 抓法
在 M2 实现级深研中对照上游 `vendor/dsh/packages/llm/llm/src/message.ts:198-205`（`ToolResultMessage` 契约）核查 [`packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts`](../../packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts) `:378-408` 与 [`packages/dsh-smart-assistant/src/host/roster-bridge.ts`](../../packages/dsh-smart-assistant/src/host/roster-bridge.ts) `:244-250`（关联调研 [M2](../research/261226-shape-data-and-evals/261226-02-agent-delegation-and-levers.md)）。

## 最早可拦截层
- 层：—

## 现象与现场证据
1. [`roster-bridge.ts`](../../packages/dsh-smart-assistant/src/host/roster-bridge.ts) `:250` 将 `event.data.message`（上游 `ToolResultMessage`，仅含 `role / source / toolCallId / content / isError? / id`，**无 `name` 字段**）传入 `this.dispatches.noteDispatchToolResult(sid, event.data.message)`。
2. [`dispatch-coordinator.ts`](../../packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts) `:387` 第一行判定 `if (payload.name !== 'verify_deliverable') return`，因此在真实运行态下**永远早退**（全仓 `tests/` 对 `交付核验通过` / `交付核验未通过` 零命中，导致此前未被发现）。
3. 同函数 `:393` 以 `const failed = payload.isError === true` 判定核验失败；但 [`verify-tool.ts`](../../packages/dsh-smart-assistant/src/host/verify-tool.ts) `:1239` 在核验不通过时返回 `{ ok: false, issues: [...] }` 且 `isError: false`，即便放行也会把失败核验误标为「交付核验通过」。

## 根因（读码确认）
`DispatchCoordinator` 在事件回调边界对未强类型的 `message: unknown` 做盲 cast，既假设了上游 `ToolResultMessage` 不存在的 `name` 字段，又依赖正则刮取渲染文本（`figures=(\d+)` / `citations=(\d+)`）与错误的 `isError` 语义，而非直接消费 `verify-tool.ts` 产生的结构化核验结果。

## 复现
1. 经 `cabinet_ask` 派发专席并触发 `verify_deliverable`（无论核验通过还是失败）。
2. 检查 `dispatches.json` 中对应记录的 `steps[]`：始终不会出现「交付核验通过」或「交付核验未通过」步骤。

## 修复方案（候选，未选定）
- 方案 A：在 `CabinetHostService` 增加结构化核验结果回调（如 `onVerificationOutcome`），由 `verify-tool.ts` 在核验完成后直接推送 `{ sessionId, seatId, ok, deliverableDir?, figuresCount, recomputedCount, citationsCount, receiptSha256? }`，`DispatchCoordinator` 订阅该结构化事件写 Handoff Rail 步骤并彻底删除 `noteDispatchToolResult` 的盲 cast 与文本正则刮取（代价：需补 host 集成测试覆盖通过与失败两条路径）。
- 方案 B：在 `roster-bridge.ts` 维护 `toolCallId -> toolName` 映射表并在 `noteDispatchToolResult` 改解析 JSON 结果体（代价：仍耦合工具文本序列化格式，不如方案 A 单源干净）。
