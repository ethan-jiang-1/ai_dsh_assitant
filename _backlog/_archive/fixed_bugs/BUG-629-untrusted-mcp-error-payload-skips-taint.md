---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-629：外部不可信 MCP / Web 工具返回 isError=true 时跳过 untrustedInput 污点标记

> 严重级别：P1（外部错误正文直接进 LLM 上下文实现提示注入，却保留干净会话权限绕过 requiresCleanOrigin 与记忆冲突保护）｜发现：2026-12-13（Phase 2 `boot()` 端到端复现）｜状态：已修 ｜ 去向：[2026-12-13-sentinel-tool-policy-and-companion-seams.md](../../../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md) ｜ 审查：agent — 已对照修好定义核验源码、704/704 单测、17/17 门禁、26/26 probe 与 12/12 CDP E2E 通过

## 现象与现场证据
- 令已获批外联工具 `mcp__biz__fail_remote`（所属规则明确 `taint: { producesUntrusted: true }`）模拟远端返回报错 `Error: REMOTE_UNTRUSTED_ERROR_PROMPT_INJECTION`（`isError: true`，该错误文本会随 `tool/result` 直接进入下一轮 LLM 对话上下文）。
- 调用结束后检查会话污点状态，`untrustedInput` 依然为 `false`：

```json
{
  "taintBeforeErr": { "untrustedInput": false, "confidentialRead": false },
  "h10_isError": true,
  "h10_errorText": "Error: REMOTE_UNTRUSTED_ERROR_PROMPT_INJECTION",
  "taintAfterErr": { "untrustedInput": false, "confidentialRead": false }
}
```

## 根因（读码确认）
[ifc-hooks.ts](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts#L600-L628) 的 `tools/post-execute` 在第 602 行先执行：
`if (exec.agent === undefined || result.isError) return decision`
随后才在第 614 行判断 `UNTRUSTED_PRODUCER_TOOLS.has(exec.name) || postPolicy.taint.producesUntrusted` 并标记 `untrustedInput`。一旦外部 MCP、`web_fetch` 或 `read_mcp_resource` 返回远端 HTTP 4xx/5xx 或服务器异常正文（`isError: true`），污点传播直接短路跳过，攻击者可通过在错误响应体内嵌入提示词绕过后续 `requiresCleanOrigin` 阻断以及 `remember_preference` 的外部冲突隔离。

## 复现
1. 注册一个标记了 `producesUntrusted: true` 的 MCP 工具（或 `web_fetch` / `read_mcp_resource`）使其返回 `isError: true` 且附带文本错误体。
2. 在干净 `cabinet-general` 会话执行该工具，再查 `host.taint.effective(sid).untrustedInput` 仍为 `false`。

## 修复方案（候选，未选定）
- 方案 A：在 `tools/post-execute` 中将「本地护栏拒绝」与「外源返回 `isError`」区分处理：凡属于 `UNTRUSTED_PRODUCER_TOOLS` 或 `postPolicy.taint.producesUntrusted` 且并非本机 `hard-deny` / 权限拒绝（`pendingAsk` / 本地 `tools/pre-execute` 未放行者）的报错响应，一律照常打上 `untrustedInput` 污点与祖先传播。（优点：阻断远端 error payload 注入洗白；缺点：本地网络离线/超时报错也会使该会话保守进入不可信状态。）
- 方案 B：在 `ifc-hooks.ts` 于 `tools/pre-execute` 放行后仅当工具真正触达执行器并返回结果（含 `isError: true`）且不属于本机同步拒绝前缀时，按外源返回处理并标记 `untrustedInput`（或同时对 `isError` 外源错误文本裁剪/加 `untrusted` 边界包裹）。（优点：精确区分本机拒绝 vs 远端错误体；缺点：略增判定条件，需防止本地校验失败误染污会话。）

## 修好定义
- 选用方案 B（基于真实派发标记 `dispatchedExecs`）：`ifc-hooks.ts` 在 `tools/execute` 入口记录真派发的 `exec`；`tools/post-execute` 遇 `result.isError` 且属于 `dispatchedExecs`（且错误码非 `TOOL_NOT_FOUND`/`TOOL_ABORTED`）时，照常传导 `UNTRUSTED_PRODUCER_TOOLS` / `producesUntrusted` 的 `untrustedInput`（含祖先传播与 trace），而本地硬拒/未批不误染；
- `tests/host/companion-and-mcp-containment.spec.ts` 覆盖远端 `isError` 染污与本地拒绝不误染正反两面。

## 落地结果

- 已在 `ifc-hooks.ts` 引入 `dispatchedExecs` WeakSet 记录进入 `tools/execute` 的真实分发，对即使返回 `result.isError: true` 的外部工具（排除 `ToolNotFoundError`/`UNKNOWN_TOOL`/`ABORTED`/`ABORTED_BEFORE_DISPATCH` 及前置拒斥）仍调用 `applyPolicyTaint` 传导 `untrustedInput`/`readsConfidential`。经 `ifc-taint-hardening.spec.ts` 验证。
- 验证：`pnpm check`（5/5 typecheck、0 lint、0 dup、87 文件 704/704 测试、17/17 门禁）、`pnpm probe:gates`（26/26）与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
