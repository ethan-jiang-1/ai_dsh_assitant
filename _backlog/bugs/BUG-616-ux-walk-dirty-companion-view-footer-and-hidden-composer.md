---
status: 排查中
severity: P2
opened: 2026-12-10
---

# BUG-616：`pnpm walk:dirty` 在只读伴生页命中 `BUG-614` 隐藏输入框误报与粘性 `ViewFooter` 遮挡

> 严重级别：P2（仅影响 dirty-seed UX 巡检与只读伴生页粘性底栏遮挡/探针失配，不阻断 `pnpm check` 与 12 条冻结 E2E 旅程）｜发现：2026-12-10（[261210 问题卡](../_archive/settled_issues/261210-flash-agent-customization-surface.md) S5 `pnpm walk:dirty` 验证）｜状态：排查中

## 现象与现场证据

运行 `pnpm walk:dirty`（[webui-ux-walk.ts](../../probes/cdp/webui-ux-walk.ts)）报告 `walk: 6 failure(s)`（报告位于 `runtime/tmp/cdp/ux-walk-dirty-out/run-qIDXm3/report.json`），同时 `pnpm e2e`（12 条冻结旅程）与 `左栏 · 我的幕僚`（含 `layout-physics: violations: []`）均通过：

1. `lobby · TA 记得的: composer-clearance`：`{"name":"composer-clearance","ok":false,"clearance":-859,"composerTop":0,"contentBottom":859}`
2. `视口几何 · 1440x900`：`interactive-clipped-or-occluded`——`前往「记忆与成果」` 被 `hitTag: "dsha-view-footer"` 遮挡
3. `视口几何 · 1280x800`：`interactive-clipped-or-occluded`——`刷新` 被 `hitTag: "dsha-view-footer"` 遮挡
4. `视口几何 · 1024x768`：`interactive-clipped-or-occluded`——`刷新` 被粘性底部区域按钮遮挡
5. `视口几何 · 1024x560 (窄轨)`：`interactive-clipped-or-occluded`——`dsha-board-pending-send-pi-tier` 被 `hitTag: "dsha-uHasOq_viewFooterNote"` 遮挡
6. `英文与暗色叠加 · Cabinet Chrome 零中文与物理一致`：`en-us-dark-chrome-zero-cjk` 的 `lobbyViolations` 报告 `interactive-clipped-or-occluded`——`Open Memory & Vault` 被 `hitTag: "dsha-view-footer"` 遮挡

## 根因（读码确认）

- 先前已归档的 [BUG-614](../_archive/fixed_bugs/BUG-614-companion-view-resident-composer.md)（commit `0a711b7`）通过 [theme-surface.css](../../packages/dsh-smart-assistant/src/client/contract/theme-surface.css) 在只读伴生视图（`进展与成果` / `TA 记得的`）隐藏原生输入框（导致输入框 `getBoundingClientRect().top === 0`，使 `webui-ux-walk.ts` L754 / L1044 的 `composerClearanceProbe` 计算 `clearance = 0 - 859 = -859` 必然失败），并新增粘性 `ViewFooter`（[view-footer.tsx](../../packages/dsh-smart-assistant/src/client/conversation/view-footer.tsx)，`data-testid="dsha-view-footer"`）。
- 在 `1440x900` / `1280x800` / `1024x768` / `1024x560` 视口下，`ViewFooter` 遮挡伴生滚动区底部可交互按钮（`前往「记忆与成果」`、`刷新`、`dsha-board-pending-send-pi-tier` 等），而 `webui-ux-walk.ts` 与伴生容器底部留白未同步适配。

## 复现

1. 激活仓内 Node 24（`nvm use`）并构建（`pnpm build`）；
2. 执行 `pnpm walk:dirty`；
3. 观察到 `lobby · TA 记得的` 与 4 个桌面视口矩阵步骤出现上述 6 条 `composer-clearance` / `dsha-view-footer` 遮挡失败。

## 修复方案（候选，未选定）

- **方案 A**：在只读伴生页滚动容器底部预留不小于 `ViewFooter` 高度的安全内边距/滚动尾隙（使滚动到底的末行控件不被粘性底栏遮住），同时升级 `webui-ux-walk.ts` 的 `composerClearanceProbe` 在原生输入框处于 `display: none` 且存在 `[data-testid="dsha-view-footer"]` 时改测底栏上方净空。（代价：保留粘性底栏，需多视口精调容器 padding。）
- **方案 B**：将 `ViewFooter` 从粘性浮层改为伴生流内容底端静态块，并更新 `webui-ux-walk.ts` 跳过 `display: none` 原生输入框的净空误判。（代价：改动「回到对话继续」首屏常驻可达性，需复核 BUG-614 用户体验要求。）
