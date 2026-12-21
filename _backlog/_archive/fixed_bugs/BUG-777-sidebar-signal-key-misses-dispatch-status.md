---
status: 已修
severity: P1
opened: 2026-12-21
source: audit
---

# BUG-777：`useCabinetSignal` 的 matter 派生键不含派单状态：running→interrupted 后侧栏 leading dot 不重渲染、永远不显示「等待你确认」

> 严重级别：P1（BUG-767 修好定义承诺「dispatch 状态变 interrupted 后下一次 snapshot 渲染即显示 waiting」；live 转换时派生字符串逐字相同，React 不重渲染，侧栏主看板继续显示 running 圆点，用户看不到需要处理的告警）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/client/round4-r9-*.spec.ts + tests/core/round4-r9-i18n.spec.ts 13/13 绿（修前 11 红） ｜ 去向：none

## 抓法

Round-3 修复邻格（BUG-767 给 `createSeatLeading` 的 waiting 分支接了 `isDispatchAlert`）：读 `useCabinetSignal` 的快照语义与派生键，用 mock fetch 让 `activeDispatches[0].status` 从 running 变 interrupted 后 `store.refresh(true)` 实测 DOM。

```
pnpm exec vitest run --config runtime/tmp/scratch/round4/client/vitest.scratch.config.ts runtime/tmp/scratch/round4/client/signal.spec.tsx
```

## 现象与现场证据

```
BEFORE title= 专项跟进 · One class= matterDot running
AFTER  title= 专项跟进 · One class= matterDot running
state dispatch status= interrupted
```

- `sidebar-slots.tsx:32-36` 的派生键：`matter:${matter.matterId}:${matter.status}:${String(isMatterUnread(matter))}:${String((s.activeDispatches ?? []).some(d => d.matterId === matter.matterId))}:${String(matter.pendingQuestion != null)}`
- 该串只含「该 matter 是否有 activeDispatches」的 boolean，不含 `isDispatchRunning` / `isDispatchAlert` 状态；running→interrupted 时 `some(...)` 仍是 `true` → 派生字符串完全不变。
- `api.ts:535-538` 的 `useCabinetSignal` 把派生字符串交给 `useSyncExternalStore`；`Object.is(prev, next)` 相等 → 不重渲染 → `:46` 已改对的 `isDispatchAlert` waiting 分支根本没机会重算。
- 既有 `tests/client/round3-r5-client-order.spec.ts:82-110` 只从初态 interrupted 渲染断言 title 含「等待你确认」，覆盖不到 live 转换。
- 同类：`:111-115` 的 `createSeatHover` 派生键也漏了它渲染的 running/clearance/authorizedDirs/schedules 等字段。

## 根因（读码确认）

- 派生键（`useSyncExternalStore` 的快照）是手写字符串，只挑了部分状态；BUG-767 改了渲染条件却没把 `dispatch.status` 纳入键。

## 复现

1. 用 mock fetch 让 `activeDispatches[0].status = 'running'`，渲染 `createSeatLeading(store)({sessionId:'sess-m1'})`。
2. 把 mock 改成 `interrupted` 后 `await store.refresh(true)`（state 已是 interrupted）。
3. DOM 仍是 `class="matterDot running"`、title 无「等待你确认」；整页刷新从初态渲染才会是 waiting。

## 修复方案（候选，未选定）

- 方案 A：派生键追加该 matter 的 dispatch 状态串（或 `countAlertDispatches(s)` 数值）（代价：小，同时补 `createSeatHover` 的键）。
- 方案 B：这些小组件改用 `useCabinetState(store)` 订阅整个 snapshot（代价：每次 store 变化都重渲染，量很小）。
- 方案 C：把「matter 显示状态」收口成一个纯函数，派生键 = 该结果序列化（代价：需抽 helper 并改消费点）。

## 修好定义

- 值域：派生键含每个 active dispatch 的 `dispatchId:status`（排序后拼接）；无 dispatch → 空串；多 dispatch 任一状态变化都变键。`it()`：`BUG-777 a running → interrupted dispatch re-renders the sidebar leading dot to waiting`。
- 表示：`matterDispatchSignal` 把 dispatch 状态串进 `useCabinetSignal` 的键；`createSeatHover` 的键补上它渲染的 running / clearance / authorizedDirs / 下次日程 / unread / summary / specialistChildren 数。`it()`：`BUG-777 createSeatHover re-renders when the seat dispatch state changes`。
- 时序：`store.refresh(true)` 把 status 从 running 改成 interrupted 后，同一个 store 订阅立即重渲染，title 出现「等待你确认」且 class 不再 `running`。`it()`：第一条。
- 相反证据：`tests/client/round3-r5-client-order.spec.ts` 的 `BUG-767 an interrupted dispatch shows the waiting marker on the sidebar matter leading dot`（初态 interrupted 的既有用例）、`BUG-768 ...`；`action-board-and-native-ux` 的看板渲染用例继续绿。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/client/conversation/sidebar-slots.tsx` — 新增 `matterDispatchSignal(s, matterId)`，`createSeatLeading` 的 matter 派生键追加 dispatch 状态串；`createSeatHover` 的 seat/matter 派生键补齐其渲染字段（running/clearance/authorizedDirs/schedule/unread/summary/specialistChildren）。
- 回归：`tests/client/round4-r9-client-state.spec.ts` 两条 `BUG-777 ...`。修前红：leading `expected '专项跟进 · One' to contain '等待你确认'`，hover `expected '综合协调档机密级看账' to contain '执行中'`；修后绿。
- 相邻：`round3-r5-client-order`（BUG-767 初态）等 12 文件 108 tests 全绿。
