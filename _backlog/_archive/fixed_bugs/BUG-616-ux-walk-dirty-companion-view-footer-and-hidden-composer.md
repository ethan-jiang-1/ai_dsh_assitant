---
status: 已修
severity: P2
opened: 2026-12-10
---

# BUG-616：`pnpm walk:dirty` 在只读伴生页命中 `BUG-614` 隐藏输入框误报与粘性 `ViewFooter` 遮挡

> 严重级别：P2（仅影响 dirty-seed UX 巡检与只读伴生页粘性底栏遮挡/探针失配，不阻断 `pnpm check` 与 12 条冻结 E2E 旅程）｜发现：2026-12-10（[261210 问题卡](../settled_issues/261210-flash-agent-customization-surface.md) S5 `pnpm walk:dirty` 验证）｜状态：已修 ｜ 审查：agent — `pnpm walk:dirty` 6→0（run-7xTl6H）、`pnpm check` 642/642 + 17 门禁、`pnpm e2e` 12/12 全绿；不改产品布局 ｜ 去向：none

## 现象与现场证据

运行 `pnpm walk:dirty`（[webui-ux-walk.ts](../../../probes/cdp/webui-ux-walk.ts)）报告 `walk: 6 failure(s)`（报告位于 `runtime/tmp/cdp/ux-walk-dirty-out/run-qIDXm3/report.json`），同时 `pnpm e2e`（12 条冻结旅程）与 `左栏 · 我的幕僚`（含 `layout-physics: violations: []`）均通过：

1. `lobby · TA 记得的: composer-clearance`：`{"name":"composer-clearance","ok":false,"clearance":-859,"composerTop":0,"contentBottom":859}`
2. `视口几何 · 1440x900`：`interactive-clipped-or-occluded`——`前往「记忆与成果」` 被 `hitTag: "dsha-view-footer"` 遮挡
3. `视口几何 · 1280x800`：`interactive-clipped-or-occluded`——`刷新` 被 `hitTag: "dsha-view-footer"` 遮挡
4. `视口几何 · 1024x768`：`interactive-clipped-or-occluded`——`刷新` 被粘性底部区域按钮遮挡
5. `视口几何 · 1024x560 (窄轨)`：`interactive-clipped-or-occluded`——`dsha-board-pending-send-pi-tier` 被 `hitTag: "dsha-uHasOq_viewFooterNote"` 遮挡
6. `英文与暗色叠加 · Cabinet Chrome 零中文与物理一致`：`en-us-dark-chrome-zero-cjk` 的 `lobbyViolations` 报告 `interactive-clipped-or-occluded`——`Open Memory & Vault` 被 `hitTag: "dsha-view-footer"` 遮挡

## 根因（读码确认）

- 先前已归档的 [BUG-614](BUG-614-companion-view-resident-composer.md)（commit `0a711b7`）通过 [theme-surface.css](../../../packages/dsh-smart-assistant/src/client/contract/theme-surface.css) 在只读伴生视图（`进展与成果` / `TA 记得的`）隐藏原生输入框（导致输入框 `getBoundingClientRect().top === 0`，使 `webui-ux-walk.ts` L754 / L1044 的 `composerClearanceProbe` 计算 `clearance = 0 - 859 = -859` 必然失败），并新增粘性 `ViewFooter`（[view-footer.tsx](../../../packages/dsh-smart-assistant/src/client/conversation/view-footer.tsx)，`data-testid="dsha-view-footer"`）。
- 在 `1440x900` / `1280x800` / `1024x768` / `1024x560` 视口下，`ViewFooter` 遮挡伴生滚动区底部可交互按钮（`前往「记忆与成果」`、`刷新`、`dsha-board-pending-send-pi-tier` 等），而 `webui-ux-walk.ts` 与伴生容器底部留白未同步适配。
- 同一轮 walk 的 `last-card-not-occluded`（显式滚动到底后命中最后一张卡）**通过**，`composer-clearance` 的 `composerTop: 0` 也直接证明命中的是 `display: none` 输入框；因此 6 项均为探针未适配 BUG-614 新布局的假失败，而非产品布局回归。

## 复现

1. 激活仓内 Node 24（`nvm use`）并构建（`pnpm build`）；
2. 执行 `pnpm walk:dirty`；
3. 观察到 `lobby · TA 记得的` 与 4 个桌面视口矩阵步骤出现上述 6 条 `composer-clearance` / `dsha-view-footer` 遮挡失败。

## 修复方案（已选定）

- **方案 C（选定，探针侧适配）**：
  1. [webui-ux-walk.ts](../../../probes/cdp/webui-ux-walk.ts) 的 `composerClearanceProbe` 只在**可见**输入框（`getBoundingClientRect()` 宽高非零）存在时才测净空；`display: none` 的原生 composer 不再制造 `clearance = 0 - 859 = -859`。
  2. [geometry-invariants.ts](../../../probes/cdp/geometry-invariants.ts) 的 `PAGE_GEOMETRY_COLLECTOR_JS` 把可见 `[data-testid="dsha-view-footer"]` 视作滚动地板——仅当该滚动容器仍可继续滚动（`scrollTop < scrollHeight - clientHeight - 1`）且控件不在 footer 内时，用 footer 顶部收紧 `effBottom`；滚动到底仍被遮住的控件仍会红。
- **方案 A 否决**：`ViewFooter` 是 `position: sticky` 的 in-flow 底栏，滚动到底会自然回到内容末尾；walk 自带的 `last-card-not-occluded` 已通过。问题不是“容器底部留白不足”，加 padding 只会把假失败挪到别的滚动位置。
- **方案 B 否决**：把底栏改成静态块会改变 BUG-614 故意保留的“回到对话继续”首屏常驻可达性，属于产品体验变更，与本缺陷的探针失配无关。

## 修好定义

- `pnpm walk:dirty` 从 **6 failures 降到 0**：`lobby · TA 记得的: composer-clearance`、4 个桌面视口几何步骤与 `en-us-dark-chrome-zero-cjk` 全部转绿。
- `composerClearanceProbe` 只认**可见**输入框；真实可见 composer 的 Chat 步骤仍执行净空检查，隐藏 composer 的伴生页不再误报。
- 几何不变量只在滚动容器仍可继续滚动时把 `ViewFooter` 当滚动地板；滚动到底仍被底栏遮住的控件仍会判红（不削弱守卫）。
- `pnpm check`（含 `geometry-invariants.test.ts` 8/8；642/642 + 17 门禁）与 `pnpm e2e`（12/12）全绿。
- 不改 `packages/dsh-smart-assistant/src/client/` 与 `theme-surface.css`：`ViewFooter` 仍为粘性底栏，产品布局与体验不变。

## 修复证据

- 修复前：`pnpm walk:dirty` → `walk: 6 failure(s)`（`runtime/tmp/cdp/ux-walk-dirty-out/run-LwhZjH/report.json`）。
- 修复后：`pnpm walk:dirty` → `walk: green`（0 failures，`run-7xTl6H`）；`composer-clearance`、4 个桌面视口几何与 `en-us-dark` 全部转绿。
- `pnpm check`：typecheck / lint / dup（0 clones）/ 642 测试 / 17 门禁全绿；`pnpm e2e`：12/12 冻结旅程绿。
- 联动面：只改 `probes/cdp/webui-ux-walk.ts` 与 `probes/cdp/geometry-invariants.ts`，零 `packages/` 产品改动。
