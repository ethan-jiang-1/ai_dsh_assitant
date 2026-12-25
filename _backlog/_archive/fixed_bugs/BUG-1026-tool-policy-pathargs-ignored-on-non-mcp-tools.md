---
status: 已修
severity: P1
opened: 2026-12-25
source: contract
classes: [M2, M8]
---

# BUG-1026：`ToolPolicy.pathArgs` 只在 `mcp__*` 工具上生效，非 MCP 工具声明了也被静默忽略

> 严重级别：P1（schema 描述为「on this tool」且 `match` 接受任意工具名；用户给 `customfs_read` 声明 `pathArgs: [target_file]` 后 `evaluateToolPolicy` 返回该 pathArgs，但守卫对非 MCP 工具完全不用，机密路径 ALLOW）｜发现：2026-12-25（Round-8 对抗审计 · r8-ifc-security）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
写一份 `tool-policies.yaml` 规则 `match: customfs_read` + `pathArgs: [target_file]`，`compileToolPolicySnapshot({userRules})` 后确认 `policy.entries` 保留了 `pathArgs`；对同一机密目标分别以非 MCP 工具名与 `mcp__customfs__read` 调 `checkHardGuardSync`。

## 现象与现场证据
`final-probes.ts` 输出：

```
=== F4 pathArgs enforced only when tool name starts with mcp__ ===
{"policyPathArgs":["target_file"],"nonMcp":"ALLOW","mcp":"DENY"}
```

`nonMcp` 是 `checkHardGuardSync(ctx4, 'customfs_read', { target_file: '<confidential>/board.md' })`，`mcp` 是 `checkHardGuardSync(ctx4, 'mcp__customfs__read', { target_file: '<confidential>/board.md' })`；`policy4.entries` 里 `custom-fs` 的 `pathArgs` 为 `["target_file"]`。

## 根因（读码确认）
`core/ifc/guard.ts:501` 与 `host/ifc-hooks.ts:789` 都用 `isMcpTool ? extractDeclaredPathArgs(...) : []` 把 `pathArgs` 限定在 `mcp__*` 命名空间。但 `core/ifc/tool-policy.ts:1039-1051,1081` 对任意 `match` 都接受并保留 `pathArgs`，`evaluateToolPolicy` 也把它放进 decision。结果：声明生效于 MCP，静默丢失于非 MCP，调用方/用户看不到任何告警。schema 描述是 "Explicit argument key names or dot-paths that carry local filesystem paths on this tool"，未写 MCP-only。

## 复现
1. `parseAndValidateToolPoliciesYaml` 写 `match: customfs_read`、`allowedTiers: [cabinet-external]`、`risk: read`、`pathArgs: [target_file]`。
2. `compileToolPolicySnapshot({userRules})`；确认 `entries.find(e=>e.id==='custom-fs').pathArgs === ['target_file']`。
3. `checkHardGuardSync(ctx, 'customfs_read', { target_file: join(confidentialDir,'board.md') })` → `undefined`；改成 `mcp__customfs__read` → 返回拒绝。

## 修复方案（候选，未选定）
- 方案 A（推荐）：去掉 `isMcpTool` 条件，`pathArgs` 非空就对任何 toolName 运行 `extractDeclaredPathArgs`，并将结果并入 `fenceTargets`（guard）与 `declared`（markPathReadTaint）。代价：极低，需补非 MCP 用例。
- 方案 B：如果设计上只允许 MCP，则在 `validateToolPolicyRuleInput` 拒绝「非 `mcp__` match 且声明 pathArgs」的规则并在 schema 里写明。代价：显式 fail-closed，不再静默丢弃。
- 方案 C：在 guard 里对「声明了 pathArgs 但工具名非 MCP」直接拒绝该调用并写审计。代价：最保守，但会挡住既有配置。

## 修好定义
- 值域：`match: customfs_read` + `pathArgs: [target_file]` 的机密目标被拒、desk 目标允许、未声明 key 不生效；`mcp__customfs__read` 仍拒；host `markPathReadTaint` 对非 MCP 的 `read_document` pathArg 置 `confidentialRead`。`tests/core/ifc-unkeyed-path-fences.spec.ts` 与 `tests/host/ifc-taint-hardening.spec.ts` 的新用例覆盖。
- 表示：去掉 `isMcpTool ?` 门控；任意 toolName 的 `pathArgs` 都进入 `fenceTargets` 与 taint 的 `declared`。
- 时序：不适用（同步守卫）。
- 相反证据：旧代码对非 MCP `pathArgs` 静默丢弃，无测试断言应忽略；schema 描述为「on this tool」，非 MCP-only。
- 升维：策略声明与实际执行不一致只能由 guard 消费 decision 解决。
- L1重构：`pathArgs` 抽取在 guard 与 `markPathReadTaint` 共享同一入口，不再按 `mcp__` 前缀分叉。
