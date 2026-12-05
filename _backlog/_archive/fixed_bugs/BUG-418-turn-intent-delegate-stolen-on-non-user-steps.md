---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-418：输入栏单次「幕僚点将」与「深想」指引会在非用户步骤（Step 2+ / 后台回流）被偷消费，或在请求中断重试后永久失效

> 严重级别：P1（用户在输入栏显式点将某位幕僚，还没来得及发消息就被后台回调偷消费、或错误触发到无关回调轮；请求失败重试时点将与深想指引被去重吞掉）｜发现：2026-12-05（读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm cdp:journeys`（8/8） + `pnpm walk:dirty`（全绿） + live CDP 实机探针全绿｜去向：none
> 可关闭：是

## 现象与现场证据
- 场景 1（非用户步偷消费点将）：主理人已有至少 1 轮历史对话，后台另有幕僚任务在跑（或当前轮正处于 Step 2 前）。用户在输入栏选中 `请 财务与数据官`（`delegateSeatId: 'finance'`）准备提问，尚未按回车前后台回调到达唤醒会话（`source.kind === 'cabinet-dispatch-result'`，`pendingUserCount === 0`）或前序轮进入 Step 2。宿主 `agent/pre-step` 误把这次非用户步当成人类提问，当场把一次性 `delegateSeatId` 消费并删除，反而给无关回调注入了「委派给财务」指引；等用户按下回车时，真正的问题完全没有带上点将指引，输入栏按钮也被刷新重置回 `幕僚：自动`。
- 场景 2（中断重试失效）：若用户在 `agent/request` 阶段中止或网络报错（`user/message` 尚未写入 `ownEvents()`），重新发送同一轮请求时算出完全相同的去重键 `user-turn:N`，导致本轮的「深想」与点将指引全部被跳过。

## 根因（读码确认）
- [`packages/dsh-smart-assistant/src/host/brain-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts) 第 173–197 行：计算 `humanTurnIndex = ownUserCount + pendingUserCount`，仅校验 `if (humanTurnIndex > 0)` 而未校验 **`pendingUserCount > 0`**。只要历史已有至少 1 条人类消息（`ownUserCount >= 1`），后续任何非人类消息步（Step 2+、`cabinet-dispatch-result` 后台回流）都会满足 `humanTurnIndex > 0` 并触发 `host.consumeTurnGuidance(...)`。
- [`packages/dsh-smart-assistant/src/host/service.ts`](../../../packages/dsh-smart-assistant/src/host/service.ts) 第 572–593 行：在 `agent/pre-step`（早于 `user/message` 真正落盘）就急切清除 `delegateSeatId` 并写入 `lastGuidedTurnSeq.set(sessionId, 'user-turn:<count>')`；若本步中止未提交 `user/message`，重试时 `ownUserCount + pendingUserCount` 仍等于原序号，直接命中去重早退。

## 复现
1. 在已有 ≥1 轮人类对话的主理人客厅中，先触发任意后台专席任务；任务运行期间，在输入栏下拉选择 `请 财务与数据官`。
2. 暂不回车，等待后台任务回流唤醒客厅（或在任意多步工具轮的 Step 1 执行中提前选择点将）。
3. 观察日志与输入栏：后台回调/Step 2 消费并清除了 `delegateSeatId`，随后输入栏重置回 `幕僚：自动`；用户真正发出消息时不含点将指引。

## 修复方案（候选，未选定）
- 方案 A（强制门控 `pendingHuman.length > 0` + 按待发人类消息 `message.id` 去重并在 `user/message` 落盘时扣减一次性点将）：仅当本步 `payload.messages` 中存在真实人类消息（`source.kind === undefined || source.kind === 'user'`）时才注入指引，以 `pendingHuman.map(m => m.id)` 作为去重键，并把清除一次性 `delegateSeatId` 延后到 `user/message` 提交（或监听 `payload.signal` 中止回滚）。代价：需补一条极轻的 `user/message` 清理钩子，彻底根除偷消费与中止丢意图。
- 方案 B（最小补丁：加 `pendingUserCount > 0` 并用 `turn:${payload.turn}:${humanTurnIndex}` 建键）：立刻挡住 Step 2+/后台回流偷消费与重试键碰撞。代价：若请求在 `pre-step` 后中途 abort，单次 `delegateSeatId` 仍会被提前消费。

## 修好定义

- brain-hooks.consumeTurnGuidance 强门控 pendingHuman.length > 0 且按 message.id 去重消费，同时在请求中止回滚并支持重新注入，杜绝后台回流或 Step 2+ 偷消费单次指令。

## 验收证据

- 收口归档卡片：[261205-bugs-395-424-systemic-remediation.md](../settled_issues/261205-bugs-395-424-systemic-remediation.md)（Slice 2 · Wave 2）
- 关联验证套件：[real-loop-replay-and-chaos.spec.ts](../../../tests/host/real-loop-replay-and-chaos.spec.ts)、[cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)
- 验证结果：全仓 `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm cdp:journeys`（8/8）、`pnpm walk:dirty`（4 视口全绿）与 fresh dev 实例实机 CDP 复测全部通过；`pnpm verify-notes-archive` 封条校验通过。
