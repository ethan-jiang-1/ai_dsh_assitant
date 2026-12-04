---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-386：`composer-controls` 在 `/api/cabinet.turn-intent` 失败时不回滚原生 `reasoningEffort`，且漏订晚绑定 `modelDirectories`

> 严重级别：P1（输入框思考深度与后端真实意图/模型档位不同步，且异步注入后订阅永久失灵）｜发现：2026-12-05（Charter 4 源码审计 + `vitest` 复现）｜状态：已修（归档）｜审查：agent — `pnpm check`（381/381 测试 + 17 门禁，Gate 7b 客户端 2996/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm pack-parity`（43 文件） + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据
- 读过：
  - [`packages/dsh-smart-assistant/src/client/composer-controls.ts`](../../../packages/dsh-smart-assistant/src/client/composer-controls.ts#L21-L103)
  - [`packages/dsh-smart-assistant/src/client/api.ts`](../../../packages/dsh-smart-assistant/src/client/api.ts#L104-L118)
- 跑过：`pnpm exec vitest run --config runtime/tmp/scratch/charter-4/vitest.config.ts runtime/tmp/scratch/charter-4/repro.spec.ts`
- 看到输出：
  - **异步晚绑定**：先挂载 `CabinetComposerControls` 后再注册 `modelDirectories` 服务，调用 `dir.select({ reasoningEffort: 'high' })` 后切换开关仍停留在 `data-depth="quick"`；
  - **失败不回滚**：`POST /api/cabinet.turn-intent` 返回 500 时，`store.getSnapshot().turnIntentBySession['sess-chief']` 已回滚为 `undefined`，但原生 `currentEffort` 仍停留在 `'high'`，界面按钮继续高亮「深想」。

## 根因（读码确认）
1. `applyTurnIntentWithSync`（`composer-controls.ts:46-55`）使用 `Promise.all([store.setTurnIntent(sid, patch), syncDepthToNative(...)])` 并行执行。当 `setTurnIntent` 失败被 `api.ts:114` 回滚时，`syncDepthToNative` 已调用 `directory.select(...)` 改掉了原生模型的 `reasoningEffort` 却从不回滚；而第 68 行 `isDeep = nativeModel.high ?? (intent.depthMode === 'deep')` 优先读取原生档位，使界面与后端出现「UI 亮深想、后端已回退快答」的双边错位。
2. `modelDirectories`（第 21 行）是普通模块变量，由异步 `ctx.inject(['modelDirectories'], ...)`（第 96–103 行）赋值；`CabinetComposerControls` 的 `useEffect`（第 60–63 行）依赖列表只有 `[activeSid]`，若组件早于 `ui-model-selection` 挂载（或插件热重载），便永远不会订阅 `directoryFor(activeSid).store`。

## 复现
1. 令 `CabinetComposerControls` 早于 `modelDirectories` 绑定挂载，再通过原生选择器切为 `high`，观察控件不刷新。
2. 拦截 `POST /api/cabinet.turn-intent` 返回 500，点击「深想」，观察 `store` 回滚但原生 `reasoningEffort` 仍被改成 `'high'` 且 UI 保持 `'deep'`。

## 修复方案（候选，未选定）
- 方案 A：改为先完成 `store.setTurnIntent` 再执行 `syncDepthToNative`（或在并行失败分支把 `directory.select` 补偿回滚至原档位），并将 `modelDirectories` 包装为可订阅的响应式绑定供 `useEffect` 监听绑定/解绑。（代价：同时根除并发不回滚与挂载竞态，保持 `modelDirectories` 可选性。）
- 方案 B：将 `modelDirectories` 改为插件级强制 `inject` 依赖，并串行化 `setTurnIntent` → `syncDepthToNative`。（代价：更简洁，但若某极简测试环境未挂载 `ui-model-selection` 将导致插件延后激活。）

## 修好定义

- applyTurnIntentWithSync 先持久化服务端意图成功后再同步原生 effort；CabinetComposerControls 实时响应晚绑定 modelDirectories。

## 验收证据

- 收口归档卡片：[261205-bugs-367-394-systemic-remediation.md](../settled_issues/261205-bugs-367-394-systemic-remediation.md)（Slice 4）
- 关联验证套件：[companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts)
- 验证结果：全仓 `pnpm check`（381/381 测试 + 17/17 门禁，Gate 7b 客户端 2996/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm pack-parity`（43 文件）、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`）、`pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty` 全绿。
