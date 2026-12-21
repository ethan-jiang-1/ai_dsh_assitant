---
status: 已修
severity: P1
opened: 2026-12-21
source: audit
---

# BUG-835：原生 schedule 触发的例行事务从不更新 lastRunAt / lastStatus / lastTrigger / lastSummary（UI 永远显示「尚未试跑」）

> 严重级别：P1（schedule 是 routine 的主要触发方式，但 source.kind==='schedule' 的投递从不进入 routine 状态机：四字段永远 undefined，UI 永远「尚未试跑」，失败计数永远 0）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/host/round4-r8-*.spec.ts 12/12 绿（修前 12 红） ｜ 去向：none

## 抓法

读码 + 模拟 vendor 真实 schedule 投递事件：`[SCHEDULE REMINDER]` 文本 + `source:{kind:'schedule'}`。

```
TSX_TSCONFIG_PATH=tsconfig.tsx.json pnpm exec tsx runtime/tmp/scratch/round4/coordinators/probe-schedule-trigger-state.ts
```

## 现象与现场证据

```
after simulated schedule delivery: lastRunAt= undefined lastStatus= undefined lastTrigger= undefined lastSummary= undefined
after manual runRoutineNow: lastRunAt? true lastStatus= running
after manual turn/end: lastStatus= "ok"
```

- `host/roster-bridge.ts:176-182`：仅 `sourceKind === 'user'` 才调 `routines.onUserMessage`。
- `host/routine-coordinator.ts:70-80` 的 onUserMessage 以 `msgText.startsWith(matchPrefix)` 匹配；`:486-514` 的 matchPrefix 是 `[Routine: <title>]`；`core/roster/routines.ts:186-205` 的 payload prompt 只有 routine.prompt。
- vendor `schedule/src/runtime.ts:386` 投递 source.kind='schedule'；`domain.ts:1160-1169` 文本以 `[SCHEDULE REMINDER]` 开头。
- 相反证据：manual 路径四字段都写；无 schedule 触发的状态测试。

## 根因（读码确认）

- user/message 分支只在 sourceKind==='user' 时调用 routine 状态机；schedule 文本也不匹配 matchPrefix；onTurnEnd 因 currentRoutineRunBySession 无值而 no-op。

## 复现

1. `probe-schedule-trigger-state.ts` → schedule 投递后四字段全 undefined。
2. 手工：启用 schedule routine → 到点（或发 source.kind='schedule' 的 user/message + turn/end）→ state 里 lastRunAt 仍缺、卡片「尚未试跑」。

## 修复方案（候选，未选定）

- 方案 A：roster-bridge 对 sourceKind==='schedule' 也调 onUserMessage，并让 matchPrefix 匹配 reminder_prompt_json/schedule_id（需 scheduleId→routineId 映射），或让 toRoutineSchedulePayload 在 prompt 前加 `[Routine: title]\n`（代价：改 prompt 文本触发一次重建）。

## 修好定义

> 回归落点：`tests/host/round4-r8-routine-coordinator.spec.ts`

- **值域**：`source.kind === 'schedule'` 的 vendor 真实 `[SCHEDULE REMINDER]` 单条投递（`schedule_id_json` / `reminder_prompt_json`）与 `[SCHEDULE REMINDER BATCH]` 的 `reminders_json` 批量投递；`[SCHEDULE CHANGE]` 通知不得误认。`it('BUG-835 schedule delivery stamps lastRunAt/lastStatus/lastTrigger/lastSummary and turn/end settles')` 覆盖单条、batch 与 change 通知。
- **表示**：以 reminder 文本里的 `schedule_id_json` 对齐 `routine.scheduleId`（权威）；id 缺失时才用 `reminder_prompt_json`，且仅当唯一匹配。`lastTrigger.kind === 'schedule'`、reason 为 `定时命中（triggerLabel）`。同测试断言四字段。
- **时序**：schedule 投递 → lastStatus='running' → turn/end completed → 'ok'；投递后 `lastRunAt` 非空、summary 从「执行中」到「已完成」。同测试断言。
- **相反证据**：`tests/host/cabinet-host-and-roster.spec.ts` 的 `BUG-382` 并发 manual routine 用例（manual 触发四字段与逐轮结算）；`tests/host/coordinator-failure-matrix.spec.ts` 的 `RoutineCoordinator: fails loud on schedule list error, refuses primary fallback, rolls back createRoutine, preserves concurrent writes across deleteRoutine await, and persists running before followup`。

## 修复落地（2026-12-21）

- **变更**：`packages/dsh-smart-assistant/src/host/roster-bridge.ts` — `source.kind === 'schedule'` 的 `user/message` 也调用 `routines.onUserMessage(..., 'schedule')`；`packages/dsh-smart-assistant/src/host/routine-coordinator.ts` — 新增 `parseScheduleReminder` 解析 `[SCHEDULE REMINDER]`（`schedule_id_json` / `reminder_prompt_json`）与 `[SCHEDULE REMINDER BATCH]`（`reminders_json`）且忽略 `[SCHEDULE CHANGE]`，`attributeScheduleDelivery` 按 `routine.scheduleId`（唯一 prompt 兜底）写 `lastRunAt` / `lastStatus: 'running'` / `lastSummary` / `lastTrigger.kind: 'schedule'`；`currentRoutineRunsBySession` 改为数组以结算 batch 里的多条 routine。
- **回归**：`tests/host/round4-r8-routine-coordinator.spec.ts` → `BUG-835 schedule delivery stamps lastRunAt/lastStatus/lastTrigger/lastSummary and turn/end settles`。修前红：`expected undefined to be truthy`（`pre-fix-red-clean.log`）；修后绿：`Tests 12 passed (12)`（`post-fix-green2.log`）。
- **相邻 suite**：同 BUG-834 的三组 host suite（55 + 22 + 13 全绿）与 host typecheck。
