---
status: 已修
severity: P2
opened: 2026-12-06
---

# BUG-446：`syncAgentEffort` 迁至 `agent.model.select()` 后，首次写入的 `model/selection` 被误判为 `explicit_user_choice`，锁死后续席位推理档位修改

> 严重级别：P2（配置生效缺陷：修改席位 `capabilities.modelProfile.reasoningEffort` 后在已有会话上静默不生效）｜发现：2026-12-06（DSH 0.2.2 迁移后探索性测试）｜状态：已修（2026-12-06，方案 A + 路由联动已落地）｜审查：agent — 机械全绿 + 语义自审通过｜去向：none

## 现象与现场证据

- 迁至 DSH `0.2.2` 后，`syncAgentEffort` 首启自动调用 `agent.model.select()` 向 `ownEvents()` 写入 `model/selection(low)`；随后修改席位 `capabilities.modelProfile.reasoningEffort` 为 `medium` 并重新同步时，被误判为 `explicit_user_choice` 仍停留在 `low`（连 [open-matter-ask-sealed](../../../tests/fixtures/scenarios/open-matter-ask-sealed/session.v4.jsonl) 金样中此前亦记录了该误判）。

## 根因（读码确认）

- [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts) L688–698 仅检查 `own.some(e => e.type === 'model/selection')`，未区分宿主通过 `plugin:cabinet/effort-override(applied: true, to)` 紧随写入的默认选择与用户手动选择。

## 复现

1. 启动 `chief`（默认 `low`）完成首次 `syncAgentEffort`。
2. 修改 `chief` 的 `capabilities.modelProfile.reasoningEffort` 为 `medium` 并触发同步。
3. 观察 `agent.model.current().reasoningEffort` 停留在 `low`。

## 修复方案（已落地 · 方案 A + 路由联动）

- [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts) 顺序扫描 `ownEvents()`：配对抵消紧随 `plugin:cabinet/effort-override(applied: true, to)` 之后的同值 `model/selection`，仅将无宿主 trace 配对的 `model/selection` 判定为真实 `explicit_user_choice`；新增公开方法 `syncSeatEffort(seatId)`。
- [state-and-seat.ts](../../../packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts) 在新建与更新席位后即时调用 `roster.syncSeatEffort(...)`。
- 同步双跑刷新 [scenario-transcript.spec.ts](../../../tests/host/scenario-transcript.spec.ts) 金样不动点（确认误判 `explicit_user_choice` 恢复为 `primary_default_low`）。

## 修好定义与验证证据

- [skill-and-form-schema-parity.spec.ts](../../../tests/host/skill-and-form-schema-parity.spec.ts) 新增 `BUG-446` 回归用例（先红 → 修复后转绿）：实证 `low` → `medium` 配置变更生效，且随后模拟用户手动 `agent.model.select(high)` 仍被严格尊重。
- `pnpm check`（508/508 用例 + 17/17 门禁）与 `scenario-transcript` 双跑 0 diff 全绿。
