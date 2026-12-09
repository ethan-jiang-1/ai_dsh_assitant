---
status: 修复就绪
severity: P1
opened: 2026-12-07
---

# BUG-466：专事、分话题及 DSH 0.2.2 手动创建的活跃定时提醒在「规矩 / 记忆 / 进展」三处全面隐身，且 `scheduledAt` 裸露原始 ISO UTC 时间

> 严重级别：P1（跨面事实失真与本地化回归：原生「自动化任务」明明存在已开启的定时提醒，幕僚台「规矩」「记忆与成果」「进展与成果」三处却全报「暂无激活中的定时提醒」，且四处 `scheduledAt` 展示遗漏 `fmtLocalDateTime` 导致裸露 `2026-12-15T01:00:00.000Z`）｜发现：2026-12-07（DSH 0.2.2 升级 QA 工具后实机 Chrome CDP `PROBE-3` / `TEST-E` / `Z6-SCHEDULE-GAP` 实证）｜状态：修复就绪

## 现象与现场证据

- 实机 Chrome CDP（`probe-deep-charters.mjs` `PROBE-3-MANUAL-SCHED`）：原生「自动化任务」显示已开启任务 `运营品类征询表回收催办 · 仅一次 · 下次计划时间：12月15日 09:00`。
- 同一实例 `TEST-E` 与 `Z6-SCHEDULE-GAP`：`GET api/cabinet.state` 返回 `schedulesBySeat: { chief: [], secretary: [], research: [], finance: [], verify-legal: [] }`，「流程规则」页面与「记忆与成果」全部显示「暂无激活中的定时提醒」。
- 读码确认：[`routines-panel.ts`](../../../packages/dsh-smart-assistant/src/client/routines-panel.ts)、[`memory-hub-panel.ts`](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts)、[`session-views.ts`](../../../packages/dsh-smart-assistant/src/client/session-views.ts)、[`sidebar-slots.ts`](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts) 均直接拼接原始 `scheduledAt` 字段，未调用 `fmtLocalDateTime`（违背 `BUG-430` 无原始 UTC 契约）。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts`](../../../packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts) 第 303–314 行仅筛选 `scheduleTargetSessionId(r) === seat.currentSessionId`，直接丢弃了所有建在专事会话（`matters`）、分话题会话（`primaryTopicSessionIds`）以及 DSH 0.2.2 手动创建的 `new-session` 目标定时任务；同时未回传任务自身目标 `sessionId`（及所属事项标题），导致前端 `openScheduleDetail` 无法定位到非席位会话的提醒详情。
- 前端四处消费 `scheduledAt` 未经过 `fmtLocalDateTime` 格式化。

## 复现

1. 在任意专事会话创建一条定时提醒，或在「自动化任务 → 手动创建」新建一条定时提醒。
2. 切到左栏「规矩」与「记忆与成果」查看「主理人设定的定时提醒 / 承诺待办与定时提醒」。
3. 观察两处均显示「暂无激活中的定时提醒」；且即使席位根会话存在带 `scheduledAt` 的提醒，也直接输出原始 `...T...Z` UTC 字符串。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts`](../../../packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts) 归集 `allActive` 时：命中席位根会话的归入对应席位；命中活跃专事、主理人分话题或无固定会话（DSH 0.2.2 手动 `new-session`）的归入主理人席位 `schedulesBySeat[primarySeat.id]`（附带 `sessionId` 与 `scopeTitle`，去重并适当放宽上限至 8 条）。
- 前端 `CabinetScheduleSummary` 补齐可选 `sessionId` / `scopeTitle`：`routines-panel.ts` `openScheduleDetail` 优先打开任务真实 `sessionId`（无 `sessionId` 的手动任务则直达原生「自动化任务」面板）；四处展示全部经 `fmtLocalDateTime(s.scheduledAt)` 转为本地时间。

## 修好定义

1. 专事、分话题及 DSH 0.2.2 手动创建的活跃定时提醒均出现在 `api/cabinet.state`、`Flow rules`、`Memory & Vault` 与客厅 `Progress & Files` 中。
2. 在「规矩」点击专事定时提醒可正确打开对应会话的右栏 `scheduleTask` 详情，点击 `new-session` 提醒可直达「自动化任务」面板。
3. 四处界面零原始 ISO UTC（`T...Z`）字符串泄露，统一呈本地 `YYYY-MM-DD HH:mm`。
4. 宿主 + 客户端单测（先红后绿）+ 实机 Chrome CDP 复测全绿。

## 验收证据

- [`tests/host/cabinet-routes.spec.ts`](../../../tests/host/cabinet-routes.spec.ts)：新增 `BUG-466` 宿主路由回归，验证 `/api/cabinet.state` 将活跃专事日程（附 `sessionId` 与 `scopeTitle`）及 DSH 0.2.2 手动创建的 `target.kind === "new"` 日程归集到主席位并排除无关会话。
- [`tests/client/companion-and-provenance.spec.ts`](../../../tests/client/companion-and-provenance.spec.ts)：新增 `BUG-466` 客户端回归，验证 `fmtScheduleAt` 将 ISO UTC 转为本地 `YYYY-MM-DD HH:mm` 并保留自然语言标签，`RoutinesPanel` 点击专事日程直达专事右栏详情、点击 `targetKind: "new"` 打开原生「自动化任务」。
- 实机 Chrome CDP 复测：`BUG-466 -> { ok: true, hasRawUtc: false, schedCount: 1, schedBtns: ["运营品类征询表回收催办 · 研发设备方案改双部门共用版 (2026-12-15 09:00)"] }`。
- `pnpm check`（536/536 单测、17/17 门禁）与 `pnpm check:ui`（`walk: green`）全绿。
