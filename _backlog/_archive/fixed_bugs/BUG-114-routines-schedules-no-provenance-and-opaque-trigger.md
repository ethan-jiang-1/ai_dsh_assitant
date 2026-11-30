---
status: 已修
severity: P2
opened: 2026-12-01
---

# BUG-114：常规流程（例程）与日程缺少来源反查，触发原因与空收件箱试跑不透明

> 严重级别：P2（可解释性与信任级）｜发现：2026-12-01（00:35:50 实录 + 11-30 记忆日程重设计笔记）｜状态：已修（审查：agent — 触发原因/来源反查/复审闭环复核 + 全量测试与门禁 ｜ 去向：none）

常规流程（例程）和定时日程在界面上既看不到「这条提醒/例程是从哪次对话、哪句话来的」，触发执行时也看不到「为什么此刻被触发」；甚至在 `inbox/` 完全为空时触发「桌台表格离线核验」也直接唤醒财务官跑完一轮对话，卡片只记一句空洞的 `已派发至 财务与数据官`。

## 现象与现场证据

1. **触发来龙去脉不可见**：
   - 2026-12-01 00:35:50（`runtime/harness-home/cabinet/shared/routines.json` 第 33–35 行），`inbox-finance-check`（桌台表格离线核验）在 `inbox/` 为空时触发了一次执行，唤醒财务与数据官回复「就绪，无待核数据」。
   - `routines.json` 仅记录 `"lastRunAt": "2026-11-30T16:35:50.021Z"`, `"lastSummary": "已派发至 财务与数据官"`，界面上完全看不出这次运行是手动试跑、收件箱新文件触发还是定时命中，也不知道有没有读到文件。
2. **日程与例程无法反查来源语句，过期项无待复审处理**：
   - 左侧「常规流程」面板与「记忆与成果 → 承诺待办与定时提醒」仅展示标题与时间标签，没有来源会话链接或原话引用；从对话中产生的时间承诺未自动转为带原文引用的提醒卡，到期未处理也没有「待复审」入口。

## 根因（已确认，读码）

1. **领域模型缺少溯源与触发原因字段**：
   - [routines.ts:25-39](../../../packages/cabinet-core/src/roster/routines.ts#L25-L39)（`RoutineSpec`）仅有 `id / title / trigger / prompt / lastRunAt / lastStatus / lastSummary`，缺少 `sourceSessionId`、`sourceQuote`（哪句话/模板来的）与 `lastTriggerReason`（本次为何触发）。
2. **执行入口硬编码摘要且无空收件箱前置说明**：
   - [roster-bridge.ts:1016-1053](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1016-L1053)（`runRoutineNow`）将 `lastSummary` 写死为 `` `已派发至 ${targetSeat.displayName}` ``，忽略 `triggerContext`；对 `trigger === 'desk-inbox'` 的例程在 `inbox/` 为空时既不提示用户也不记录「手动试跑（收件箱当前为空）」原因，直接 `followup` 唤醒专席。
3. **前端面板展示缺失**：
   - [routines-panel.ts:68](../../../packages/dsh-smart-assistant/src/client/routines-panel.ts#L68) 仅拼接截断时间和 `lastSummary`（且英文分支遗漏 `lastSummary`），不展示来源与触发原因；
   - [memory-hub-panel.ts:126-131](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts#L126-L131) 与 [session-views.ts:110-113](../../../packages/dsh-smart-assistant/src/client/session-views.ts#L110-L113) 仅把日程渲染成无来源纯静态 `NTag`，无来源反查跳转，也无到期未处理的「待复审」队列。

## 复现

1. 保持 `<deskDir>/inbox/` 为空，打开左侧「常规流程」面板，点击「桌台表格离线核验」的「立即试跑」（或查看其历史运行记录）；
2. 打开左侧「记忆与成果 → 承诺待办」查看已有日程与承诺条目；
3. 实际：例程卡片只显示时间与「已派发至 财务与数据官」，看不出触发原因与空收件箱事实；日程/例程均无「从哪句话来」的来源反查入口。

## 修复方案（已选）

1. `routines.ts`：`RoutineSpec` 增 `sourceSessionId / sourceQuote / lastTrigger`（`{ kind, reason, at, files? }`），加载兼容旧记录。
2. `roster-bridge.runRoutineNow`：按调用来源写入结构化触发原因（手动试跑 / 收到 inbox 文件名 / 定时命中）；`desk-inbox` 例程在收件箱为空时不唤醒专席，落「手动试跑（收件箱当前为空）」并直接回提示。
3. `routines-panel.ts`：卡片展示触发原因与来源（会话跳转 / 内置默认）。
4. 到期复审：`chrome/cards.ts` 增 `overdueSchedules()`，`memory-hub-panel` 增「待复审」区（延期 / 作废），不静默消失。
5. 测试：core 兼容 + host 空收件箱不强唤醒 + 触发原因持久化。

## 修好定义（判据，非计划）

- **触发原因透明**：每次例程执行均持久化并展示结构化触发原因（如「手动试跑」「收到 inbox/xxx.xlsx」「定时 08:30 触发」）；`desk-inbox` 类例程在收件箱为空时需显式告知当前无新文件，避免无来由地唤醒专席。
- **来源同源反查**：例程与对话生成的日程/提醒记录保存来源（`sourceSessionId` + `sourceQuote` 或「内置默认例程」），界面上 100% 可反查「这条是从哪句话来的」并跳转原会话。
- **到期复审闭环**：到期未处理的承诺/提醒进入显式「待复审」区（支持延期 / 作废 / 改口径），不静默消失。

## 关联

- 来源设计口径：`runtime/harness-home/cabinet/desk/cabinet-memory-schedule-redesign-2026-11-30.md`（第四节）与 `runtime/tmp/ux-research/cabinet-ux-research.html`（根源 E / 原则五）。
- 关联兄弟卡：[BUG-112](BUG-112-memory-silent-write-fake-explicit-and-crud-ui.md)（记忆卡来源质询）。

## 修复落地（证据）

- `roster.ts`（core）：`RoutineSpec` 增 `sourceSessionId` / `sourceQuote` / `lastTrigger`（`{kind, reason, at, files?}`），加载兼容旧记录。
- `roster-bridge.runRoutineNow`：按调用来源写入结构化触发原因（`手动试跑（本来触发方式：…）` / `收到 inbox/<file>` / `定时命中（…）`）；`desk-inbox` 例程在 `inbox/` 为空时**不唤醒专席**，落「手动试跑（收件箱当前为空）」并返回 `skipped` + 提示。
- `routines-panel.ts`：卡片展示触发原因与来源（有 `sourceSessionId` 可跳回原对话，否则标「内置默认例程」）；试跑被跳过时给明确提示而不是假成功。
- 到期复审：`chrome/cards.ts` 增 `overdueCommitments()`，`api/cabinet.commitments` 支持 `postpone` / `cancel`（软删除留痕）/ `edit`，记忆与成果面板新增「到期待复审」区。
- 证据：`tests/core/bug-109-114-contracts.spec.ts`（旧记录兼容、到期只取 open）；host 用例（空收件箱 → `skipped`、无 `followup`、`lastTrigger` 落盘）；client 用例（复审区出现、延期打到路由）。
- 回归：`/routine` 命令、toggle 与原生 schedule 投影不变（既有 Routines 用例保持绿）。
