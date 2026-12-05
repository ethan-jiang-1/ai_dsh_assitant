---
status: 已修
severity: P0
opened: 2026-12-05
---

# BUG-417：输入栏「快答 / 深想」与原生模型选择器分裂——默认会话高亮「深想」却被宿主降档至 `low` 且点击「深想」完全无响应

> 严重级别：P0（核心输入栏推理深度控件直接表里不一且拒收点击：界面高亮「深想」实际跑 `low` 并丢弃深度拆解指引，点击「深想」静默短路；选 `Max`/`Off` 后还会反向失步）｜发现：2026-12-05（读码交叉核对 `vendor/dsh` 确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm cdp:journeys`（8/8） + `pnpm walk:dirty`（全绿） + live CDP 实机探针全绿｜去向：none
> 可关闭：是

## 现象与现场证据
- 在默认 DeepSeek 模型（目录默认推理强度为 `'high'`）的新建主理人或专事会话中：
  1. 输入栏左下角分段按钮直接将 **`深想`** 高亮为选中态（`isDeep === true`）。
  2. 用户想确认深度思考、点击 **`深想`** 时，按钮因 `if (!isDeep)` 短路而**完全无反应**，不会向宿主发送 `POST /api/cabinet.turn-intent`。
  3. 用户发出消息后，宿主 `bindPrimaryEffort` 查见 `turnIntent.depthMode === 'quick'` 且会话 `ownEvents()` 中尚无用户显式 `model/selection` 事件，于是**强行把本轮推理强度压降至 `low`（`primary_default_low`）**，且 `consumeTurnGuidance` 不注入 `[Turn Intent Guidance]` 深度拆解指引——界面显示「深想」、实跑「快答」。
- 另一变体：当用户在右侧原生 `ModelSelect` 中切换为 `Max` 或 `Off` 时，`readNativeModelState` 只识别 `'high'` 与 `'low'`，返回 `high: undefined`，前端回退到陈旧的 `intent.depthMode`——导致实跑 `Max` 却高亮「快答」（点「快答」也短路不生效），或实跑 `Off` 却高亮「深想」。

## 根因（读码确认）
- [`vendor/dsh/packages/llm/llm-deepseek/src/model-info.ts`](../../../vendor/dsh/packages/llm/llm-deepseek/src/model-info.ts) 第 89–96 行默认 DeepSeek 推理强度为 `'high'`；[`vendor/dsh/packages/client/ui-model-selection/src/client/directory.ts`](../../../vendor/dsh/packages/client/ui-model-selection/src/client/directory.ts) 第 179–183 行在无显式 `model/selection` 前将 `current` 设为目录默认值（`'high'`）。
- [`packages/dsh-smart-assistant/src/client/composer-controls.ts`](../../../packages/dsh-smart-assistant/src/client/composer-controls.ts) 第 28–29、80–81、92–93 行：直接把包含目录默认值的 `cur.reasoningEffort === 'high'` 当作 `isDeep = true` 覆盖 `intent.depthMode`，且第 93 行写 `onClick: () => { if (!isDeep) update({ depthMode: 'deep' }) }` 导致点击「深想」无任何效果；同时未处理 `'max'` / `'off'` / `'medium'` 档位。
- 宿主 [`packages/dsh-smart-assistant/src/host/service.ts`](../../../packages/dsh-smart-assistant/src/host/service.ts) 第 540–542 行默认 `getTurnIntent` 为 `{ depthMode: 'quick' }`，[`packages/dsh-smart-assistant/src/host/roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts) 第 596–620 行仅在 `turnIntent.depthMode === 'deep'`、`explicitDepth === true` 或 `ownEvents()` 存在 `model/selection` 时放行，否则压至 `low`。前后端对「未显式选择会话的默认档位」持有相反真相。

## 复现
1. 使用默认 DeepSeek 模型（默认 `reasoningEffort: 'high'`）新建一个主理人或事项会话（尚无 `model/selection` 事件）。
2. 观察输入栏：左侧分段控件高亮「深想」，点击「深想」无任何网络请求。
3. 发送一条复杂问题并检查会话日志与模型请求：请求实际以 `reasoningEffort: 'low'`（`primary_default_low`）发出，且不含深度思考 `[Turn Intent Guidance]`。
4. 在右侧模型选择器选 `Max` 或 `Off` 后再看左侧分段控件：显示与原生档位脱节且反向点击被短路。

## 修复方案（候选，未选定）
- 方案 A（以 `turnIntent` + 显式选择态为单一真相，并映射全量原生档位）：在无会话显式 `model/selection` 时以宿主实际生效档位（默认 `quick`）决定高亮，单调映射全部原生档位（`off`/`low` → 快答，`high`/`max` → 深想），且点击「深想」在 `intent.depthMode !== 'deep'` 时始终提交 `{ depthMode: 'deep' }`。代价：需由宿主在 `cabinet.state` 透出或客户端判定当前会话是否存在显式 `model/selection`。
- 方案 B（新建主理人/事项会话时同步落盘初始 `model/selection: low`）：让原生 `ModelSelect` 与宿主默认 `low` 从 Day-0 对齐。代价：会在空白会话日志写入合成事件，需额外确认不影响 `blank` 判定。

## 修好定义

- composer-controls 与宿主 bindPrimaryEffort 以显式 modelSelection/turnIntent 为准：仅在存在显式选型时映射 deep/quick，点击深想无显式选型时主动调用 directory.select 并兼容全档位映射。

## 验收证据

- 收口归档卡片：[261205-bugs-395-424-systemic-remediation.md](../settled_issues/261205-bugs-395-424-systemic-remediation.md)（Slice 1 · Wave 1）
- 关联验证套件：[companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts)、[cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)
- 验证结果：全仓 `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm cdp:journeys`（8/8）、`pnpm walk:dirty`（4 视口全绿）与 fresh dev 实例实机 CDP 复测全部通过；`pnpm verify-notes-archive` 封条校验通过。
