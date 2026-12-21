---
status: 排查中
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-767：BUG-721 只修了 role-projection：侧栏 leading dot 与 2s 轮询仍只认 waiting_approval，`interrupted` 派单被当普通状态

> 严重级别：P2（`sidebar-slots.tsx:46` 的 `waiting` 与 `client/index.ts:65` 的 `fast` 仍用 `d.status === waiting_approval`，没有用 isDispatchAlert（含 interrupted））｜发现：2026-12-21（Round-3 对抗审计）｜状态：排查中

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
