---
status: 已修
severity: P1
opened: 2026-12-26
source: audit
classes: [M8, M12]
---

# BUG-1097：`noteDispatchToolResult` 读取不存在的 `ToolResultMessage.name` 致运行态死代码且误判 `verify_deliverable` 失败态

> 严重级别：P1（专席派单 Handoff Rail 的交付核验里程碑在运行态永不触发，且判定失败态字段有误）｜发现：2026-12-26（读码审计）｜状态：已修｜审查：agent — 独立 fresh-context 4-shot 对抗审阅复核后补齐同步派单 `settleSyncDispatchRecord` 里程碑保留、异常隔离与卸载退订断言｜去向：none（单源事件通道，无需新 Note）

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

## 修复方案（已选定方案 A）
- 已实施 **方案 A**：在 `CabinetHostService` 增加强类型 `VerificationOutcomeEvent` 与 `onVerificationOutcome` / `emitVerificationOutcome`（每监听者独立 `try/catch` 隔离，`src/index.ts` 重导出类型，`drainWrites` 清理监听集）；`verify-tool.ts` 在通过、失败（含 fenced 失败）与中止路径统一发结构化事件；`DispatchCoordinator.noteVerificationOutcome` 直接消费结构化字段并删除 `noteDispatchToolResult` 的盲 cast 与正则刮取；顺带修复 `settleSyncDispatchRecord` 覆盖旧快照导致同步派单里程碑丢失。

## 修好定义
- 值域：`verify_deliverable` 通过（含金额与引用 / 零金额零引用）、核验失败（`isError` 为 `false` 但 `ok: false`）、fenced 缺文件失败、信号中止（`aborted: true` 不误写失败步骤）均由 `tests/host/coordinator-failure-matrix.spec.ts` `records structured verify_deliverable pass/fail milestones on active dispatches and ignores aborts and terminal dispatches` 实测覆盖。
- 表示：彻底移除 `ToolResultMessage` 文本正则刮取与不存在的 `.name` 猜测，由 `verify-tool.ts` 单源产出结构化 `figuresCount` / `citationsCount` / `ok` / `aborted`（同 `it()` 断言 `交付核验通过（2 项金额 · 1 处引用）`、`交付核验通过`、`交付核验未通过`）。
- 时序：终态派单（`done` / `error` / `interrupted`）忽略迟到核验事件；同步派单 `settleSyncDispatchRecord` 读取最新 `this.dispatches.get(id)` 保留轮内里程碑；单个坏监听者抛错不阻塞 `verify_deliverable` 或其他监听者；`roster` fiber 卸载后自动退订不写过期状态（均在同一 `it()` 覆盖）。
- 相反证据：`git grep -n "noteDispatchToolResult\|交付核验通过\|交付核验未通过"` 确认全仓零残留引用与零旧断言冲突。
- 升维：已在架构与类型层完成 L1 升维（以强类型结构化 `VerificationOutcomeEvent` 替代事件边界 `unknown` 盲 cast 与文本正则刮取，消除同类错配的根因）。
- L1重构：删除 `DispatchCoordinator.noteDispatchToolResult` 与 `roster-bridge.ts` 对未强类型 `tool/result` 消息体的旁路解析，收敛到 `CabinetHostService.onVerificationOutcome` 单一强类型事实源。
