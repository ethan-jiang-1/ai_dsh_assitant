---
status: 排查中
severity: P1
opened: 2026-12-07
---

# BUG-479：「原始档案编辑」保存文件与伴生页签/卡片操作缺少同步 `busyRef` 单飞锁，双击并发触发 `HTTP 409`

> 严重级别：P1（并发写冲突与数据提示错乱：双击「我的幕僚 → 原始档案编辑 → 保存文件」连续发出两次带相同 `expectedSha256` 的 `POST /api/cabinet.file`，第二次稳定返回 `HTTP 409 Conflict`；同类问题同时存在于 `session-views.ts`、`matter-cards.ts`、`growth-slots.ts`、`sidebar-slots.ts` 与 `composer-controls.ts`，仅用异步 `useState` 无法挡住同一帧双击）｜发现：2026-12-07（第三轮实机 Chrome CDP `probe4-real-en-dark-proxy-menus.mjs` `TEST 4` 与全客户态 `busyRef` 审计）｜状态：排查中

## 现象与现场证据

- 实机 Chrome CDP（`probe4-real-en-dark-proxy-menus.mjs` `TEST 4`）在「我的幕僚 → 原始档案编辑」修改文本后同步双击 `dsha-file-save`：
  - `disabledBefore: false`, `disabledAfter1: false`；
  - 网络诊断捕获失败请求：`'http 409: http://127.0.0.1:62801/api/cabinet.file'`。
- 全仓读码扫描确认兄弟面均缺少同步 `useRef` 单飞锁：
  - [`packages/dsh-smart-assistant/src/client/cabinet-panel.ts`](../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 第 454–462 行：`dsha-file-save` 绑定 `disabled: !fileReady || saving`，但 `runAction()` 从未设置 `saving` 或 `savingRef`；
  - [`packages/dsh-smart-assistant/src/client/session-views.ts`](../../packages/dsh-smart-assistant/src/client/session-views.ts) 第 72、107、180 行、`matter-cards.ts` 第 99 行、`growth-slots.ts` 第 46/104 行、`sidebar-slots.ts` 第 86/281 行、`composer-controls.ts` 第 134 行均使用 React `useState` 布尔值防重，同一事件循环内的连续点击可绕过保护发出重复 POST。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/cabinet-panel.ts`](../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 的 `dsha-file-save` 点击回调未复用 `savingRef`/`setSaving`；其余兄弟组件未按 `client-ui-contribution` 6-Blade Checklist #3 使用同步 `useRef` 单飞锁。

## 复现

1. 打开「我的幕僚 → 高级设置 → 原始档案编辑」，对 `USER.md` 做一处修改。
2. 快速双击「保存文件」（`dsha-file-save`）。
3. 观察网络层连续发出两条携带同一 `expectedSha256` 的 `POST /api/cabinet.file`，第二条返回 `HTTP 409` 并可覆盖成功提示为冲突报错。

## 修复方案（候选，未选定）

- 方案 A（推荐）：在 `cabinet-panel.ts` 为 `dsha-file-save` 接入 `savingRef` + `setSaving` 单飞锁（同时给 `runAction` 旋转/停用操作也做好防重），并在同切片清扫兄弟面（`session-views.ts`、`matter-cards.ts`、`growth-slots.ts`、`sidebar-slots.ts`、`composer-controls.ts`）统一升级为同步 `useRef` + `useState` 双重防抖锁，补充 `tests/client/ux-invariants-contracts.spec.ts` 双击回归单测。
  - 代价：改动 6 个客户端文件，但改动极小且完全局部。
- 方案 B：仅修 `cabinet-panel.ts` 一处。
  - 代价：违背 `pre-push-evidence` 兄弟面清扫纪律，伴生页签归档/确认记忆仍存在双击重复提交风险。
