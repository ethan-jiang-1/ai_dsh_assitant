---
status: 已修
severity: P0
opened: 2026-12-13
---

# BUG-623：verify-tool.ts 在 agent/created 时永久冻结 seat 与 caps 闭包，导致活权收回失效且原地切档后仍保留禁配工具

> 严重级别：P0（权限实时收回失效 + 原地切档后在 `cabinet-external` 残留高危 `cabinet_calc` / `session_recall`）｜发现：2026-12-13（Phase 2 `createRealCabinetHarness` + `handlePostSeat` 真实路由复现）｜状态：已修 ｜ 去向：none ｜ 审查：agent — 已对照修好定义核验源码、704/704 单测、17/17 门禁、26/26 probe 与 12/12 CDP E2E 通过

## 现象与现场证据
- 通过真实 HTTP 路由 `handlePostSeat`（`POST /api/cabinet.seat`）对已绑定活会话的 `cabinet-general` 空白席位 `revoketest`（初始带 `authorizedDirs`、`knowledge` 挂载与 `calc: true`）依次执行：① 在线收回全部 `authorizedDirs: []` 与 `knowledge: []`；② 将 `preset` 原地切换为 `cabinet-external`（`rotated: false, sameSession: true`）：

```json
{
  "h4a_revokeStatus": 200,
  "h4a_calcAfterRevokeError": false,
  "h4a_calcAfterRevokeText": "CALC RESULT:\n\"AUTHORIZED_LEDGER_999\"",
  "h4a_kbAfterRevokeError": false,
  "h4a_kbAfterRevokeText": "- [deal-kb] deal.md:L1-L3 · §Secret Deal Memo (text | internal/curated)\nL1: # Secret Deal Memo\nL2: Omega Acquisition Target\nL3:",
  "h4b_h5a_switchStatus": 200,
  "h4b_h5a_rotated": false,
  "h4b_h5a_sameSession": true,
  "h4b_stillHasSessionRecallOnExternal": true,
  "h4b_stillHasCabinetCalcOnExternal": true
}
```

- 权限在线收回（HTTP 200）后，`cabinet_calc` 与 `kb_search` 依然能读出已被收回的本地目录及知识库内容；且原地切到 `cabinet-external`（拥有外网能力）后，物理禁止在该档存在的 `cabinet_calc` 与 `session_recall` 仍挂在会话工具表里。

## 根因（读码确认）
1. [verify-tool.ts](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L219-L229) 在 `bindAgent(agent)` 首次绑定时将 `const seat = host.resolveEffectiveSeat(agent)`、`const caps = resolveEffectiveCapabilities(seat)`、`const cwd = host.resolveSessionCwd(agent)` 捕获为一次性局部变量闭包：
   - `read_document`（[verify-tool.ts](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L270)）、`kb_search`（[verify-tool.ts](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L306)）、`verify_deliverable`（[verify-tool.ts](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L438)）、`cabinet_calc`（[verify-tool.ts](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L578-L586)）全部使用过期闭包中的 `seat`，对 `POST /api/cabinet.seat` 实时更新的 `authorizedDirs` / `knowledge` 毫无感知（`cabinet_calc` 内部 JS `readText()` 也不受 `checkHardGuardSync` 同步路径拦截）。
2. `verify-tool.ts` 未监听 `host.onSessionBindingChange` 或重算 `caps.calc` / `caps.sessionRecall`：通过 [seat-lifecycle.ts](../../../packages/dsh-smart-assistant/src/host/seat-lifecycle.ts#L357) `ap.select` 原地切换空白席位预设时不触发 `agent/disposed`/`agent/created`，导致旧 `caps` 注册的工具永久滞留（同时双向失步：从 `general` 切到 `sealed` 也不会注册 `cabinet_calc`）。

## 复现
1. 创建 `cabinet-general` 席位（带 `authorizedDirs`、`knowledge` 与 `calc: true`）并开启其直接会话。
2. 调用 `POST /api/cabinet.seat` (`action: 'update'`) 将 `authorizedDirs: []`、`knowledge: []` 收回（返回 200）。
3. 在同会话执行 `cabinet_calc`（读原授权目录）与 `kb_search`（搜原挂载知识库），均可命中。
4. 再调用 `POST /api/cabinet.seat` 将 `preset` 改为 `cabinet-external`（`clearance: 'internal'`），同会话 `tools.schemas()` 仍含 `cabinet_calc` 与 `session_recall`。

## 修复方案（候选，未选定）
- 方案 A：在 `verify-tool.ts` 的每个工具 `execute` 内每次动态调用 `host.resolveEffectiveSeat(agent)` / `host.resolveSessionCwd(agent)` 读取最新 `seat`、`authorizedDirs` 与 `knowledge`；同时订阅 `host.onSessionBindingChange`（或从 `installToolPolicyHooks` 解耦同步），在席位预设/能力重绑定时按最新 `caps.calc` / `caps.sessionRecall` 释放并重注册作用域工具。（优点：活权生效及时、空白原地切档不留脏工具；缺点：需注意高频 `onSessionBindingChange` 下仅当工具开关真正变化时才重绑，避免无谓触发 `tools/change`。）
- 方案 B：让 `POST /api/cabinet.seat` 对 `authorizedDirs`/`knowledge`/`preset` 等安全属性变化一律走强制轮转（不走空白席位的原地 `ap.select` 复用分支）。（优点：无需处理同会话热切换工具边界；缺点：空白席位切换预设也会新建会话、用户需要重新进入，体验较重且若其它调用方热改仍会漏。）

## 修好定义
- 选用方案 A：`verify-tool.ts`（及 `dispatch-coordinator.ts:createDispatchTool`）在工具 `execute` 内每次动态调用 `host.resolveEffectiveSeat(agent)` / `host.resolveSessionCwd(agent)`；
- `verify-tool.ts` 将 `cabinet_calc` / `session_recall` 拆为可热同步 disposer，监听 `onSessionBindingChange` 与 `'agent-preset/selected'` 并在 `execute` 入口复核实时 `caps`；
- 真路由测试验证 `POST /api/cabinet.seat` 收回目录/知识库立刻阻断，原地切到 `cabinet-external` 即时摘除 `cabinet_calc` 与 `session_recall`、切到 `cabinet-sealed` 即时挂载 `cabinet_calc`。

## 落地结果

- 已在 `verify-tool.ts` 与 `dispatch-coordinator.ts` 内移除闭包捕获，改在每次工具 `execute` 现场解析 `host.resolveEffectiveSeat(agent)` 与 `host.resolveSessionCwd(agent)`；`cabinet_calc` 与 `session_recall` 拆为独立 `calcDisposers`/`recallDisposers` 订阅 `onSessionBindingChange` 与 `onAgentPresetSelected` 热插拔，并加执行期二次能力门禁。经 `ifc-taint-hardening.spec.ts` 验证。
- 验证：`pnpm check`（5/5 typecheck、0 lint、0 dup、87 文件 704/704 测试、17/17 门禁）、`pnpm probe:gates`（26/26）与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
