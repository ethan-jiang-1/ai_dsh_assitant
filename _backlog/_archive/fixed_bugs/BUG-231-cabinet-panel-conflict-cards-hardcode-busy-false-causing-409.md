---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-231：「我的幕僚 → 档案与冲突」硬编码 `busy: false`，连击冲突操作并发请求触发 HTTP 409

> 严重级别：P2（用户双击或连续点击「保留原结论 / 采纳新观察」时发出重复请求并触发后端 409 报错，可能覆盖或闪现错误状态）｜发现：2026-12-04（exploratory CDP 实测 + 读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（349/349 测试 + 17 门禁） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据

1. 实测隔离启动的 Web 实例（`explore3.mjs`）：
   - 进入「我的幕僚 → 高级设置 → 档案与冲突」，对 `conf-dirty-trusted-2` 连续触发两次点击「保留原结论」（`dsha-conflict-keep-conf-dirty-trusted-2`）；
   - 网络监控捕获到 `Failed requests: 1 [ 'http 409: http://127.0.0.1:<port>/api/cabinet.conflict' ]`（第二次请求因冲突已结算返回 `409 Conflict`）。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/cabinet-panel.ts`](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts#L220-L226) 渲染 `renderConflictDiffCard` 时直接硬编码 `busy: false`，完全未接入请求进行中禁用态（同包 [`memory-hub-panel.ts`](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts#L139) 与 [`session-views.ts`](../../../packages/dsh-smart-assistant/src/client/session-views.ts#L202) 均传入了受控 `busy` 状态）。

## 复现

1. 存在待裁决记忆冲突，打开「我的幕僚 → 高级设置 → 档案与冲突」。
2. 快速双击某条冲突卡片的「保留原结论」或「采纳新观察」。
3. 观察网络面板（DevTools Network）：发出两条 `POST /api/cabinet.conflict`，第二条返回 `409 Conflict`。

## 修复方案（候选，未选定）

- **方案 A**：在 `CabinetMainPanel` 的冲突裁决复用组件级 `busy` / `resolvingConflictId` 状态传给 `renderConflictDiffCard` 的 `busy` 属性，请求结束前禁用按钮（代价：~3 LOC）。
- **方案 B**：在 `CabinetClientStore.resolveConflict` 内部按 `conflictId` 维护去重/锁（代价：同样需 UI 禁用态配合提供即时反馈）。

## 修好定义

- `CabinetMainPanel` 为冲突卡片接入受控 `conflictBusy`（状态 + 同步 ref 守卫），请求在途期间禁用「保留原结论 / 采纳新观察」按钮并阻止重复 POST。
- 回归测试证明：连续两次点击冲突操作仅发出 1 次 `/api/cabinet.conflict` 请求且按钮置为禁用态。

## 验收证据

- [cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 与 [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts)：`runConflict` 接受惰性 thunk 并由 `conflictBusy` + `conflictBusyRef` 同步加锁防连击 409。
