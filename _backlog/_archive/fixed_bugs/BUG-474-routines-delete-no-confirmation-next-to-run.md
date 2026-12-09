---
status: 修复就绪
severity: P1
opened: 2026-12-07
---

# BUG-474：「流程规则」卡片破坏性「删除」按钮紧贴「立即试跑」且零二次确认，误点即永久删毁规则（含内置默认例程）

> 严重级别：P1（不可逆误删风险：在「流程规则」页面，每张规则卡的「删除」按钮紧挨主操作「立即试跑」（仅 6px 间距），点击即直接调 `POST api/cabinet.routine { action: 'delete' }` 永久抹除规则且零确认弹窗、零撤销）｜发现：2026-12-07（DSH 0.2.2 实机 Chrome CDP `B7-3-ROUTINES` 实证）｜状态：修复就绪

## 现象与现场证据

- 实机 Chrome CDP（`probe-b7.mjs` `B7-3-ROUTINES`）检查 3 张内置流程规则卡（`每日晨间简报`、`桌台表格离线核验`、`每周行业动态速览`）：每张卡右下角并排 `[删除, 立即试跑]`。
- 读码 [`packages/dsh-smart-assistant/src/client/routines-panel.ts`](../../../packages/dsh-smart-assistant/src/client/routines-panel.ts) 第 57 行与第 132 行：`onDelete` 无任何确认弹窗（不像 `cabinet-panel.ts` 使用原生 `NModal`），单击立即永久删除。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/routines-panel.ts`](../../../packages/dsh-smart-assistant/src/client/routines-panel.ts) 接入「删除」按钮时未接原生 `NModal` 二次确认对话框。

## 复现

1. 打开「流程规则」（左栏底部「规矩」）。
2. 在任意规则卡上点击「立即试跑」左侧 6px 处的「删除」。
3. 观察无任何确认对话框，规则当场永久消失且不可撤销。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/routines-panel.ts`](../../../packages/dsh-smart-assistant/src/client/routines-panel.ts) 为「删除」接入原生 `NModal` 确认弹窗（展示待删除规则名称与说明，提供「取消 / 确认删除」按钮；`Escape` 或点关闭安全取消，确认后才执行 `store.deleteRoutine(id)`）。

## 修好定义

1. 点击规则卡「删除」后弹出原生确认对话框，不立即调用 `deleteRoutine`。
2. 点击「取消」或关闭弹窗不删除规则；点击「确认删除」才真正删除并弹出成功 Toast。
3. 客户端单测（先红后绿）+ 实机 Chrome CDP 复测全绿。

## 验收证据

- [`tests/client/cabinet-ui-slots.spec.ts`](../../../tests/client/cabinet-ui-slots.spec.ts)：升级 `BUG-474` 回归，验证点击 `dsha-routine-del-*` 仅弹出确认弹窗，点「取消」保留规则不发删除请求，点「确认删除」（`dsha-routine-del-confirm`）才执行删除。
- 实机 Chrome CDP 复测：`BUG-474 -> { ok: true, modalOpen: true, stillExists: true, modalClosed: true }`。
- `pnpm check`（536/536 单测、17/17 门禁）与 `pnpm check:ui`（`walk: green`）全绿。
