---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-414：已停用专席的定时流程在界面谎称「已开启 / 主理人代管」，后端却静默删除定时任务永不执行

> 严重级别：P1（静默自动化失效：用户被明确告知开关已开启且由主理人代管、且「立即试跑」正常跑通，但后端已删掉 `ctx.schedule` 导致定时任务永远不会触发）｜发现：2026-12-05（读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm cdp:journeys`（8/8） + `pnpm walk:dirty`（全绿） + live CDP 实机探针全绿｜去向：none
> 可关闭：是

## 现象与现场证据
- 当某条定时流程规则（`trigger: "schedule"`，如 `seatId: "finance"` 或 `weekly-intel-digest`）绑定的专业幕僚被用户在「我的幕僚」中停用后：
  1. 打开「流程规则」（`routines-panel.ts`），该卡片徽章明确提示 **`<专席> 已停用（主理人代管）`**（英文：`disabled (primary runs)`）。
  2. 用户将开关切为开启时，接口返回 `200 OK`，界面弹出绿色成功 Toast `已开启「…」` 且开关保持 ON。
  3. 用户点「立即试跑」也能由主理人代跑成功——产生一切正常的强烈假象。
  4. 但实际上后端已将该流程的原生 `ctx.schedule` 任务静默删除（`scheduleId` 被清空），后续到点永远不会自动运行。

## 根因（读码确认）
- [`packages/dsh-smart-assistant/src/host/routine-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/routine-coordinator.ts) 第 184–188、250–267 行：`syncRoutineSchedules` 为守住隔离边界（BUG-380），在目标席位已停用时令 `targetSeat = undefined` 并主动删除对应的原生 `ctx.schedule` 任务。
- 同文件第 323–324 行：`toggleRoutine(id, true)` 校验是否创建成功时专门排除了 `!assignedDisabled`，于是即便一条原生定时任务也没建成仍返回 `200 OK`；而第 367–368 行的 `runRoutineNow` 却回退到 `primary` 执行，进一步强化「主理人已接管」的错觉。
- [`packages/dsh-smart-assistant/src/client/routines-panel.ts`](../../../packages/dsh-smart-assistant/src/client/routines-panel.ts) 第 21、49–51、61–62 行仍展示 `已停用（主理人代管）` 且允许无提示开启开关。

## 复现
1. 在「我的幕僚」停用「调研与情报官」（`research`，对应内置定时规则 `weekly-intel-digest`）。
2. 打开「流程规则」，观察「每周行业动态速览」卡片显示 `调研与情报官 已停用（主理人代管）`。
3. 打开该规则的开关：弹出绿色提示「已开启「每周行业动态速览」」，开关保持开启；再打开「自动化任务」或检查 `ctx.schedule`，发现没有任何对应定时任务被创建。

## 修复方案（候选，未选定）
- 方案 A（前后端统一坚持 BUG-380 停用即暂停语义）：保留后端不自动越权回退到主理人的安全策略；前端对绑定已停用席位的 `schedule` 规则显示警告徽章 `「X 已停用 · 定时已暂停」` 并禁用开关（或在开启时明确提示需先启用该专席）；`runRoutineNow` 同样对齐拒绝或显式弹窗确认由主理人临时试跑。代价：守住断网/外联隔离边界，用户行为完全诚实。
- 方案 B（允许显式确认后由主理人代管）：仅对允许移交的同档/降敏流程提供确认切换入口，同步真正创建 `primary` 的原生 schedule。代价：若断网/外联专席流程在主理人档运行易违反隔离预期，风险高于方案 A。

## 修好定义

- RoutineCoordinator 拒绝已停用专席例程的 toggle (422) 与 run (409)，routines-panel 统一以 warning 标签显示「已停用 · 已暂停」并禁用运行开关与试跑按钮。

## 验收证据

- 收口归档卡片：[261205-bugs-395-424-systemic-remediation.md](../settled_issues/261205-bugs-395-424-systemic-remediation.md)（Slice 4 · Wave 4）
- 关联验证套件：[cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)、[action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts)
- 验证结果：全仓 `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm cdp:journeys`（8/8）、`pnpm walk:dirty`（4 视口全绿）与 fresh dev 实例实机 CDP 复测全部通过；`pnpm verify-notes-archive` 封条校验通过。
