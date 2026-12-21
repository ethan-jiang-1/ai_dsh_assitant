---
status: 排查中
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-768：subagent 预览的 re-register key 只含 child session id：同一子会话被重绑到别的席位/事项时不会重新注册

> 严重级别：P2（BUG-722 的 key 补了 dispatch-only child，但 `specialistChildKey` 仍只拼 childSessionIds，不含 seat/matter 绑定；重绑后 key 不变）｜发现：2026-12-21（Round-3 对抗审计）｜状态：排查中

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
