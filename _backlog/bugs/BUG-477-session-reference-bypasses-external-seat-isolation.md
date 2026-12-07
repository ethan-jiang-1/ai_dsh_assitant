---
status: 排查中
severity: P0
opened: 2026-12-07
---

# BUG-477：DSH 0.2.2 `@session` 引用绕过 `cabinet-external` 物理隔离与临时对话隔离，在外联公网席位露出并可注入内密财务会话全文

> 严重级别：P0（跨档物理机密隔离击穿：`cabinet-external` 物理禁 `tool-session-query` 以防止内密财务/经营记录流向公网外联档，但 DSH 0.2.2 `web-app` 启用的 `@deepseek-ai/dsh-session-reference` + `ui-reference` 未受本仓隔离守卫，在外联席位输入 `@` 直接列出内密「财务与数据官」多条机密会话并可通过 `sessionReferenceResolver.prepare()` 在 `agent/pre-step` 将全文快照注入外联模型上下文）｜发现：2026-12-07（第三轮实机 Chrome CDP `probe10-ephemeral-and-remaining.mjs` 与 `vendor/dsh` 源码审计）｜状态：排查中

## 现象与现场证据

- 实机 Chrome CDP（`probe10-ephemeral-and-remaining.mjs` Section 2）打开外联公网席位「调研与情报官」（`cabinet-external`，`clearance: internal`）并在输入框输入 `@`：
  - `@` 补全弹窗直接列出：`财务与数据官 · K4 口径重算：现金上限与首付上限`、`财务与数据官 · 10 条未决项决议单与征询表`、`财务与数据官 · 收购前融资次序重排与四条资金路径对比` 等内密财务会话。
- 读码 `vendor/dsh/packages/context/session-reference/src/index.ts:282-369` 确认：
  - `sessionReferenceResolver.remoteExportCandidates()`（经 `listCandidates()`）返回工作区全部非自身会话；
  - `sessionReferenceResolver.prepare()` 通过 `this.ctx.sessionQuery.readSurface(input.sessionId)` 读取被引用会话表面文本并作为 `additionalContext` 注入当前 agent 的模型上下文。
- `git grep "sessionReference\|session-reference" packages/` 为空：本仓尚未对该 DSH 0.2.2 跨会话上下文注入面施加任何密级或隔离护栏。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/host/ifc-hooks.ts`](../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts) 与 [`packages/dsh-smart-assistant/src/roster.ts`](../../packages/dsh-smart-assistant/src/roster.ts) 仅对工具调用（`tool-session-query` 等）与文件读写路径做物理/钩子隔离，未在宿主侧对 DSH 0.2.2 `sessionReferenceResolver`（`listCandidates` / `remoteExportCandidates` / `prepare`）施加跨席密级与临时对话隔离边界。

## 复现

1. 通过 `pnpm start` 打开 Web UI，进入「我的幕僚 → 调研与情报官（公网查证 · 外联隔离）→ 1v1 直连」。
2. 在输入框中键入 `@`。
3. 观察补全菜单直接列出内密核算档「财务与数据官」的历史财务会话；选中并发送后，宿主会读取该内密会话快照注入公网外联席位上下文。

## 修复方案（候选，未选定）

- 方案 A（推荐）：在宿主 `cabinet-host` / `ifc-hooks` 通过 `ctx.inject(['sessionReferenceResolver'], ...)` 以 HMR 安全方式（`ctx.effect` 自动解绑还原）对 `listCandidates` 与 `prepare` 施加席位与密级过滤：
  - `cabinet-external` 外联席位与独立临时对话（未绑定任何席位/专事/分话题的会话）禁止列出或引用任何非自身、非同席子智能体的跨席/内密会话；
  - 内密/协调席位禁止引用超出自身密级边界或未授权席位的机密会话；
  - `prepare()` 若遇到手敲 `@[...](dsh-session:...)` 越权引用则显式拒绝并记录 Lite-IFC `deny` 审计日志（零修改 `vendor/dsh/`，同时保留主理人与合法 `@file` 能力）。
  - 代价：依赖包装宿主 `sessionReferenceResolver` 实例方法（须有 HMR 安全还原单测与真组合测试护航）。
- 方案 B：在 `cordis.patch.yml` 全局禁用 `session-reference`。
  - 代价：连主理人客厅合法引用历史专事的能力一并丧失，且需确认 `ui-reference` 的 `inject: ['remote.sessionReferenceResolver']` 是否会因此挂起而连带破坏 `@file`。
