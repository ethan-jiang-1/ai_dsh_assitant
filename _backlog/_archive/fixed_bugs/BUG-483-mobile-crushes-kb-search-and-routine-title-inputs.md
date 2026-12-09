---
status: 已修
severity: P1
opened: 2026-12-07
---

# BUG-483：DSH 0.2.2 移动端（`390×844`）压扁「资料库」搜索框至 `158px` 与「新建规则」标题框至 `175px`，且移动端输入巡检存在扫描盲区

> 严重级别：P1（移动端核心表单与检索输入被压扁 + 回归探针盲区：`BUG-476` 刚确立窄屏输入框 `>= 180px` 守卫，但仅覆盖 `.dsha-quick-bar`/`.dsha-search-box`；在 `390×844` 移动端下，「记忆与成果 → 资料库」搜索框仅宽 `158px`、「流程规则 → 新建规则」标题框仅宽 `175px`，均跌破 `180px` 可用底线且被现役探针漏检）｜发现：2026-12-07（第三轮实机 Chrome CDP `probe1-audit.mjs` `SECTION 8`）｜状态：已修 ｜ 审查：agent — 机械门禁与实机 CDP 复测全绿 ｜ 去向：none

## 现象与现场证据

- 实机 Chrome CDP（`probe1-audit.mjs` `SECTION 8`）在 `390×844` 视口测量页面所有可见 `<input>`：
  - 「记忆与成果 → 资料库」`dsha-memhub-kb-input`：`w: 158, h: 24, rightOverflow: -180`（输入框未占满剩余宽度，右侧留出 180px 空洞）；
  - 「流程规则 → 新建规则」`dsha-routine-title`：`w: 175, h: 30`（与右侧下拉框挤在同一行，压至不足 180px）。
- 读码 [`probes/cdp/geometry-invariants.mjs`](../../../probes/cdp/geometry-invariants.mjs) 第 675 行：`mobileInputs` 选择器仅采集 `.dsha-quick-bar input, .dsha-search-box input`，未覆盖资料库搜索框、新建规则与席位表单等页内输入框。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/memory-hub-panel.ts`](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts) 第 313–317 行：`NInput` 放在普通 `.dsha-cab-row` 中且未设 `flex: 1` / 容器类，DSH 0.2.2 `Input` 组件回退至默认固有宽度 `158px`。
- [`packages/dsh-smart-assistant/src/client/routines-panel.ts`](../../../packages/dsh-smart-assistant/src/client/routines-panel.ts) 第 77–84 行：`dsha-routine-title` 仅设 `flex: 1` 未设 `minWidth: '200px'`，在 `390px` 窄容器下与「默认主理人」下拉同排被挤至 `175px`。
- [`probes/cdp/geometry-invariants.mjs`](../../../probes/cdp/geometry-invariants.mjs) 第 675 行遗漏采集常规页内主文本输入框。

## 复现

1. 将浏览器视口调至 `390×844`。
2. 打开「记忆与成果 → 资料库」观察搜索输入框仅 `158px` 宽。
3. 打开「流程规则 → 新建规则」观察「规则名称」输入框仅 `175px` 宽。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/memory-hub-panel.ts`](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts) 与 [`packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 为资料库检索行引入 `.dsha-kb-search`（`flex-wrap: wrap` + 首子项 `flex: 1 1 220px`）；在 [`packages/dsh-smart-assistant/src/client/routines-panel.ts`](../../../packages/dsh-smart-assistant/src/client/routines-panel.ts) 为 `dsha-routine-title` 施加 `.dsha-in-title`（`flex: 1 1 200px; min-width: 200px`）；在 [`probes/cdp/geometry-invariants.mjs`](../../../probes/cdp/geometry-invariants.mjs) 将二者纳入 `mobileInputs` 巡检。

## 修好定义

1. `390×844` 下 `dsha-memhub-kb-input` 与 `dsha-routine-title` 宽度均 `>= 200px` 且零横向溢出。
2. `geometry-invariants.mjs` 负例单测覆盖两个输入框被压扁时必红。

## 验收证据

- [`tests/checks/geometry-invariants.test.mjs`](../../../tests/checks/geometry-invariants.test.mjs)：验证 `mobileInputs` 采集器包含 `.dsha-kb-search input` 与 `[data-testid="dsha-routine-title"]` 且负例拦截 158px/175px 压扁。
- 实机 Chrome CDP `390×844` 复测：`kbWidth: 229px`、`routineTitleWidth: 299px`，`auditCurrentPage` 均为 0 违规。
- `pnpm check`（544/544 单测、17/17 门禁）与 `pnpm check:ui`（`walk: green`）全绿。
