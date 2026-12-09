---
status: 修复就绪
severity: P1
opened: 2026-12-07
---

# BUG-473：外源不可信记忆冲突在 `AmbientDock`、`TA 记得的` 与「原始档案」三处均呈主按钮「采纳」，点击必报死胡同错误且无跳转入口

> 严重级别：P1（多面交互死胡同：客厅输入栏浮条、`TA 记得的` 与「我的幕僚 → 原始档案」在面对外源不可信冲突时都亮出主按钮「采纳 / 采纳新规矩 / 采纳新观察」，用户点完必定挨一条报错「请在『记忆与成果』里确认后再采纳」，却没有任何按钮能直接跳去「记忆与成果」）｜发现：2026-12-07（DSH 0.2.2 实机 Chrome CDP `Z3-BOARD-DOCK-RISK` 实证）｜状态：修复就绪

## 现象与现场证据

- 实机 Chrome CDP（`probe-zone1-to-5.mjs` `Z3-BOARD-DOCK-RISK`）：
  - 客厅 `dsha-ambient-dock` 显示：`采纳新规矩「餐厅聚会人均预算…」？ 1/3 [采纳] [保留原样]`；
  - 点击 `dsha-dock-conflict-accept`（「采纳」）后立即在浮条顶部报错：`外部来源的覆盖请在「记忆与成果」里确认后再采纳。×`，无跳转操作。
- 读码确认：[`ambient-dock.ts`](../../../packages/dsh-smart-assistant/src/client/ambient-dock.ts) 第 66–68 行、[`session-views.ts`](../../../packages/dsh-smart-assistant/src/client/session-views.ts) 第 207–208 行、[`cabinet-panel.ts`](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 第 238–239 行存在完全相同的必错死胡同逻辑。

## 根因（读码确认）

- `BUG-169` 为防止外源不可信记忆冲突绕过 `NRiskConfirm` 弹窗直接覆盖落盘，在上述三处加了 `if (c.untrusted) { setErr(...); return }` 拦截，但未将按钮标签改为「前往核对」并导航至 `CABINET_MEMORY_PANEL_ID`（「记忆与成果」），导致按钮永远报错却不指路。

## 复现

1. 存在任意 `untrusted: true` 的待裁决记忆冲突。
2. 在客厅 `AmbientDock` 点击「采纳」，或在「TA 记得的」点击「采纳新规矩」，或在「我的幕僚 → 原始档案」点击「采纳新观察」。
3. 观察三处均弹出报错提示，用户必须手动切左栏再找入口。

## 修复方案（选定）

- 在 [`ambient-dock.ts`](../../../packages/dsh-smart-assistant/src/client/ambient-dock.ts)、[`session-views.ts`](../../../packages/dsh-smart-assistant/src/client/session-views.ts)、[`cabinet-panel.ts`](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 三处保持 `BUG-169` 安全防线（绝不绕过 `NRiskConfirm` 直写），同时对 `c.untrusted === true` 的冲突：
  - 将操作按钮文案明确标为「去核对」（`Review` / `前往核对`）；
  - 点击后直接调用 `ctx.layout?.selectPanel(CABINET_MEMORY_PANEL_ID)` 跳转至「记忆与成果」冲突核对区（若无 `layout` 则降级提示）。

## 修好定义

1. 三处界面对 `untrusted: true` 冲突仍绝不发起 `resolveConflict(..., 'accept_proposed')` 写盘（`BUG-169` 守卫保持全绿）。
2. 三处界面对外源冲突显示「前往核对」（英文 `Review in Vault`），点击后一步直达「记忆与成果」冲突裁决区。
3. 既有与新增客户端单测 + 实机 Chrome CDP 复测全绿。

## 验收证据

- [`tests/client/companion-and-provenance.spec.ts`](../../../tests/client/companion-and-provenance.spec.ts)：新增 `BUG-473` 回归，验证 `AmbientDock`、`TA 记得的` 与「我的幕僚 → 原始档案」三处面对 `untrusted: true` 冲突均显示「前往核对 / 前往「记忆与成果」核对」，点击直达 `CABINET_MEMORY_PANEL_ID` 且不调用 `api/cabinet.conflict` 写入。
- [`probes/cdp/webui-ux-walk.mjs`](../../../probes/cdp/webui-ux-walk.mjs)：`untrusted-conflict-blocked-in-dock` 同步升级校验点击后跳入 `dsha-memory-hub-panel` 且 `USER.md` 零改写，`pnpm check:ui`（`walk:dirty`）全绿。
- `pnpm check`（536/536 单测、17/17 门禁）全绿。
