---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-767：BUG-721 只修了 role-projection：侧栏 leading dot 与 2s 轮询仍只认 waiting_approval，`interrupted` 派单被当普通状态

> 严重级别：P2（`sidebar-slots.tsx:46` 的 `waiting` 与 `client/index.ts:65` 的 `fast` 仍用 `d.status === waiting_approval`，没有用 isDispatchAlert（含 interrupted））｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/host/round3-r5-archive-neighbors.spec.ts` 4/4 绿（修前 4/4 红）· `tests/client/round3-r5-client-order.spec.ts` 4/4 绿（修前 4/4 红）· 相关 Round-2 suite 23/23 绿 ｜ 去向：none

## 抓法

读码审计：grep `waiting_approval` 在 client 的残余用法，对照 Round-2 BUG-721 只改了 role-projection 的 `isDispatchAlert`。

## 现象与现场证据

- 读码 `client/conversation/sidebar-slots.tsx:46`：`const waiting = matter.status === 'waiting_approval' || (state.activeDispatches ?? []).some(d => d.matterId === matter.matterId && d.status === 'waiting_approval')`。
- `client/index.ts:65`：`const fast = (st.activeDispatches ?? []).some(d => isDispatchRunning(d) || d.status === 'waiting_approval')`。
- 对照 `client/contract/api.ts:447`：`isDispatchAlert = d => d.status === 'waiting_approval' || d.status === 'interrupted'`；role-projection 已用它（BUG-721 修复）。
- 因此 `interrupted` 的派单在侧栏不显示「等待你确认」的 leading dot、也不进 2s 快轮询（保持 6s）。

## 根因（读码确认）

- BUG-721 的根因是「interrupted 被当 ready」；当时只在 role-projection 的 computeEngagementStatus 用了 isDispatchAlert，侧栏 dot 与轮询的同类判断没跟着改 → 同一语义在别的消费点不一致。

## 复现

1. 造一个 `activeDispatches` 里 status='interrupted' 的 matter；渲染 sidebar-slots 的 leading dot → 不显示等待。
2. 看 `client/index.ts:65` 的 fast 判定 → false。
3. 对照 `api.ts:447` 的 isDispatchAlert 定义。

## 修复方案（候选，未选定）

- 方案 A：两处改用 `isDispatchAlert(d)`（代价：小）。
- 方案 B：把「alert dispatch」的判定收口到 api 的唯一谓词并在全客户端替换（代价：扫一遍消费点）。
- 方案 C：给 interrupted 单独做文案/状态（代价：产品要定）。

## 修好定义

- 值域：`interrupted` 的 activeDispatch → 侧栏 matter leading dot 的 title 含「等待你确认」；`waiting_approval` 与 `running` 判定不变。`tests/client/round3-r5-client-order.spec.ts` 的 `it('BUG-767 an interrupted dispatch shows the waiting marker on the sidebar matter leading dot')`。
- 表示：两处改用 `isDispatchAlert`（含 interrupted），与 BUG-721 的 role-projection 同判。
- 时序：dispatch 状态变 interrupted 后，下一次 snapshot 渲染即显示 waiting。
- 相反证据：`tests/client/round2-r6-board-projection.spec.ts` 等既有 board 测试绿。

## 修复落地（2026-12-21）

- 变更：`client/conversation/sidebar-slots.tsx` 的 waiting 判定与 `client/index.ts` 的 fast poll 判定改用 `isDispatchAlert`。
- 回归：`tests/client/round3-r5-client-order.spec.ts` 的 BUG-767 it（修前红 → 修后绿）。
