---
status: 已修
severity: P1
opened: 2026-12-07
---

# BUG-454：DSH 0.2.2 新增 6 国语言（`de`/`ja`/`fr`/`es`/`ru`/`pt`）下设置页「显示代码工作视图」开发者开关穿透泄漏

> 严重级别：P1（V5.5 消费级设置净化契约破口：在 DSH 0.2.2 内置的 6 种新语言下，开发者开关重新暴露在「设置 → 通用设置」中，用户拨开后可透出轨迹/代码差异/全量开发预设，破坏零困惑隔离壳）｜发现：2026-12-07（DSH 0.2.2 实机 Chrome CDP 多语言探索测试 + 读码确认）｜状态：已修 ｜ 审查：agent — 根因证据、SlotTestRuntime 真构建挂载/HMR 卸载回归、真实 Chrome 多语言复测、`pnpm check` 与 `pnpm check:ui` 全绿 ｜ 去向：none

## 现象与现场证据

- 在实时 Chrome 实例中打开「设置 → 通用设置」，依次切换语言为 `Deutsch`、`日本語`、`Français`：
  - `de`：`visibleSwitches` 出现 `Codieransicht anzeigen`（带可点击开关）；
  - `ja`：`visibleSwitches` 出现 `コーディングビューを表示`；
  - `fr`：`visibleSwitches` 出现 `Afficher la vue de codage`；
  - 读 `vendor/dsh/packages/client/ui-settings-general/src/client/locales.ts` 确认 `es`/`ru`/`pt` 同样有独立译文，全部命中泄漏。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 第 2585 行通过硬编码中/英 `aria-label` CSS 规则隐藏该开关：
  `[data-slot="settings.general.item"] > *:has([role="switch"][aria-label="显示代码工作视图"], [role="switch"][aria-label="Show coding view"]) { display:none; }`
- DSH `0.2.2` 内置 8 国语言后，非 `zh`/`en` 译文完全绕过该选择器。
- 实查 `vendor/dsh/packages/client/ui-settings-general/src/client/index.ts` 第 85–86 行与 `vendor/dsh/packages/client/ui-slots/src/index.ts` 第 1198 行：该行注册在 `list` 插槽 `settings.general.item` 的 `id: 'developer-tools'`（默认 `priority: 0`），DSH 原生支持同 `id` 低 `priority`（如 `priority: -10`）无条件遮蔽。

## 复现

1. 打开「设置 → 通用设置」，将语言切换为 `Deutsch` 或 `日本語` 或 `Français`。
2. 向下滚动通用设置，底部可见「Codieransicht anzeigen / コーディングビューを表示 / Afficher la vue de codage」开发者开关。

## 修复方案（选定）

- 在客户端插槽注册（[`packages/dsh-smart-assistant/src/client/brand-and-home.ts`](../../../packages/dsh-smart-assistant/src/client/brand-and-home.ts)）以 DSH 原生方式注册 `slots.register({ name: 'settings.general.item', id: 'developer-tools', order: 15, priority: -10 }, () => null)`，从组件层跨全部 8 国及未来任意语言彻底遮蔽开发者开关（HMR 卸载自动还原）。
- 移除 [`packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 中脆性的中/英 `aria-label` 隐藏 CSS（同步节省 Gate 7b 字符预算），并更新 `tests/client/` 与 `probes/cdp/webui-ux-walk.mjs` 断言。

## 修好定义

1. 在 `zh`/`en`/`de`/`ja`/`fr`/`es`/`ru`/`pt` 全部语言下，`settings.general.item` 的 `developer-tools` 行均不渲染，设置页不出现任何「显示代码工作视图 / Show coding view / Codieransicht anzeigen / …」开关。
2. 卸载插件后（HMR/dispose）原生条目自动恢复，不污染宿主。
3. 单元槽位测试 + 真实 Chrome 多语言复测全绿。

## 验收证据

- [`tests/client/companion-and-provenance.spec.ts`](../../../tests/client/companion-and-provenance.spec.ts) 校验移除脆性 `显示代码工作视图` CSS 并验证 `settings.general.item` `id: 'developer-tools'`（`priority: -10`）注册返回 `null`（通过）。
- [`tests/client/slot-runtime-integration.spec.ts`](../../../tests/client/slot-runtime-integration.spec.ts) 基于真实 `SlotTestRuntime` + 构建后 `lib/client/index.js` 验证遮蔽生效且卸载/HMR 后原生条目自动恢复（通过）。
- 实机 Chrome CDP 在 `Deutsch` / `日本語` / `Français` / `English` 下打开设置页复测，`visibleSwitches` 均为 `[]`。
- `pnpm check`（516/516 单测、17/17 门禁零警告）与 `pnpm check:ui` 全绿。
