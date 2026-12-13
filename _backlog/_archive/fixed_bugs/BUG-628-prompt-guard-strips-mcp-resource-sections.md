---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-628：tool-policy-hooks.ts 组装系统提示词时误删已获批的 tool:read_mcp_resource / list_mcp_resources 段落

> 严重级别：P1（提示词裁剪门面与工具可见清单不一致，导致模型虽见 `read_mcp_resource` 工具却收不到其工具使用说明段）｜发现：2026-12-13（Phase 2 `boot()` 端到端四面一致性复现）｜状态：已修 ｜ 去向：[2026-12-13-sentinel-tool-policy-and-companion-seams.md](../../../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md) ｜ 审查：agent — 已对照修好定义核验源码、704/704 单测、17/17 门禁、26/26 probe 与 12/12 CDP E2E 通过

## 现象与现场证据
- 在挂载了 `@deepseek-ai/dsh-mcp-resources` 与允许 `crm` 服务的策略后，构建 `cabinet-general` 会话并注册 `tool:read_mcp_resource` 提示词段落。
- 检查会话工具表可见 `read_mcp_resource`（`true`），但 `ctx.systemPrompt.assemble()` 返回结果中 `tool:read_mcp_resource` 段落已被直接删掉（`false`）：

```json
{
  "h9_hasReadMcpResourceSchema": true,
  "h9_hasToolReadMcpResourceSection": false
}
```

## 根因（读码确认）
[tool-policy-hooks.ts](../../../packages/dsh-smart-assistant/src/host/tool-policy-hooks.ts#L106-L114) 在 `system-prompt/assemble` 钩子处理 `sec.name.startsWith('tool:')` 时直接调用 `host.evaluateToolPolicy(seat, targetTool)`（**未传 `args`**）。
- 对共享资源工具 `read_mcp_resource`、`list_mcp_resources`、`list_mcp_resource_templates`，`evaluateMcpResourceTool` 因缺 `args.server` 而按 fail-closed 返回 `allowed: false`；而同文件 L149–L152 的 `computeAllowedInherited` 已对 `MCP_RESOURCE_TOOLS` 特判改调 `host.hasAnyAllowedMcpResourceServer(seat)`，L109 漏掉了这层特判。

## 复现
1. 启动包含 `@deepseek-ai/dsh-mcp-resources` 的组合，放行至少 1 个 `mcpServer`（如 `crm`）且注册 `tool:read_mcp_resource`（或 `tool:list_mcp_resources`）提示词段落。
2. 对 `cabinet-general` 或 `cabinet-external` 会话调用 `ctx.systemPrompt.assemble(assembleContextFor(agent))`，检查 `sections` 不再包含 `tool:read_mcp_resource`。

## 修复方案（候选，未选定）
- 方案 A：在 [tool-policy-hooks.ts](../../../packages/dsh-smart-assistant/src/host/tool-policy-hooks.ts#L106-L114) 复用与 `computeAllowedInherited` 相同的 `MCP_RESOURCE_TOOLS.has(targetTool)` 判断——当 `host.hasAnyAllowedMcpResourceServer(seat)` 为真时保留对应 `tool:*` 提示词段落。（优点：改动极小，表面 A 与表面 B 规则统一；缺点：无。）
- 方案 B：在 `CabinetHostService` 抽取单一共享 helper `isToolAllowedInSeatSurface(seat, toolName)` 统一供 `ensurePromptGuard` 与 `computeAllowedInherited` 调用。（优点：消除两处分支漂移，后续若再增动态参数型工具不会再脱节；缺点：需小幅调整 `tool-policy-hooks` 与 `service` 接口边界。）

## 修好定义
- 选用方案 B：`tool-policy.ts` 导出 `isToolAllowedInSeatSurface`，经 `CabinetHostService.isToolAllowedInSeatSurface` 暴露，面 A 与面 B 共用同一判别；
- 真 `boot()` 测试证明允许 `crm` server 时 `tool:read_mcp_resource` / `tool:list_mcp_resources` 段落保留在 `systemPrompt.assemble()` 中，而在 `cabinet-sealed` 中被移除。

## 落地结果

- 已在 `tool-policy.ts` 提取统一表层谓词 `isToolAllowedInSeatSurface`（同时涵盖 `MCP_RESOURCE_TOOLS` 与一般工具），供 `tool-policy-hooks.ts` 面 A（`tools.restrict`）与面 B（`system-prompt/assemble` `tool:<name>`）共用，保障获批资源工具提示段不再被误删。经 `tool-policy.spec.ts` 与 `companion-and-mcp-containment.spec.ts` 验证。
- 验证：`pnpm check`（5/5 typecheck、0 lint、0 dup、87 文件 704/704 测试、17/17 门禁）、`pnpm probe:gates`（26/26）与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
