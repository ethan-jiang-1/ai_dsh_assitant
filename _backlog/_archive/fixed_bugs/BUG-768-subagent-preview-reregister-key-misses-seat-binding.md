---
status: 已修
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-768：subagent 预览的 re-register key 只含 child session id：同一子会话被重绑到别的席位/事项时不会重新注册

> 严重级别：P2（BUG-722 的 key 补了 dispatch-only child，但 `specialistChildKey` 仍只拼 childSessionIds，不含 seat/matter 绑定；重绑后 key 不变）｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/host/round3-r5-archive-neighbors.spec.ts` 4/4 绿（修前 4/4 红）· `tests/client/round3-r5-client-order.spec.ts` 4/4 绿（修前 4/4 红）· 相关 Round-2 suite 23/23 绿 ｜ 去向：none

## 抓法

读码审计：读 `client/conversation/subagent-preview-composer.tsx:44-59` 的 `specialistChildKey` 与 `selectCabinetSubagentPreview` 的 seat/matter 解析。

## 现象与现场证据

- 读码 `subagent-preview-composer.tsx:44-59`：`ids` 收集 `matter.specialistChildren` 的 cid 与 dispatch 的 childSessionId，`ids.sort(); return ids.join(',')`。
- 但 `selectCabinetSubagentPreview` 的返回还依赖 seat 的 displayName / matter.title 等；同一 child id 被重绑（`specialistChildren[seatA]=child` → 改到 seatB）时 key 不变 → selector 不重跑，预览条仍显示旧席/旧事项。
- BUG-722 的修法只补了「dispatch-only child」这一种变化，没有把绑定信息纳入 key。

## 根因（读码确认）

- re-register key 不完整：只覆盖「哪些 child 存在」，不覆盖「这些 child 属于哪个 seat / matter」；绑定变化时不会重新注册。

## 复现

1. 读 `subagent-preview-composer.tsx:44-59` 的 key 构造。
2. 造两份 state：同一 child id 的 `specialistChildren` 从 seatA 改到 seatB（matter 不变）→ key 相同，selector 不重跑。

## 修复方案（候选，未选定）

- 方案 A：key 里加入 seatId/matterId（如 `${cid}:${seatId}:${matterId}`）（代价：小）。
- 方案 B：把 selector 改成订阅 state 的完整投影（代价：可能频繁重算）。
- 方案 C：改用 `useSyncExternalStore` 的订阅式 selector（代价：改结构）。

## 修好定义

- 值域：同一 child id 从 finance 重绑到 research → preview re-register key 变化 → 重新注册；仅 hydration 的旧场景仍绿。`tests/client/round3-r5-client-order.spec.ts` 的 `it('BUG-768 rebinding a specialist child to another seat re-registers the preview selector')`。
- 表示：key 从 child id 列表改为 `${cid}@${matterId}:${seatId}`（dispatch 源用 `${childSessionId}@${matterId ?? ''}:${toSeatId}`），把 seat/matter 绑定纳入。
- 时序：store 刷新后 key 变化 → dispose 旧 entry + register 新 entry。
- 相反证据：`tests/client/round2-r6-board-projection.spec.ts` 的 BUG-722 重注册测试绿。

## 修复落地（2026-12-21）

- 变更：`client/conversation/subagent-preview-composer.tsx` 的 `specialistChildKey` 纳入 seat/matter 绑定。
- 回归：`tests/client/round3-r5-client-order.spec.ts` 的 BUG-768 it（修前红 → 修后绿）。
