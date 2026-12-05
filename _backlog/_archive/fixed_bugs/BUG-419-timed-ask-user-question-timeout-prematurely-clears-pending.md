---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-419：定时 `ask_user_question` 超时转入 `continued` 时，宿主误把问题当「已回答」清空 `pendingQuestion` 并错误恢复委派状态

> 严重级别：P1（限时提问 120 秒未答恰恰是客厅内联芯片快批唯一可用的 `continued` 状态，但此时左栏看板、顶栏与进展板却全部撤掉「待你回答」告警，后台委派还谎称「问题已答复，继续执行」）｜发现：2026-12-05（读码交叉核对 `vendor/dsh` 确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm cdp:journeys`（8/8） + `pnpm walk:dirty`（全绿） + live CDP 实机探针全绿｜去向：none
> 可关闭：是

## 现象与现场证据
- 本包在 `cabinet-general` 中将 `tool-ask-user` 配为 `mode: timed`（默认 120 秒）。当专事内的幕僚调用 `ask_user_question` 向管理者提问而管理者在 120 秒内未作答时：
  1. DSH 原生机制会发出一条内容为 `{"pending":true,"callId":"..."}` 的 `tool/result`，把该问题从 `state: 'open'` 转为 **`state: 'continued'`**（依然悬而未决，且正是客厅事项卡 `matter-cards.ts:107` 开启原地芯片快批的前提条件）。
  2. 但此时宿主 `roster-bridge.ts` 把这条 `{ pending: true }` 的 `tool/result` 误判为「用户已作答」，立即删掉 `question:${callId}`、清空 `matter.pendingQuestion = false`；若在委派链路上还把 `waiting_approval` 错翻回 `running` 并追加步骤文案 `问题已答复，继续执行`。
  3. 紧接着 `handleMatterTurnEnd` 把 `pendingQuestion: false` 落盘，导致左栏 Action Board、侧栏角标与「进展与成果」全部撤除「待你回答 / 等你拍板」提醒，用户完全不知道还有问题悬而未决。

## 根因（读码确认）
- [`packages/dsh-smart-assistant/cordis.patch.yml`](../../../packages/dsh-smart-assistant/cordis.patch.yml) 第 79–82 行配置 `tool-ask-user` 为 `mode: timed`；[`vendor/dsh/packages/interaction/user-questions/src/projection.ts`](../../../vendor/dsh/packages/interaction/user-questions/src/projection.ts) 第 260–271、295–300 行明确 `{ pending: true }` 仅转为 `continued` 并保留在 `active[]`，直至收到 `source.kind === 'user-question-reply'` 的 `user/message`。
- [`packages/dsh-smart-assistant/src/host/roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts) 第 181–211 行在收到任意 `tool/result` 时无条件执行 `pendingSet?.delete('question:' + callId)`、`clearMatterPendingQuestion(sid)` 及 `maybeResumeRunningAfterInteraction(sid, 'answered')`，从未检查结果是否为 `pending: true`。
- [`packages/dsh-smart-assistant/src/host/matter-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/matter-coordinator.ts) 第 402 行 `handleMatterTurnEnd` 直接以 `pendingItems.length > 0` 覆盖 `pendingQuestion`，把所有仍处于 `continued` 的原生待答问题一并抹零。

## 复现
1. 在客厅触发打开一个专事（`cabinet_open_matter`），让专事内助手调用 `ask_user_question` 提问，用户留在客厅暂不回答。
2. 等待 120 秒限时到达，使 `tool-ask-user` 产生 `{"pending":true,"callId":"..."}` 并进入 `state: 'continued'`。
3. 观察左栏 Action Board、「进展与成果」与委派交接轨：`待你回答` 告警突然消失、事项变为普通已交卷/对话态（若为委派则出现虚假的「问题已答复，继续执行」），但原生问题实际尚未回答。

## 修复方案（候选，未选定）
- 方案 A（宿主严格对齐 DSH 原生 `userQuestions` 投影生命周期）：在 `roster-bridge.ts` 解析 `tool/result` 若含 `pending: true` 则保留 `question:${callId}` 且不触发 `clearMatterPendingQuestion` / `'answered'`，改在收到对应 `user-question-reply` 的 `user/message` 时清除；同时在 `matter-coordinator.ts` 的 `handleMatterTurnEnd` 与 `reconcileActiveMatters` 直接读取 `ctx.sessionProjections?.stateOf(session, 'userQuestions')?.questions.active.length > 0` 作为 `pendingQuestion` 的权威真相。代价：零影子状态、冷重启一致，仅新增对官方 `userQuestions` 投影的只读引用。
- 方案 B（宿主守卫 + 客户端合并原生 `userQuestions` 投影）：在方案 A 宿主修复基础上，客户端 `sidebar-slots.ts` / `action-board.ts` 也即时读取原生 `projectionsBySession[sid].values.userQuestions.active`。代价：UI 更新零轮询延迟，客户端多一处投影读取。

## 修好定义

- matter-coordinator 与 roster-bridge 在 ask_user_question 超时转入 continued（queuedReplyIds 未命中答复）时保留 pendingQuestion=true 与未决状态，不误当作已回答清空。

## 验收证据

- 收口归档卡片：[261205-bugs-395-424-systemic-remediation.md](../settled_issues/261205-bugs-395-424-systemic-remediation.md)（Slice 2 · Wave 2）
- 关联验证套件：[cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)、[real-loop-replay-and-chaos.spec.ts](../../../tests/host/real-loop-replay-and-chaos.spec.ts)
- 验证结果：全仓 `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm cdp:journeys`（8/8）、`pnpm walk:dirty`（4 视口全绿）与 fresh dev 实例实机 CDP 复测全部通过；`pnpm verify-notes-archive` 封条校验通过。
