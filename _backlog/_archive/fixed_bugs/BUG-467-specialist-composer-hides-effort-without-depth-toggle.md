---
status: 修复就绪
severity: P1
opened: 2026-12-07
---

# BUG-467：1v1 专席与临时对话未挂载「日常快答 / 深度研判」，原生模型按钮却仍被全局隐藏推理深度标识

> 严重级别：P1（关键状态不可见：在「机要秘书 / 调研与情报官 / 财务与数据官」1v1 直连对话与临时对话中，输入栏没有「日常快答 / 深度研判」开关，却仍被全局 CSS 隐藏了原生模型按钮上的 `Low/High` 推理深度标签，用户完全无法感知当前思考深度）｜发现：2026-12-07（DSH 0.2.2 实机 Chrome CDP `C7-FINANCE-COMPANION` 实证）｜状态：修复就绪

## 现象与现场证据

- 实机 Chrome CDP（`probe-c4-c7-forms-proxy-dark-mobile.mjs` `C7-FINANCE-COMPANION`）打开 `财务与数据官`（`finance`）1v1 专席：
  - `finSurface: "specialist"`
  - `finHasComposerControls: false`（`createComposerControls` 仅在 `isPrimarySurfaceSession` 挂载）
  - `finEffortVisible: false`（模型按钮里的 `triggerEffort` span 仍为 `display: none`）。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 第 2568 行使用全局无条件选择器 `[data-composer-card] button[aria-haspopup="menu"][aria-busy] > span + span { display:none; }`，未限定当前输入栏确实挂载了 `[data-testid="dsha-input-depth-toggle"]`。

## 复现

1. 打开「我的幕僚」，点击任意专席（如「财务与数据官」）的「1v1 直连」。
2. 观察输入栏：左侧无「日常快答 / 深度研判」切换器，右侧模型选择器按钮也看不到任何推理深度标识。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 将该规则收窄为 `[data-composer-card]:has([data-testid="dsha-input-depth-toggle"]) button[aria-haspopup="menu"][aria-busy] > span + span { display:none; }`：仅在确实存在「日常快答 / 深度研判」时隐藏重复的原生 `triggerEffort`；1v1 专席与临时对话自动恢复原生推理深度标识。

## 修好定义

1. 主理人主场与专事会话继续隐藏模型按钮上的重复 `Low/High` 标签。
2. 1v1 专席（如 `finance` / `research` / `secretary`）与临时对话恢复显示原生模型按钮的推理深度标识（`finEffortVisible === true`）。
3. 客户端单测 + 实机 Chrome CDP 复测全绿。

## 验收证据

- [`tests/client/companion-and-provenance.spec.ts`](../../../tests/client/companion-and-provenance.spec.ts)：校验 `ALL_CABINET_THEME_CSS` 仅在 `[data-composer-card]:has([data-testid="dsha-input-depth-toggle"])` 存在时隐藏原生推理深度标识，零 `!important` / `[class*=]`。
- 实机 Chrome CDP 复测：`BUG-467 -> { ok: true, lobbyEffort: { w: 0, h: 0, text: "Low", display: "none" }, specEffort: { w: 28, h: 20, text: "High", display: "block" }, hasDepthToggle: false }`。
- `pnpm check`（536/536 单测、17/17 门禁）与 `pnpm check:ui`（`walk: green`）全绿。
