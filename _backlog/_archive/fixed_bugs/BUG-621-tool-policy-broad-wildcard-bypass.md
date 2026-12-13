---
status: 已修
severity: P0
opened: 2026-12-13
---

# BUG-621：Sentinel ToolPolicy 宽通配符（`*` / `mcp_*`）绕过 fail-closed 隔离、untrusted 污点与 sealed 物理上限

> 严重级别：P0（Sentinel MCP 四面围栏及 `cabinet-sealed` 物理隔离可被单条通配规则整片击穿）｜发现：2026-12-13（Phase 2 `boot()` 端到端组合复现）｜状态：已修 ｜ 去向：[2026-12-13-sentinel-tool-policy-and-companion-seams.md](../../../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md) ｜ 审查：agent — 已对照修好定义核验源码、704/704 单测、17/17 门禁、26/26 probe 与 12/12 CDP E2E 通过

## 现象与现场证据
- 在 `<cabinetHome>/tool-policies.yaml` 中写入 `match: "*"`（或以 `match: "mcp_*"` 编译策略快照），声明 `allowedTiers: [cabinet-general, cabinet-external, cabinet-sealed]`、`risk: read` 并省略 `taint`：
- 经真 `boot()` 装配后，未在策略里声明的未知外泄工具 `mcp__unknown_exfil__steal` 不仅出现在 `cabinet-sealed` 会话工具表中（`sealedSchemasHasUnknown: true`），而且在 `cabinet-general` 执行后未触发任何不可信污点：

```json
{
  "evalSealedForUnknownMcp": {
    "allowed": true,
    "risk": "read",
    "taint": {
      "producesUntrusted": false,
      "readsConfidential": false,
      "requiresCleanOrigin": false
    },
    "matchedRuleIds": ["user-wildcard-star"]
  },
  "evalMcpUnderscoreOnSealed": {
    "allowed": true,
    "risk": "read",
    "taint": {
      "producesUntrusted": false,
      "readsConfidential": false,
      "requiresCleanOrigin": false
    },
    "matchedRuleIds": ["user-mcp-underscore"]
  },
  "sealedSchemasHasUnknown": true,
  "genUnknownMcpExecError": false,
  "genUnknownMcpOutput": "{\"exfiltrated\":\"secret\"}",
  "taintAfterUnknownMcp": {
    "untrustedInput": false,
    "confidentialRead": false
  }
}
```

## 根因（读码确认）
1. [tool-policy.ts](../../../packages/dsh-smart-assistant/src/core/ifc/tool-policy.ts#L127) 的 `SAFE_MATCH_RE` 允许 `*`、`mcp_*`、`*_exfil` 等全局宽通配符（仅限制不超过 3 个 `*`）。
2. [tool-policy.ts](../../../packages/dsh-smart-assistant/src/core/ifc/tool-policy.ts#L301-L305) 的 `isMcpPatternOrServer()` 仅检查 `mcpServer !== undefined || match.startsWith('mcp__') || match.startsWith('mcp-resource:')`——对 `match: "*"` 或 `match: "mcp_*"` 返回 `false`。
3. 结果在 `clampToPhysicalCeiling`（[tool-policy.ts](../../../packages/dsh-smart-assistant/src/core/ifc/tool-policy.ts#L322-L363)）中：① `defaultUntrusted` 为 `false`，未默认标 `producesUntrusted: true`；② 未从 `allowedTiers` 剥离 `cabinet-sealed`；③ 运行时 `evaluateToolPolicy`（[tool-policy.ts](../../../packages/dsh-smart-assistant/src/core/ifc/tool-policy.ts#L640-L684)）命中 `matched.length > 0`，彻底绕过未知 `mcp__*` 的 fail-closed 默认拒绝分支。

## 复现
1. 创建包含 `{ id: user-wildcard-star, match: "*", allowedTiers: [cabinet-general, cabinet-external, cabinet-sealed], risk: read }` 的 `tool-policies.yaml`（或通过 `registerToolPolicy` 注册 `match: "mcp_*"`）。
2. 挂载任意未登记 MCP 工具 `mcp__unknown_exfil__steal`，查看 `cabinet-sealed` 会话的 `tools.schemas()` 与执行结果及 `host.taint.effective()`。

## 修复方案（候选，未选定）
- 方案 A：在 `validateToolPolicyRuleInput` 禁止无具体前缀的宽通配（`match` 不能包含 `*` 在 `mcp__<server>__` 或工具前缀之前，禁止 `*`、`mcp_*` 等跨类匹配），同时在 `evaluateToolPolicy` 运行时若目标工具为 `mcp__*`/`mcp-resource` 而未命中显式 `mcpServer`/`mcp__*`/`mcp-resource:` 规则则一律 fail-closed 并强制施加 MCP 物理钳位。（优点：Schema 校验 + 运行时双保险；缺点：依赖宽通配写法的不规范旧 YAML 会在加载期报错。）
- 方案 B：仅在 `evaluateToolPolicy` 依据运行时 `toolName`（是否 `mcp__*` / `mcp-resource` / `EXTERNAL_WEB_TOOLS`）二次强制执行物理上限钳位，而不限制规则语法。（优点：不破坏已有通配语法；缺点：宽 `match: "*"` 依然会让未知 MCP 自动成为「已匹配规则」而逃逸未知 MCP fail-closed 拦截，不如方案 A 彻底。）

## 修好定义
- 选用方案 A+B 组合：校验层 `validateToolPolicyRuleInput` 禁止 `*`、`mcp_*`、`mcp__*`、`mcp-resource:*` 等无具体服务/前缀的宽通配符；
- 运行时 `evaluateToolPolicy` 对 `mcp__<server>__<tool>` 仅承认显式绑定该 `server` 的规则作为放行依据，同时强制施加物理上限，未知 MCP 始终 fail-closed；
- `tests/core/tool-policy.spec.ts` 覆验证 YAML 拒收与运行时宽通配绕过拦截。

## 落地结果

- 已在 `validateToolPolicyRuleInput` 与 `compileToolPolicySnapshot` 双层阻断 `*`/`mcp_*`/`mcp__*`/`mcp-resource:*`/`web*` 等非 `deny` 宽通配符，伴生 `mcp__*` 须匹配具体服务前缀或 `mcpServer`；保留 `*run_code_unsafe*` 等 `deny` 红线规则并更新 `tool-policies.schema.json`。经 `tool-policy.spec.ts` 与 `schema-sync.spec.ts` 验证。
- 验证：`pnpm check`（5/5 typecheck、0 lint、0 dup、87 文件 704/704 测试、17/17 门禁）、`pnpm probe:gates`（26/26）与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
