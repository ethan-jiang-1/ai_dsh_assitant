---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-415：席位会话一旦被原生归档，「我的幕僚」的「1v1 直连 / 回到主场对话」即永久失效且重启无法自愈

> 严重级别：P1（席位会话被归档后点击「1v1 直连 / 回到主场对话」反复打开已归档会话被踢回空白页，连重启 DSH 都无法恢复绑定）｜发现：2026-12-05（读码交叉核对 `vendor/dsh` 确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm cdp:journeys`（8/8） + `pnpm walk:dirty`（全绿） + live CDP 实机探针全绿｜去向：none
> 可关闭：是

## 现象与现场证据
- 一旦某席位（主理人或任意已唤醒专席如「财务与数据官」）的持久化 `currentSessionId` 被原生归档（无论来自左栏原生操作、快捷键或外部 API），用户进入「我的幕僚」点击「1v1 直连」或「回到主场对话」，均直接打开这个已归档会话并随即被 `UiWorkspaceService.clearArchivedCurrent()` 清成空白屏。
- 即使完全重启 DSH 服务，该席位仍永久卡死在已归档 `currentSessionId` 上无法自愈。

## 根因（读码确认）
- [`packages/dsh-smart-assistant/src/host/seat-lifecycle.ts`](../../../packages/dsh-smart-assistant/src/host/seat-lifecycle.ts) 第 193–199 行：`ensureSeatSession` 本身已具备 `!this.ctx.workspaceRegistry.archivedSessionIds.includes(SessionId(initial.currentSessionId))` 检查，能够在会话已归档时自动重建新会话。
- 但 [`packages/dsh-smart-assistant/src/client/cabinet-panel.ts`](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 第 85 行 `openDirect` 只要见到 `seat.currentSessionId !== undefined` 就直接绕过 `store.openSeatDirect(seat.id)`，径直调 `ctx.uiWorkspace?.openSession(seat.currentSessionId)`，永远触发不了 `ensureSeatSession` 的自愈逻辑。
- 同时 [`packages/dsh-smart-assistant/src/host/seat-lifecycle.ts`](../../../packages/dsh-smart-assistant/src/host/seat-lifecycle.ts) 第 123–127 行启动对账 `runReconcileSeats` 漏掉了 `archivedSessionIds` 检查，直接把已归档的 `seat.currentSessionId` 原样续绑回宿主。

## 复现
1. 唤醒任一专席（如财务与数据官）使 `cabinet.yaml` 记录其 `currentSessionId`。
2. 经原生归档接口或快捷键归档该会话。
3. 打开「我的幕僚」点击该专席的 `1v1 直连`（并尝试重启 DSH 后再点）。
4. 观察：客户端直接打开已归档的旧 `sessionId` 被踢回空白页，既不触发新建会话也无法在重启后自愈。

## 修复方案（候选，未选定）
- 方案 A（`openDirect` 统一走 `store.openSeatDirect` + `runReconcileSeats` 补齐 `archivedSessionIds` 校验）：在 `cabinet-panel.ts:85` 改为始终经 `/api/cabinet.seat-direct` 校验并返回可用会话（正常会话在 `ensureSeatSession` 内存快路径毫秒级返回，已归档会话自动新建）；同时在 `seat-lifecycle.ts:123` 启动对账时跳过已归档的 `currentSessionId`（主理人立即重建、专席清回懒启动）。代价：点击直连多一次本地环回 HTTP，换取 100% 前后端及冷重启自愈。
- 方案 B（`handleGetState` 过滤掉已归档的 `currentSessionId` + 修复 `runReconcileSeats`）：仅当 `currentSessionId` 有效且未归档时才下发给客户端，使客户端 `openDirect` 自然走 `openSeatDirect` 分支。代价：保持活跃席位零延迟直开，需在 `cabinet-routes.ts` 读取 `workspaceRegistry.archivedSessionIds`。

## 修好定义

- cabinet-panel.openDirect 统一经由 store.openSeatDirect 自愈唤醒已归档席位会话；SeatLifecycle.runReconcileSeats 对已归档 currentSessionId 自动重建绑定。

## 验收证据

- 收口归档卡片：[261205-bugs-395-424-systemic-remediation.md](../settled_issues/261205-bugs-395-424-systemic-remediation.md)（Slice 1 · Wave 1）
- 关联验证套件：[cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts)、[cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)
- 验证结果：全仓 `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm cdp:journeys`（8/8）、`pnpm walk:dirty`（4 视口全绿）与 fresh dev 实例实机 CDP 复测全部通过；`pnpm verify-notes-archive` 封条校验通过。
