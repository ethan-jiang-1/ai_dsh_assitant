---
status: 已修
severity: P1
opened: 2026-12-07
---

# BUG-478：待批准进修提案在「记忆与成果」缺失导致左栏角标虚高，且外源进修提案在 `AmbientDock` 陷入死胡同

> 严重级别：P1（核心闭环死胡同 + 导航角标说谎：左栏「记忆」角标计入待批准 `growthProposals`，但点进「记忆与成果」完全找不到这些待办；且通过「沉淀打法」产生或跨会话留存的外源进修提案在 `AmbientDock` 点「批准」仅弹错误提示要求回对话卡核对，而对话中并无该卡片，用户完全无法批准）｜发现：2026-12-07（第三轮隔离脏态实机 Chrome CDP `probe8-isolated-dirty-audit.mjs` `AUDIT 1 & 5`）｜状态：已修 ｜ 审查：agent — 机械门禁与实机 CDP 复测全绿 ｜ 去向：none

## 现象与现场证据

- 实机 Chrome CDP（`probe8-isolated-dirty-audit.mjs` `AUDIT 1`）在预埋 1 条冲突 + 1 条记忆提案 + 2 条待批准 `growthProposals` 的隔离脏态中：
  - 左栏底角标 `dsha-nav-memory-badge` 显示 `"4"`；
  - 点击「记忆」进入「记忆与成果」后：`containsGrowthTitle1: false, containsGrowthTitle2: false, hasAnyGrowthCard: false`，页面仅展示 1 条冲突与 1 条记忆提案，与角标 `"4"` 严重矛盾。
- 同次探索 `AUDIT 5`：在主理人客厅 `AmbientDock` 点击外源进修提案「竞品分析打法」（`origin: 'deliverable-distill'`, `untrustedContext: true`）的「批准」（`dsha-dock-growth-confirm`）：
  - 浮条报错 `"外源进修提案请在对话确认卡核对原文后再批准。"`，同时 `chatHasGrowthCard: false`（`GrowthTurnTail` 仅扫描当前轮 `propose_skill`/`ingest_knowledge` 工具调用），用户既无法在客厅批准，也无法在「记忆与成果」找到它。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/action-board.ts`](../../../packages/dsh-smart-assistant/src/client/action-board.ts) 第 213–214 行将 `state.growthProposals.filter(p => p.status === 'pending').length` 计入 `dsha-nav-memory-badge`，但 [`packages/dsh-smart-assistant/src/client/memory-hub-panel.ts`](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts) 从未读取或渲染 `state.growthProposals`。
- [`packages/dsh-smart-assistant/src/client/ambient-dock.ts`](../../../packages/dsh-smart-assistant/src/client/ambient-dock.ts) 第 91–93 行在 `topGrowth.untrustedContext` 为真时只写错误提示而不导航到可核对的确认页（`BUG-473` 已修复外源记忆冲突的三处死路，但遗漏了外源进修提案）。

## 复现

1. 在含待批准进修提案（特别是 `untrustedContext: true` 或来自 `distill-deliverable`）的状态下打开 Web UI。
2. 观察左栏「记忆」红点计数包含进修提案，点进「记忆与成果」全部/打法库/资料库均不可见。
3. 回到客厅在 `AmbientDock` 点击该外源进修提案的「批准」，弹出死路错误提示且页面无任何可核对卡片。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/memory-hub-panel.ts`](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts) 补齐 `dsha-memhub-growth` 待批准进修提案区（支持 `all`/`skills`/`kb` 筛选、打法正文编辑与统一 `NRiskConfirm` 外源二次风险确认）；[`packages/dsh-smart-assistant/src/client/ambient-dock.ts`](../../../packages/dsh-smart-assistant/src/client/ambient-dock.ts) 面对外源 `untrustedContext` 提案改为「前往核对 / Review」直达「记忆与成果」。

## 修好定义

1. 待批准 `growthProposals` 在「记忆与成果」可见、可忽略或批准，与 `dsha-nav-memory-badge` 计数一致。
2. `untrustedContext` 提案在 `AmbientDock` 路由至「记忆与成果」并经勾选 `NRiskConfirm` 后才提交批准。

## 验收证据

- [`tests/client/ux-invariants-contracts.spec.ts`](../../../tests/client/ux-invariants-contracts.spec.ts)：`UX Contract 5` 验证 `AmbientDock` 跳转与 `MemoryHub` `dsha-memhub-growth` + `NRiskConfirm` 勾选解锁。
- `pnpm check`（544/544 单测、17/17 门禁）与 `pnpm check:ui`（`walk: green`）全绿。
