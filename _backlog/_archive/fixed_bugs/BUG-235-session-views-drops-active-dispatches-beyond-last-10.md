---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-235：历史派单超过 10 条后，「进展与成果」丢弃 `activeDispatches` 导致仍在运行/告警的早期派单隐身

> 严重级别：P1（底部 Dock 明确提示「后台任务中断 / 办理中」，点「详情」或打开「进展与成果」却完全看不到该派单记录）｜发现：2026-12-04（exploratory CDP 实测 + 读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（349/349 测试 + 17 门禁） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据

1. 实测隔离启动的 Web 实例（`explore4.mjs`，在 `dispatches.json` 预置 12 条派单，其中最早的第 1 条 `dsp-old-running-01`「古老仍在跑的财务核验派单」为活跃态，后 11 条为已完成的较新派单）：
   - 打开「私人主理人」底部 Dock：`dockRunning: "后台任务中断：古老仍在跑的财务核验派单×"`；
   - 切换至「进展与成果」页签查看「幕僚协作记录」：
     `{"oldRunningVisibleInRail":false,"allCardsInRail":10}`——列表只显示后 10 条已完成的较新派单，`dsp-old-running-01` 彻底消失。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/host/cabinet-routes.ts`](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L271-L272) 返回的 `recentDispatches` 仅截取全量派单最后 10 条（`.slice(-10).reverse()`），而仍未结束的早期派单留在 `activeDispatches` 中；
- [`packages/dsh-smart-assistant/src/client/session-views.ts`](../../../packages/dsh-smart-assistant/src/client/session-views.ts#L87) 错误地将二者写为互斥二选一：
  ```ts
  const allDispatches = state.recentDispatches && state.recentDispatches.length > 0 ? state.recentDispatches : (state.activeDispatches ?? [])
  ```
  只要 `recentDispatches` 非空（任意历史上已有 >=1 条派单，当总派单超过 10 条时），`state.activeDispatches` 就被完全丢弃，导致未被包含在最近 10 条里的进行中/待审批/中断派单全部隐身。

## 复现

1. 工作台累计产生 >=11 条派单记录，其中某条早于最近 10 条的派单仍处于 `running`、`waiting_approval` 或 `interrupted`。
2. 打开「私人主理人」或对应专项的「进展与成果 → 幕僚协作记录」。
3. 底部 Dock 与左栏仍显示活跃/中断提醒，但「幕僚协作记录」里找不到该派单。

## 修复方案（候选，未选定）

- **方案 A**：在 `session-views.ts` 将 `activeDispatches` 与 `recentDispatches` 按 `dispatchId` 合并去重（活跃/告警派单置前，再追加 `recentDispatches`）（代价：~4 LOC，零后端改动）。
- **方案 B**：在 `cabinet-routes.ts` 构造 `recentDispatches` 时优先并入全部 `activeDispatches` 再补齐最近历史记录至上限（代价：~5 LOC，但客户端同样应做并集防御）。

## 修好定义

- 抽共享 `mergeDispatches(state)` 按 `dispatchId` 合并去重 `activeDispatches` 与 `recentDispatches`（活跃/告警派单置前），由 `session-views.ts` 消费。
- 回归测试证明：当存在 12 条派单且第 1 条仍为 `running`/`interrupted` 时，「幕僚协作记录」仍可见该派单且不重复。

## 验收证据

- [api.ts](../../../packages/dsh-smart-assistant/src/client/api.ts)、[session-views.ts](../../../packages/dsh-smart-assistant/src/client/session-views.ts) 与 [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts)：导出 `mergeDispatches` 并集去重 `activeDispatches` 与 `recentDispatches`。
