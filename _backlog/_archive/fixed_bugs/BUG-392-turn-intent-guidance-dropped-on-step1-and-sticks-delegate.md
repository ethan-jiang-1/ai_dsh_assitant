---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-392：`agent/pre-step` 扫描 `ownEvents()` 导致首步与单步轮次漏注 `[Turn Intent Guidance]` 且 `delegateSeatId` 卡死在服务端与 UI

> 严重级别：P1（输入框选定的「深想」与「请 XX 幕僚」首步/单步失灵，且单次指定幕僚在轮次结束后仍卡在 UI 与服务端）｜发现：2026-12-05（Charter 5 真实 Chrome CDP + `dsh-llm-replay` E2E 复现）｜状态：已修（归档）｜审查：agent — `pnpm check`（381/381 测试 + 17 门禁，Gate 7b 客户端 2996/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm pack-parity`（43 文件） + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据
- 读过：
  - [`packages/dsh-smart-assistant/src/host/brain-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts#L145-L190)
  - [`packages/dsh-smart-assistant/src/host/service.ts`](../../../packages/dsh-smart-assistant/src/host/service.ts#L516-L537)
  - [`packages/dsh-smart-assistant/src/client/composer-controls.ts`](../../../packages/dsh-smart-assistant/src/client/composer-controls.ts#L58-L89)
  - [`vendor/dsh/packages/core/agent-loop/README.md`](../../../vendor/dsh/packages/core/agent-loop/README.md#L120)
- 跑过：
  - `runtime/tmp/scratch/charter-5/probe-more-bugs.mjs`（新会话选中「深想 + 财务与数据官」发送单步消息）
  - `runtime/tmp/scratch/charter-5/probe-uq-and-intent.mjs`（2 步 Turn 1 `cabinet_open_matter`）
  - `runtime/tmp/scratch/charter-5/probe-4-suspects.mjs`（多步 Turn 1 后的 Turn 2）
- 看到输出：
  - 单步 Turn 1 结束后会话日志 `session.v4.jsonl` 中 `guidanceCount: 0`（`[Turn Intent Guidance]` 完全未注入），且 UI DOM 仍显示 `'财请 财务与数据官'`、`/api/cabinet.state` 仍保留 `{ depthMode: 'deep', delegateSeatId: 'finance' }`；
  - 2 步 Turn 1 中，第 1 步（`cabinet_open_matter` 工具调用）未注入 `[Turn Intent Guidance]`，直至第 2 步（`seq: 23`）才在工具调用之后滞后注入；
  - 多步 Turn 1 紧接 Turn 2 再选 `财务与数据官` 时，Turn 2 第 1 步命中 `lastGuidedTurnSeq === latestUserSeq` 再次被跳过，等待超过 7 秒后 DOM 与 API 仍卡死在 `delegateSeatId: 'finance'`。

## 根因（读码确认）
上游 `agent-loop`（`vendor/dsh/packages/core/agent-loop/README.md:120`）在 **`agent/pre-step` 触发时尚未把本轮新接收的 `user/message` 写入 `agent.session.ownEvents()`**（新消息此时位于钩子入参 `payload.messages` 中）。而 `brain-hooks.ts:145,166-175` 忽略 `_payload`，坚持倒序扫描 `agent.session.ownEvents()` 取 `latestUserSeq`：
1. 新会话 Turn 1 Step 1 时 `ownEvents()` 无用户消息，`latestUserSeq === 0`，直接跳过 `consumeTurnGuidance`（单步轮次全丢，多步轮次延迟到工具调用后的 Step 2 才注入）；
2. 若多步 Turn 1 的 Step 2 消费了 Turn 1 的 `user/message` `seq`，Turn 2 Step 1 扫 `ownEvents()` 仍只能看到 Turn 1 的旧 `seq`，命中 `service.ts:517` 的去重条件返回 `undefined`，再次漏注且不清除一次性 `delegateSeatId`；
3. `ComposerControls` 缺少轮次结束后刷新 `turnIntentBySession` 的订阅，导致服务端清除后 UI 也需被动等待 6 秒轮询。

## 复现
1. 启动隔离 Web 实例并打开全新主理人会话，在输入栏勾选「深想」并选「请 财务与数据官」。
2. 发送一条单步消息（如「请帮我核算一下这季度的毛利率」）。
3. 核对 `session.v4.jsonl` 无 `[Turn Intent Guidance]`，且轮次结束后 UI 按钮与 `/api/cabinet.state` 仍卡在 `delegateSeatId: 'finance'`。

## 修复方案（候选，未选定）
- 方案 A：在 `brain-hooks.ts:bindPreStepDelta` 改为读取 `agent/pre-step` 入参 `payload.turn` 与 `payload.messages`（检测本批是否存在 `source.kind === 'user'` 消息）并按 `turn`（或 `turn:step`）去重，同时在轮次完成时触发客户端刷新 `turnIntentBySession`。（代价：首步 100% 精准注入并即时清掉一次性 `delegateSeatId`；需验证 `payload.turn` 在断点恢复/分叉后严格单调。）
- 方案 B：在 `agent/pre-step` 判断 `step === 1` 且 `payload.messages` 含人类用户消息时直接消费引导并在 `step === 1` 完成后清理一次性 `delegateSeatId`。（代价：键逻辑更简单，但若 Step 1 在落盘前被中止重试需注意保留引导状态。）

## 修好定义

- agent/pre-step 从 payload.messages + pending human turns 计算 turnIdx 保障首步注入 [Turn Intent Guidance] 并由 Composer 订阅 turn end 自动刷新清除。

## 验收证据

- 收口归档卡片：[261205-bugs-367-394-systemic-remediation.md](../settled_issues/261205-bugs-367-394-systemic-remediation.md)（Slice 2）
- 关联验证套件：[real-loop-replay-and-chaos.spec.ts](../../../tests/host/real-loop-replay-and-chaos.spec.ts)
- 验证结果：全仓 `pnpm check`（381/381 测试 + 17/17 门禁，Gate 7b 客户端 2996/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm pack-parity`（43 文件）、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`）、`pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty` 全绿。
