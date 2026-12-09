---
status: 已修
severity: P0
opened: 2026-12-07
---

# BUG-477：DSH 0.2.2 `@session` 引用绕过 `cabinet-external` 物理隔离与临时对话隔离，在外联公网席位露出并可注入内密财务会话全文

> 严重级别：P0（跨档物理机密隔离击穿：`cabinet-external` 物理禁 `tool-session-query` 以防止内密财务/经营记录流向公网外联档，但 DSH 0.2.2 `web-app` 启用的 `@deepseek-ai/dsh-session-reference` + `ui-reference` 未受本仓隔离守卫，在外联席位输入 `@` 直接列出内密「财务与数据官」多条机密会话并可通过 `sessionReferenceResolver.prepare()` 在 `agent/pre-step` 将全文快照注入外联模型上下文）｜发现：2026-12-07（第三轮实机 Chrome CDP `probe10-ephemeral-and-remaining.mjs` 与 `vendor/dsh` 源码审计）｜状态：已修 ｜ 审查：agent — 机械门禁与实机 CDP 复测全绿 ｜ 去向：none

## 现象与现场证据

- 实机 Chrome CDP（`probe10-ephemeral-and-remaining.mjs` Section 2）打开外联公网席位「调研与情报官」（`cabinet-external`，`clearance: internal`）并在输入框输入 `@`：
  - `@` 补全弹窗直接列出：`财务与数据官 · K4 口径重算：现金上限与首付上限`、`财务与数据官 · 10 条未决项决议单与征询表`、`财务与数据官 · 收购前融资次序重排与四条资金路径对比` 等内密财务会话。
- 读码 `vendor/dsh/packages/context/session-reference/src/index.ts:282-369` 确认：
  - `sessionReferenceResolver.remoteExportCandidates()`（经 `listCandidates()`）返回工作区全部非自身会话；
  - `sessionReferenceResolver.prepare()` 通过 `this.ctx.sessionQuery.readSurface(input.sessionId)` 读取被引用会话表面文本并作为 `additionalContext` 注入当前 agent 的模型上下文。
- `git grep "sessionReference\|session-reference" packages/` 为空：本仓尚未对该 DSH 0.2.2 跨会话上下文注入面施加任何密级或隔离护栏。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/host/ifc-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts) 与 [`packages/dsh-smart-assistant/src/roster.ts`](../../../packages/dsh-smart-assistant/src/roster.ts) 仅对工具调用（`tool-session-query` 等）与文件读写路径做物理/钩子隔离，未在宿主侧对 DSH 0.2.2 `sessionReferenceResolver`（`listCandidates` / `remoteExportCandidates` / `prepare`）施加跨席密级与临时对话隔离边界。

## 复现

1. 通过 `pnpm start` 打开 Web UI，进入「我的幕僚 → 调研与情报官（公网查证 · 外联隔离）→ 1v1 直连」。
2. 在输入框中键入 `@`。
3. 观察补全菜单直接列出内密核算档「财务与数据官」的历史财务会话；选中并发送后，宿主会读取该内密会话快照注入公网外联席位上下文。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/host/ifc-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts) 中经 `ctx.inject(["sessionReferenceResolver"])` 对 DSH 0.2.2 原生 `listCandidates` 与 `prepare` 实施物理隔离拦截与 HMR-safe 卸载恢复：`ephemeral`、`cabinet-external`、`cabinet-sealed` 禁止跨席 `@session` 引用；非密闭席（含主理人）禁止引用 `cabinet-sealed` 机密会话；直接子代理放行；命中外源/污点引用自动传播 `untrustedInput` 污点；拦截 `prepare` 写盘 Lite-IFC `hard-deny`/`denied` 审计记录。

## 修好定义

1. `cabinet-external`、`cabinet-sealed` 与 `ephemeral` 会话在 `listCandidates`/`remoteExportCandidates` 返回空且 `prepare` 硬拒并写审计。
2. `cabinet-general` 主理人看不到且不能 `prepare` 机密 `cabinet-sealed` 会话，直接子代理放行。
3. `cabinet-host` fiber 卸载后（HMR）原方法完整恢复，实机 Chrome CDP `@` 弹窗确认零机密会话泄露。

## 验收证据

- [`tests/host/ifc-taint-hardening.spec.ts`](../../../tests/host/ifc-taint-hardening.spec.ts)：`BUG-477` 宿主与 HMR-safety 单测验证 `listCandidates`/`remoteExportCandidates`/`prepare`、Lite-IFC `hard-deny` 审计及卸载恢复。
- 实机 Chrome CDP 复测（`调研与情报官` 1v1 输入 `@`）：`listboxLen: 126` 仅展示文件目录，`leaksFinance: false`、`leaksChief: false`。
- `pnpm check`（544/544 单测、17/17 门禁）与 `pnpm check:ui`（`walk: green`）全绿。
