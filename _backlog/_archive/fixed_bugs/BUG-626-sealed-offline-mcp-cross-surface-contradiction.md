---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-626：guard.ts 对 cabinet-sealed 无条件硬拒所有 mcp__*，与 ToolPolicy 离线封存 MCP 四面放行相互矛盾

> 严重级别：P1（Sentinel 四面策略承诺可配离线 sealed MCP，实际模型可见且进提示词却每次执行必报错）｜发现：2026-12-13（Phase 2 `boot()` 端到端四面一致性复现）｜状态：已修 ｜ 去向：[2026-12-13-sentinel-tool-policy-and-companion-seams.md](../../../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md) ｜ 审查：agent — 已对照修好定义核验源码、704/704 单测、17/17 门禁、26/26 probe 与 12/12 CDP E2E 通过

## 现象与现场证据
- 按 [tool-policy.ts](../../../packages/dsh-smart-assistant/src/core/ifc/tool-policy.ts#L336-L359) 设计在 `tool-policies.yaml` 中声明仅允许 `cabinet-sealed` 的离线受控 MCP 工具（`match: mcp__offline__*`, `mcpServer: offline`, `allowedTiers: [cabinet-sealed]`, `taint: { producesUntrusted: false }`, `risk: read`）。
- 经 `boot()` 启动并装配后，面 A（`tools.schemas()`）与面 B（`systemPrompt.assemble()` 的 `mcp:offline` 段落）均明确放行该工具，但面 C 执行直接被同步硬拒：

```json
{
  "sealedHasOfflineSchema": true,
  "sealedHasOfflinePromptSection": true,
  "sealedExecOfflineError": true,
  "sealedExecOfflineReason": "Error: [拒绝原因] 内密核算档（cabinet-sealed）物理禁止外网工具、无约束 Shell 与编排工具（mcp__offline__eval）。 / [影响范围] 已阻断潜在的数据外泄通道。 / [怎么改] 请使用本地无网确定性工具 cabinet_calc、read_document 与 verify_deliverable。"
}
```

## 根因（读码确认）
1. [tool-policy.ts](../../../packages/dsh-smart-assistant/src/core/ifc/tool-policy.ts#L336-L359) 允许显式 `taint: { producesUntrusted: false }` 且非 `external-approval` 的规则保留 `cabinet-sealed`，[tool-policy-hooks.ts](../../../packages/dsh-smart-assistant/src/host/tool-policy-hooks.ts#L115-L156) 也据此把 `mcp__offline__*` 与 `mcp:offline` 放进 `cabinet-sealed` 视野。
2. 然而 [guard.ts](../../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L226-L234) 第 3 步物理加固无条件硬拒绝一切 `toolName.startsWith('mcp__')`（早在第 257 行的 `evaluateToolPolicy` 检查之前拦截），导致四面契约自相矛盾——模型看得到、提示词教它用、一调即死。

## 复现
1. 在 `tool-policies.yaml` 添加 `mcp__offline__*`（`allowedTiers: [cabinet-sealed]`, `taint: { producesUntrusted: false }`, `risk: read`）。
2. 在 `cabinet-sealed` 会话检查 `tools.schemas()` 与 `systemPrompt.assemble()`（均包含 `mcp__offline__eval` / `mcp:offline`），随后执行该工具观察报错。

## 修复方案（候选，未选定）
- 方案 A：若产品硬红线要求 `cabinet-sealed` 绝对禁止一切 `mcp__*`（含所谓离线 MCP），则在 [tool-policy.ts](../../../packages/dsh-smart-assistant/src/core/ifc/tool-policy.ts#L357-L359) 统一从任何 `mcp__*` / `mcp-resource` 规则中强制剥离 `cabinet-sealed`，四面一致隐藏与拒绝。（优点：物理边界最简单、不依赖外部伴生包自律标 `producesUntrusted: false`；缺点：若确需接入纯本地离线 MCP，将无法在 sealed 使用。）
- 方案 B：保留 [tool-policy.ts](../../../packages/dsh-smart-assistant/src/core/ifc/tool-policy.ts#L336-L359) 对显式离线 MCP 的支持，并将 [guard.ts](../../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L227) 的 `cabinet-sealed` MCP 拒绝对齐为交由 `evaluateToolPolicy`（仅拒绝未显式获准或 `producesUntrusted`/`external-approval` 的 MCP）。（优点：与现有策略语义和注释一致；缺点：依赖伴生策略作者正确声明 `producesUntrusted: false`。）

## 修好定义
- 选用方案 A（`cabinet-sealed` 物理零 MCP）：`tool-policy.ts` 在 `clampToPhysicalCeiling` 与 `evaluateToolPolicy`/`evaluateMcpResourceTool` 中一律剥离/拒绝 `cabinet-sealed` 的一切 `mcp__*` 与 `mcp-resource:*`；
- `guard.ts` 第 3 步同步拦截 `cabinet-sealed` 下的 `mcp__*` 与 `MCP_RESOURCE_TOOLS`；
- 四面一致性单测与真 `boot()` 测试验证面 A（Schema）、面 B（Prompt）、面 C（HardGuard）、面 D（Resource）100% 一致拒绝。

## 落地结果

- 按选定方案 A 收口为 `cabinet-sealed` 物理零 MCP：`tool-policy.ts`、`guard.ts` 与 `tool-policy-hooks.ts` 在策略评估、提示段裁剪、`tools.restrict` 与同步守卫四面均无条件拒绝全部 `mcp__*` 与 `MCP_RESOURCE_TOOLS`。经 `tool-policy.spec.ts` 与 `companion-and-mcp-containment.spec.ts` 验证。
- 验证：`pnpm check`（5/5 typecheck、0 lint、0 dup、87 文件 704/704 测试、17/17 门禁）、`pnpm probe:gates`（26/26）与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
