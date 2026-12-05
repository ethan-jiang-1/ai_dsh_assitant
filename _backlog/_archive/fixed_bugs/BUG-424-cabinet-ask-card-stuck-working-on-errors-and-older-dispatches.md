---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-424：对话流中 `cabinet_ask` 卡片在所有委派报错、专席繁忙或超过最近 10 条历史记录后永久显示「◉ 幕僚办理中」

> 严重级别：P1（失败、被拒或稍早完成的委派在对话转录里永远挂着「办理中」状态且隐藏失败原因与回流摘要，严重误导用户苦等）｜发现：2026-12-05（读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm cdp:journeys`（8/8） + `pnpm walk:dirty`（全绿） + live CDP 实机探针全绿｜去向：none
> 可关闭：是

## 现象与现场证据
- 在对话流（chat transcript）中，`cabinet_ask` 工具调用由 `CabinetAskCard` 渲染紧凑交接卡。在以下所有常见场景下，卡片会**永久卡在 `◉ 幕僚办理中`（`data-status="running"`）**：
  1. 目标席位已停用、不存在、已归档，或子代理启动失败（spawn error）；
  2. 目标席位正忙于 1v1 人工对话返回 `busy_with_user`；
  3. 对话中累积完成超过 10 次委派后，向上回看第 11 条及更早的已完成 `cabinet_ask` 记录。
- 用户既看不到失败/繁忙的具体原因，也看不到历史已完成委派的「✓ 已回流」状态与摘要，误以为幕僚还在后台卡死执行。

## 根因（读码确认）
- [`packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts) 第 737–750、1118–1157、1180–1212 行：上述全部错误/繁忙/启动失败分支均以**正常工具返回（`block.isError === false`）**输出形如 `[cabinet_ask error | ...]` / `[cabinet_ask busy_with_user | ...]` / `[cabinet_ask completed | ...]` 的文本，且不会（或已删除）在 `this.dispatches` 中保留记录。
- [`packages/dsh-smart-assistant/src/host/cabinet-routes.ts`](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts) 第 303 行：`recentDispatches` 硬截断为 `roster.getDispatches().slice(-10).reverse()`，早于最近 10 条的历史记录不会下发。
- [`packages/dsh-smart-assistant/src/client/matter-cards.ts`](../../../packages/dsh-smart-assistant/src/client/matter-cards.ts) 第 191–201 行：`CabinetAskCard` 在 `dispatch === undefined` 时直接写 `status = phase !== 'result' ? 'running' : (block.isError ? 'error' : 'running')`——**完全忽略了 `resultText(block)` 首行里明确写着的状态词（`completed` / `error` / `busy_with_user` / `awaiting_principal_in_advisor_session`）与正文说明**，统统回落为 `'running'`（`◉ 幕僚办理中`）。

## 复现
1. 触发一次 `cabinet_ask` 失败/被拒场景（例如在目标专席正进行 1v1 人工对话时由主理人委派该专席返回 `busy_with_user`，或指向已停用席位）——或者累计完成 11 次以上委派后向上滚动查看较早的 `cabinet_ask` 卡片。
2. 观察对话流中的 `dsha-ask-card-*` 卡片：状态徽章永久停留在 `◉ 幕僚办理中`（`data-status="running"`），实际错误原因或已完成结论不可见。

## 修复方案（候选，未选定）
- 方案 A（在 `CabinetAskCard` 解析 `resultText(block)` 状态词与正文摘要作为兜底）：当 `phase === 'result'` 且 `dispatch === undefined` 时，解析 `/^\[cabinet_ask\s+([a-z_]+)/u.exec(text)?.[1]`：`completed` 映射为 `done`（`✓ 已回流`）、`error` 映射为 `error`（`中断`）、`busy_with_user` 映射为明确提示（`专席繁忙未派发`）、`awaiting_principal_in_advisor_session` 映射为 `waiting_approval`，并截取工具返回正文展示摘要/失败原因。代价：纯前端零体积负担，任何年代的冷历史转录都能准确渲染。
- 方案 B（宿主持久化错误/繁忙记录并扩大 `recentDispatches` 窗口）：把失败/繁忙委派写入 `dispatches.json` 并放宽下发条数。代价：超过保留上限或清理文件后仍会失真且膨胀 `cabinet.state`，应以方案 A 为主、按需配合方案 B 让错误也能出现在 Handoff Rail。

## 修好定义

- CabinetAskCard 优先读取 recentDispatches/activeDispatches，缺失或超过最近历史窗口时兜底解析 [cabinet_ask <status> ...] 文本状态，终止状态不再永久滞留「◉ 幕僚办理中」。

## 验收证据

- 收口归档卡片：[261205-bugs-395-424-systemic-remediation.md](../settled_issues/261205-bugs-395-424-systemic-remediation.md)（Slice 2 · Wave 2）
- 关联验证套件：[action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts)
- 验证结果：全仓 `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm cdp:journeys`（8/8）、`pnpm walk:dirty`（4 视口全绿）与 fresh dev 实例实机 CDP 复测全部通过；`pnpm verify-notes-archive` 封条校验通过。
