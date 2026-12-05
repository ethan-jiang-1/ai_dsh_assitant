---
status: 排查中
severity: P1
opened: 2026-12-05
---

# BUG-398：切换到管理面板（幕僚/记忆/规矩/自动化任务）或 1v1 专席后，全站状态轮询彻底停摆，左栏看板与角标永久冻结

> 严重级别：P1（异步并行办理期间只要不在主理人/专事对话页，左栏「等你拍板/办理中」状态、底栏角标与「我的幕僚」执行中态永久冻结不更新）｜发现：2026-12-05（读码确认）｜状态：排查中

## 现象与现场证据
- V5 核心体验为「后台多事项与隔离专席异步并行推进、左栏行动看板与底栏角标常驻汇报」。但只要用户从主理人/专事切去「我的幕僚」「记忆与成果」「流程规则」「自动化任务」任一一级面板，或通过「1v1 直连」进入某专业幕僚会话，后台状态轮询立即完全停止。
- 在此期间即使后台专席完成交付、事项进入「等你拍板」、收件箱落入新文件或产生记忆冲突，左栏 Action Board 仍停留在旧的「办理中」、底栏「记忆/幕僚」告警红点不亮、「我的幕僚」页卡片上的「执行中」流光也不会结束，直到用户切回主场对话或手动点刷新。

## 根因（读码确认）
- 全客户端唯一的周期轮询 `setInterval(() => { void store.refresh(true) }, ...)` 写在 [`packages/dsh-smart-assistant/src/client/ambient-dock.ts`](../../packages/dsh-smart-assistant/src/client/ambient-dock.ts) 第 40 行，且受限于第 19 行的 `if (!isPrimary) return undefined`。
- `CabinetAmbientDock` 挂载在 `conversation.input.dock` 槽位：当用户打开任意主面板（`cabinet` / `cabinet-memory-hub` / `cabinet-routines` / `schedules`）时，DSH `AppFrame` 会卸载 `ConversationMainPanel`，导致 `CabinetAmbientDock` 被卸载、定时器被清除；当用户进入 1v1 专席对话时，`isPrimarySurfaceSession(state, activeSid)`（[`packages/dsh-smart-assistant/src/client/api.ts`](../../packages/dsh-smart-assistant/src/client/api.ts) 第 143–149 行）返回 `false`，定时器根本不会启动。
- [`packages/dsh-smart-assistant/src/client/action-board.ts`](../../packages/dsh-smart-assistant/src/client/action-board.ts) 无任何轮询，[`packages/dsh-smart-assistant/src/client/cabinet-panel.ts`](../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 第 53 行与 `routines-panel.ts` 仅在首次挂载时拉一次 `store.refresh()`。

## 复现
1. 在「私人主理人」或事项中触发一次后台专席委派，使左栏出现「办理中」事项且「我的幕僚」对应专席显示「执行中」。
2. 点击左下角「幕僚」（进入 `我的幕僚` 面板）或点任一专席的「1v1 直连」，保持停留在该页面。
3. 等待后台专席任务在服务端完成（或往 `<deskDir>/inbox/` 放入一个新文件）。
4. 观察超过 10 秒：左栏行动看板、底栏角标与「我的幕僚」卡片状态均无任何变化（Network 面板零 `/api/cabinet.state` 请求）。

## 修复方案（候选，未选定）
- 方案 A（将唯一轮询器上提至根插件 `index.ts` 的 `ctx.effect`）：在 [`packages/dsh-smart-assistant/src/client/index.ts`](../../packages/dsh-smart-assistant/src/client/index.ts) 维护单一根级轮询（有运行中任务/未读时 2s，空闲 6s；页面 `document.hidden` 时暂停、恢复可见时立即静默刷新），移除 `ambient-dock.ts:40` 的局部定时器。代价：停留在管理面板或 1v1 专席时也会产生轻量 `/api/cabinet.state` 轮询（后台标签页已暂停，开销可控）。
- 方案 B（宿主事件/会话变更触发 + 根级低频兜底轮询）：在根级订阅原生 `sessions` / `workspaces` 变更事件触发即刻刷新，并辅以 10s 根级兜底轮询。代价：空载 HTTP 请求更少且状态切换更即时，但需额外对接可选原生订阅生命周期。
