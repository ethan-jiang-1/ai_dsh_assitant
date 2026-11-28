---
status: 已修
severity: P0
opened: 2026-11-28
---

# BUG-083：编辑活跃席位切换能力档位后，席位卡宣称新档位但绑定会话仍停留在旧档位

> 严重级别：P0（阻断）｜发现：2026-11-28｜状态：已修（归档）｜审查：agent — 经用户授权修复，通过机械门禁 `pnpm check`（73 tests / 17 gates）与无头 Chrome CDP 端到端实测｜去向：none（既定安全隔离契约对齐）
> 可关闭：是

## 症状

当席位（如 `chief`）已有真实对话后，进入「幕僚与档案 → 席位与工作台 → 编辑」将其能力档位从 `综合协调档`（`cabinet-general`）改为 `内密核算档`（`cabinet-sealed`）并保存：
- 席位卡片立刻显示为 `内密核算档`（`hunt-report.json` 中 `chiefCardAfterPresetEdit`）；
- 点击该席位「对话」进入会话，顶栏与运行态实际仍停留在 `综合协调档`（实机 CDP 证据：`runtime/tmp/v2-ux-hunt/shots/h08-edit-active-seat-preset.png` 与 `hunt-report.json` 中 `chiefChatHeaderAfterPresetEdit.hasGeneralLabel === true, hasSealedLabel === false`），造成界面显示档位与真实会话能力隔离边界不一致。

## 根因（已确认）

1. DSH `AgentPresetRegistry.select()` 对已发生首轮对话（`lastTurn > 0`）的会话强制锁定 `agentPreset`（抛出 `agent-preset/locked`）。
2. [cabinet-routes.ts](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts) 处理 `action === 'update'` 时仅将 `nextPreset` 写入 `cabinet.yaml` 并调用 `roster.syncDispatchTools()`，未对非空白/冷会话触发 6 步轮转；[roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts) 的 `enforceSeatPreset` 在检测到 `turn/start` 后直接跳过，导致席位卡与运行态会话档位永久分裂。

## 复现

1. 与 `首席幕僚` 完成至少 1 轮对话。
2. 在「席位与工作台」点 `首席幕僚 → 编辑`，将「能力档位」改为 `内密核算档` 并保存，再点「对话」进入会话。
3. 观察会话顶栏：仍显示 `综合协调档`，与席位卡展示的 `内密核算档` 矛盾。

## 修复关联

- [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts)（新增 `isSeatBusy` 与 `syncSeatPresetOrRotate`：空白活会话优先 `agentPresets.select` 原地切换；已启封或冷会话自动按 6 步协议无损轮转并迁移日程到绑定新 `preset` 的新会话）
- [cabinet-routes.ts](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts)（`update` 变更 `preset` 前先拦截忙碌席位返回 409；提交后执行 `syncSeatPresetOrRotate`，若轮转失败则回滚 `cabinet.yaml` 中的 `preset` 绝不留分裂态；停用席位改档位则清除旧 `currentSessionId` 以便重启时按新档位创建；返回 `rotated: true`）
- [cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts)（编辑保存触发自动轮转时展示明确提示）
- [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)
- [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)

## 修好定义

1. 当已有活跃（非空白）会话的席位修改 `preset`（或安全隔离等级关键变更）时，后端同步触发安全处理——提交更新时自动按 6 步协议轮转到绑定新 `preset` 的新会话（无损迁日程），严禁出现「席位卡显示新档位、绑定的根会话却仍跑旧档位」的分裂态。
2. 在 [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts) 增加活跃席位改档位测试，并在真实 Web 端到端验证席位卡与会话顶栏档位完全一致。

## 验收证据

- 宿主与路由集成：[cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts) 覆盖空白活会话原地切换与已启封（`turn/start`）会话自动 6 步轮转到新 `preset`；[cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts) 验证 `/api/cabinet.seat` 改档位返回 `rotated: true` 并绑定新会话；
- 实机无头 Chrome CDP（`runtime/tmp/bugfix-082-085-cdp/report.json`）：编辑 `chief` 切换至 `内密核算档` 后，`chiefCardHasSealed: true`、`hasSealedInHero: true`、`hasGeneralInHero: false`。
