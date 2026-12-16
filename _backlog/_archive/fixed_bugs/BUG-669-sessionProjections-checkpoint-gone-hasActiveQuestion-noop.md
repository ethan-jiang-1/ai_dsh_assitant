---
status: 已修
severity: P1
opened: 2026-12-16
---

# BUG-669：0.3.0 移除 `sessionProjections.checkpoint()`，`hasActiveQuestion` 静默 no-op——等人工回答的事项可能被自动结算/归档

> 严重级别：P1（静默逻辑错误：读 API 升级后 typeof 守卫静默降级，事项自动结算面可能在「等待主人回答」时误判为「无活动提问」）｜发现：2026-12-16（读码审计 + vendor 对照，第一手复核）｜状态：已修（修复结论：hasActiveQuestion 迁移至 getProjections(session,['userQuestions']) wire 视图，抽纯函数 hasActiveProjectionQuestion；回归测试 5/5、matter/observability 21/21、typecheck/lint 绿）｜审查：agent — diff 复核通过（纯函数化 + 形状收窄 + try/catch 防御），回归测试 5/5 与既有 matter/observability 21/21 绿｜去向：none

## 现象与现场证据

- 插件侧（第一手读码，[`packages/dsh-smart-assistant/src/host/matter-coordinator.ts:461-479`](../../packages/dsh-smart-assistant/src/host/matter-coordinator.ts#L461-L479)）：
  ```ts
  private hasActiveQuestion(sessionId: string): boolean {
    if (this.hasPendingQuestionInteraction(sessionId)) return true
    const proj = getOptionalCtxService(this.ctx, 'sessionProjections') as {
      checkpoint?: (session: unknown) => Record<string, { readonly val?: unknown } | undefined>
    } | undefined
    if (typeof proj?.checkpoint !== 'function') return false   // ← 0.3.0 下永远走这里
    ...
    const state = proj.checkpoint(live.session).userQuestions?.val as { questions?: { active? } ... }
  ```
- vendor 侧（第一手读码）：`vendor/dsh/packages/session/session-projection/src/index.ts` 的服务公开方法集为 `stateOf / onChanged / onEventChanged / getProjections(:561) / snapshot(:588, deprecated) / snapshotData(:599, deprecated) / summaryKeys(:615) / getProjectionsFromCache(:649)`——**全文件无 `checkpoint(` 方法**（grep 仅命中注释）；0.3.0 的公开读 API 是 `getProjections(subject, keys?) → { asOfSeq, values, meta }`，投影值在 `values[key]`，不再是旧形状 `checkpoint(session).key.val`。
- 后果链：`hasActiveQuestion` 只剩插件自记的 `hasPendingQuestionInteraction` 一条路；凡是经原生 ask-user（`tool-ask-user` / `ctx.userQuestions`）提出、插件未登记 `question:` 交互的活动提问，会被判为「无活动提问」→ 事项（matter）自动结算/摘要路径照常推进 → **正在等主人回答的事项被提前 settle/归档**。无报错、无日志，纯静默。

## 根因（读码确认）

0.2.2 → 0.3.0 把 `sessionProjections` 的读 API 从 `checkpoint(session)` 换成 `getProjections(subject, keys)`（旧名仅剩 deprecated 的 `snapshot`，且形状也不同）；[`matter-coordinator.ts`](../../packages/dsh-smart-assistant/src/host/matter-coordinator.ts) 的升级适配没有覆盖到这一处调用点，`typeof` 存在性守卫把「方法没了」翻译成「无活动提问」，把 API 漂移转化成了静默业务逻辑错误。同文件其余 vendor 调用（workspaceRegistry / sessionController / subagents / schedule）经本轮审计逐项核对全部 CLEAN。

## 复现

1. 起 dev Web（`pnpm start`），进入一个 matter 专席会话。
2. 让席位用原生 ask-user（`tool-ask-user`，`mode: timed`）向主人提问，**不要回答**。
3. 触发该 matter 的结算/摘要路径（如给出足以结算的答复让主会话推进 matter 状态）；观察 matter 在问题仍活跃时被 settle/归档。
4. 静态旁证：在宿主上下文里 `typeof ctx.get('sessionProjections').checkpoint` → `'undefined'`（正确形状应为 `getProjections(session, ['userQuestions']).values.userQuestions`）。

## 修复方案（候选，未选定）

- 方案 A：迁移到新 API——`proj.getProjections(live.session, ['userQuestions']).values.userQuestions`，先探明该投影在 wire 视图下的实际形状再取 `active` 列表（代价：需要一次形状确认 + 单测；对本仓完全可控，推荐起点）。
- 方案 B：改用 deprecated 的 `proj.snapshot(live.session, ['userQuestions'])`（代价：少改一行但背上 deprecated 欠账，下次升级再断一次）。
- 方案 C：放弃读投影，改为在宿主侧登记原生提问——钩 `ctx.userQuestions` 的 ask 瀑布把活动问题记进 `pendingInteractions`（代价：改动面大、要处理生命周期对齐；仅当 A 的形状不可依赖时考虑）。

## 修好定义

- `hasActiveQuestion` 不再依赖已移除的 `checkpoint`：改读 `getProjections(session, ['userQuestions']).values.userQuestions`（wire 视图 `{ active, settled }`，vendor `interaction/user-questions/src/projection.ts:317-332` 已核）。
- 抽出的纯函数（读投影判活）有回归测试：getProjections 形状且 `active` 非空 → true；`active` 空 → false；`getProjections` 缺失 → false（不抛错）。
- `pnpm typecheck` 绿；相关 host 定向测试绿；`answerPending` 全清后 `pendingQuestion` 跟随原生提问状态的语义不变（601/645 两个调用点行为保持）。
