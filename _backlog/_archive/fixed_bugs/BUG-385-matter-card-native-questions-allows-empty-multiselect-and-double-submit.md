---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-385：`MatterCard` 内联 `ui-user-questions` 允许 `multiSelect` 空选提交，且不检查 `inbox` 排队态致二次点击触发 `REPLY_QUEUED`

> 严重级别：P1（主场事项卡原生芯片拍板流可提交空答案，且提交后按钮不消解导致重复点击报错）｜发现：2026-12-05（Charter 4 源码审计 + `vitest` 复现）｜状态：已修（归档）｜审查：agent — `pnpm check`（381/381 测试 + 17 门禁，Gate 7b 客户端 2996/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm pack-parity`（43 文件） + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据
- 读过：
  - [`packages/dsh-smart-assistant/src/client/matter-cards.ts`](../../../packages/dsh-smart-assistant/src/client/matter-cards.ts#L21-L37)、[`matter-cards.ts`](../../../packages/dsh-smart-assistant/src/client/matter-cards.ts#L94-L122)
  - [`vendor/dsh/packages/client/ui-user-questions/src/client/index.ts`](../../../vendor/dsh/packages/client/ui-user-questions/src/client/index.ts#L319-L330)
  - [`vendor/dsh/packages/client/ui-user-questions/src/client/QuestionComposer.tsx`](../../../vendor/dsh/packages/client/ui-user-questions/src/client/QuestionComposer.tsx#L338-L348)
- 跑过：`pnpm exec vitest run --config runtime/tmp/scratch/charter-4/vitest.config.ts runtime/tmp/scratch/charter-4/repro.spec.ts`
- 看到输出：
  - `multiSelect: true` 且无 `(推荐)` 选项时，未点任何芯片但 `dsha-turn-matter-uq-confirm-call-uq-1` 仍为启用状态，点击即发出 `{ answers: [{ id: 'q-scope', selected: [] }] }`；
  - `remote.userQuestions.answer` 成功返回 `{ ok: true, value: true }` 后（回复已进入 `inbox['next-turn']`），卡片按钮仍保持可点击，再次点击即触发 `REPLY_QUEUED` 报错。

## 根因（读码确认）
1. `matter-cards.ts:95` 的 `canConfirmUq` 仅判断 `(q.options?.length ?? 0) > 0 || (uqCustom[k] ?? '').trim() !== ''`。对于没有预选 `(推荐)` 项或被用户取消全部勾选的 `multiSelect: true` 问题，`picked` 为空数组 `[]`，但按钮依然放行空选提交（原生 `QuestionComposer.tsx` 通过 `answered(draft)` 拦截此情况）。
2. 上游 `remote.userQuestions.answer` 成功后会把回答投递进 `agent.inbox`（`source.kind === 'user-question-reply'`），而 `userQuestions` 投影在代理真正消费前仍停留在 `state: 'continued'`。`useNativePendingQuestions`（第 21–37 行）不像原生 `ui-user-questions/src/client/index.ts:319-330` 那样订阅 `inbox` 过滤已排队的 `callId`，且 `submitNativeQuestions` 既无本地已提交遮罩也无成功 Toast，导致连续或稍慢场景下再次点击撞上 `REPLY_QUEUED`。

## 复现
1. 专事发出含 `multiSelect: true`（无推荐项）的 `ask_user_question` 问题。
2. 在主场事项卡上不勾选任何选项直接点击「确认决定」，观察前端发出了 `selected: []` 空数组。
3. 在单选或多选回答提交成功、但专事代理尚未消化 `inbox` 消息前再次点击「确认决定」，观察报错 `REPLY_QUEUED`。

## 修复方案（候选，未选定）
- 方案 A：在 `canConfirmUq` 前按题计算 `selected`，要求每题 `selected.length > 0 || custom.trim() !== ''`；同时让 `useNativePendingQuestions` 订阅 `projections.faceOf('inbox')` 过滤已存在 `user-question-reply` 的 `callId`（无 `inbox` 面时以本地 `submittedCallIds` 兜底），提交成功弹 Toast。（代价：与原生 `ui-user-questions` 语义完全对齐，零后端改动。）
- 方案 B：对 `multiSelect` 问题若无已选芯片则禁用确认按钮，并对已成功提交的 `callId` 立即切换为「已提交，等待专席处理」占位态。（代价：实现更简洁，但若其他标签页已作答则不如订阅 `inbox` 投影同步及时。）

## 修好定义

- MatterCard 要求多选与自定义均非空才可确认，并同时订阅 inbox 与局部 submitted 列表屏蔽已排队 reply 防止二次点击。

## 验收证据

- 收口归档卡片：[261205-bugs-367-394-systemic-remediation.md](../settled_issues/261205-bugs-367-394-systemic-remediation.md)（Slice 4）
- 关联验证套件：[action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts)
- 验证结果：全仓 `pnpm check`（381/381 测试 + 17/17 门禁，Gate 7b 客户端 2996/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm pack-parity`（43 文件）、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`）、`pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty` 全绿。
