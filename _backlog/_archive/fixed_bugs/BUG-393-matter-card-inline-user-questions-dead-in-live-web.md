---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-393：Web 实机下主场事项卡内联 `ui-user-questions` 芯片与「前往专项作答」按钮完全失效

> 严重级别：P1（专事在 `ask_user_question` 暂停待答时，主场事项卡内联拍板芯片与跳转按钮永不渲染）｜发现：2026-12-05（Charter 5 真实 Chrome CDP + `dsh-llm-replay` E2E 复现）｜状态：已修（归档）｜审查：agent — `pnpm check`（381/381 测试 + 17 门禁，Gate 7b 客户端 2996/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm pack-parity`（43 文件） + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据
- 读过：
  - [`packages/dsh-smart-assistant/cordis.patch.yml`](../../../packages/dsh-smart-assistant/cordis.patch.yml#L79-L80)
  - [`packages/dsh-smart-assistant/src/client/index.ts`](../../../packages/dsh-smart-assistant/src/client/index.ts#L23)
  - [`packages/dsh-smart-assistant/src/client/matter-cards.ts`](../../../packages/dsh-smart-assistant/src/client/matter-cards.ts#L21-L37)、[`matter-cards.ts`](../../../packages/dsh-smart-assistant/src/client/matter-cards.ts#L93-L122)
  - [`vendor/dsh/packages/interaction/tool-ask-user/src/index.ts`](../../../vendor/dsh/packages/interaction/tool-ask-user/src/index.ts#L18-L24)
  - [`vendor/dsh/packages/interaction/user-questions/src/projection.ts`](../../../vendor/dsh/packages/interaction/user-questions/src/projection.ts#L12-L35)
- 跑过：`runtime/tmp/scratch/charter-5/probe-4-suspects.mjs` 与 `probe-uq-and-intent.mjs`
- 看到输出：
  - 专事调用 `ask_user_question` 后，`matters.json` 已落盘 `pendingQuestion: true`，且切入专事页可见原生问题与推荐芯片；
  - 切回主场观察事项卡 DOM：仅显示 `待你回答` 标签与 `展开卷宗 →`，`uqBlocks: []`、`chips: []`、`openBtn: null`、`confirmBtn: null`（既无内联芯片也无「前往专项作答 →」按钮）。

## 根因（读码确认）
1. `cordis.patch.yml:79-80` 挂载 `@deepseek-ai/dsh-tool-ask-user` 时未配置 `config: { mode: 'timed' }`，按上游默认 `mode: 'legacy'` 阻塞模式运行（`tool-ask-user/src/index.ts:18-24`）；而上游 `userQuestions` 投影（`projection.ts:12-35`）仅追踪 `timed` 模式问题，`legacy` 阻塞调用永远不会进入 `userQuestions.active`。
2. `src/client/index.ts:23` 的 `inject` 列表未声明 `'sessions'` 与 `'remote'`，`ctx.get('sessions')` / `ctx.get('remote')` 无法保证绑定与订阅就绪。
3. `matter-cards.ts:107-122` 仅依赖 `firstNativeQ !== undefined` 才渲染 `dsha-uq-block`（包括非内联态下的「前往专项作答 →」按钮），未在 `firstNativeQ` 缺失时回退到 `matter.pendingQuestion`。

## 复现
1. 启动默认 Web 组合，让主场开启一个专事并令专事调用 `ask_user_question`（带选项及 `(推荐)`）。
2. 在主场查看该专事对应的 `dsha-matter-card` DOM。
3. 观察内联 `dsha-uq-block`、推荐芯片与「前往专项作答 →」按钮全部缺席。

## 修复方案（候选，未选定）
- 方案 A：在 `cordis.patch.yml`（及各档预设）为 `tool-ask-user` 配 `mode: 'timed'`，并在 `client/index.ts` 通过可选 `ctx.inject(['sessions', 'remote'], ...)` 注入 `sessions` 与 `remote` 投影/接口；同时在 `firstNativeQ` 尚未同步时由 `matter.pendingQuestion` 兜底展示「前往专项作答 →」。（代价：真正跑通原生芯片原地快批，但需确认超时续跑模式下提示词与技能适配。）
- 方案 B：保持 `tool-ask-user` 的 `legacy` 阻塞模式，由 `roster-bridge.ts` 从专事会话事件提取当前挂起的 `ask_user_question` 题目放进 `/api/cabinet.state` 并提供受鉴权路由回填 `ctx.userQuestions.answer`。（代价：保留阻塞式工具语义无超时副作用，但多一层 Cabinet 自有桥接状态。）

## 修好定义

- cabinet-general preset 启用 tool-ask-user timed 模式（同步刷新快照金样），client/index.ts 按需注入 sessions/remote 并提供 pendingQuestion 兜底跳转按钮。

## 验收证据

- 收口归档卡片：[261205-bugs-367-394-systemic-remediation.md](../settled_issues/261205-bugs-367-394-systemic-remediation.md)（Slice 4）
- 关联验证套件：[action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts) · [cabinet-composition.spec.ts](../../../tests/host/cabinet-composition.spec.ts) · [prompt-and-schema-snapshot.spec.ts](../../../tests/host/prompt-and-schema-snapshot.spec.ts)
- 验证结果：全仓 `pnpm check`（381/381 测试 + 17/17 门禁，Gate 7b 客户端 2996/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm pack-parity`（43 文件）、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`）、`pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty` 全绿。
