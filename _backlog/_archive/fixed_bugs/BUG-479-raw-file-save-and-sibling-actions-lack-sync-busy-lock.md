---
status: 已修
severity: P1
opened: 2026-12-07
---

# BUG-479：「原始档案编辑」保存文件与伴生页签/卡片操作缺少同步 `busyRef` 单飞锁，双击并发触发 `HTTP 409`

> 严重级别：P1（并发写冲突与数据提示错乱：双击「我的幕僚 → 原始档案编辑 → 保存文件」连续发出两次带相同 `expectedSha256` 的 `POST /api/cabinet.file`，第二次稳定返回 `HTTP 409 Conflict`；同类问题同时存在于 `session-views.ts`、`matter-cards.ts`、`growth-slots.ts`、`sidebar-slots.ts` 与 `composer-controls.ts`，仅用异步 `useState` 无法挡住同一帧双击）｜发现：2026-12-07（第三轮实机 Chrome CDP `probe4-real-en-dark-proxy-menus.mjs` `TEST 4` 与全客户态 `busyRef` 审计）｜状态：已修 ｜ 审查：agent — 机械门禁与实机 CDP 复测全绿 ｜ 去向：none

## 现象与现场证据

- 实机 Chrome CDP（`probe4-real-en-dark-proxy-menus.mjs` `TEST 4`）在「我的幕僚 → 原始档案编辑」修改文本后同步双击 `dsha-file-save`：
  - `disabledBefore: false`, `disabledAfter1: false`；
  - 网络诊断捕获失败请求：`'http 409: http://127.0.0.1:62801/api/cabinet.file'`。
- 全仓读码扫描确认兄弟面均缺少同步 `useRef` 单飞锁：
  - [`packages/dsh-smart-assistant/src/client/cabinet-panel.ts`](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 第 454–462 行：`dsha-file-save` 绑定 `disabled: !fileReady || saving`，但 `runAction()` 从未设置 `saving` 或 `savingRef`；
  - [`packages/dsh-smart-assistant/src/client/session-views.ts`](../../../packages/dsh-smart-assistant/src/client/session-views.ts) 第 72、107、180 行、`matter-cards.ts` 第 99 行、`growth-slots.ts` 第 46/104 行、`sidebar-slots.ts` 第 86/281 行、`composer-controls.ts` 第 134 行均使用 React `useState` 布尔值防重，同一事件循环内的连续点击可绕过保护发出重复 POST。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/cabinet-panel.ts`](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 的 `dsha-file-save` 点击回调未复用 `savingRef`/`setSaving`；其余兄弟组件未按 `client-ui-contribution` 6-Blade Checklist #3 使用同步 `useRef` 单飞锁。

## 复现

1. 打开「我的幕僚 → 高级设置 → 原始档案编辑」，对 `USER.md` 做一处修改。
2. 快速双击「保存文件」（`dsha-file-save`）。
3. 观察网络层连续发出两条携带同一 `expectedSha256` 的 `POST /api/cabinet.file`，第二条返回 `HTTP 409` 并可覆盖成功提示为冲突报错。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/chrome/primitives.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/primitives.ts) 抽取同步单飞钩子 `useBusyLock()`，接入 [`packages/dsh-smart-assistant/src/client/cabinet-panel.ts`](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts)（含 `dsha-file-save` 与冲突裁决）及伴生表面（`session-views.ts`、`matter-cards.ts`、`growth-slots.ts`、`sidebar-slots.ts`、`composer-controls.ts`、`ambient-dock.ts`、`memory-hub-panel.ts`）。

## 修好定义

1. 「原始档案编辑」双击 `dsha-file-save` 在请求在途期间严格只发 1 次 `POST /api/cabinet.file`，零 `HTTP 409`。
2. 伴生页签/卡片/顶栏归档/成长卡均改为同步 ref 锁防重入。

## 验收证据

- [`tests/client/ux-invariants-contracts.spec.ts`](../../../tests/client/ux-invariants-contracts.spec.ts)：`UX Contract 5` 验证双击 `dsha-file-save` 仅触发 1 次 POST。
- 实机 Chrome CDP 复测双击 `dsha-file-save`：`failedRequests: []`、`has409: false`。
- `pnpm check`（544/544 单测、17/17 门禁）与 `pnpm check:ui`（`walk: green`）全绿。
