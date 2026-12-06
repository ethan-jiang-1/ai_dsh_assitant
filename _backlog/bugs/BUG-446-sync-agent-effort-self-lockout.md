---
status: 排查中
severity: P2
opened: 2026-12-06
---

# BUG-446：`syncAgentEffort` 迁至 `agent.model.select()` 后，首次写入的 `model/selection` 被误判为 `explicit_user_choice`，锁死后续席位推理档位修改

> 严重级别：P2（配置生效缺陷：修改席位 `capabilities.modelProfile.reasoningEffort` 后在已有会话上静默不生效）｜发现：2026-12-06（DSH 0.2.2 迁移后探索性测试）｜状态：排查中

## 现象与现场证据

- 在 DSH `0.2.1` 中，席位默认推理强度通过 `agent/request` 钩子临时覆盖，不会向会话日志写入 `model/selection` 事件；迁至 DSH `0.2.2` 后，[roster-bridge.ts](../../packages/dsh-smart-assistant/src/host/roster-bridge.ts) L704 改为在首启时直接调用 `agent.model.select({ ...current, reasoningEffort: ReasoningEffortId(targetEffort) })`。
- 使用真实 `createRealCabinetHarness({ mountRoster: true })` 实测复现：
  - `chief`（默认 `reasoningEffort: 'low'`）首次激活后：`PROBE_B_INITIAL_EFFORT: low`，且 `agent.session.ownEvents()` 新增 1 条 `model/selection`（`{ provider: 'mock', model: 'mock', reasoningEffort: 'low' }`）；
  - 随后修改 `chief` 的 `capabilities.modelProfile.reasoningEffort` 为 `'medium'` 并重新触发 `syncAgentEffort(chiefAgent)`；
  - 实测结果：`PROBE_B_EFFORT_AFTER_SEAT_UPDATE: low`（未更新为 `'medium'`，被 L689–698 误判为 `explicit_user_choice` 跳过）。

## 根因（读码确认）

- [roster-bridge.ts](../../packages/dsh-smart-assistant/src/host/roster-bridge.ts) L688–698 仍沿用 `0.2.1` 判定逻辑：只要 `agent.session.ownEvents()` 中存在任意带 `reasoningEffort` 的 `model/selection` 事件，就判定为 `hasExplicitUserChoice = true` 并直接 `return`。
- 在 `0.2.2` 下，`syncAgentEffort` 自己在首启调用 `agent.model.select()` 写入了第一条 `model/selection` 事件，后续任何同步或重启都无法区分「宿主默认写入的 `model/selection`」与「用户在模型选择器中显式手选的 `model/selection`」，导致通过「我的幕僚」或 `seat.yaml` 调整席位 `reasoningEffort` 永久失效。

## 复现

1. 启动 `dsh-smart-assistant@0.3.0`，激活 `chief`（默认 `reasoningEffort: 'low'`）或 `finance`（默认 `reasoningEffort: 'high'`）。
2. 检查该会话 `ownEvents()`，可见宿主自动写入的 `model/selection` 事件。
3. 在「我的幕僚」或 `seat.yaml` 中修改该席位的 `capabilities.modelProfile.reasoningEffort`（例如 `low` → `medium`），重启或重新触发 `syncAgentEffort`。
4. 观察 `agent.model.current().reasoningEffort` 仍停留在旧值 `low`，且 trace 记录 `reason: 'explicit_user_choice'`。

## 修复方案（候选，未选定）

- 方案 A（推荐）：利用已有的 `plugin:cabinet/effort-override`（`ignorable: true`）trace 事件对齐——仅当最后一条 `model/selection` 事件的 `seq` 晚于最近一次宿主写入的 `effort-override(applied: true)`（或值与宿主最近写入的 `to` 不同）时，才判定为用户显式手选；否则允许按最新席位配置更新（代价：需处理 trace 延迟/排序边界并补跨重启与手动覆盖的双向单测）。
- 方案 B：在「我的幕僚」修改席位 `reasoningEffort` 的 HTTP 路由（`seat-update`）中，同步对存活会话直调 `agent.model.select()`（代价：仅覆盖经 Web UI 修改的场景，手改 `seat.yaml` 后重启仍不会生效）。
