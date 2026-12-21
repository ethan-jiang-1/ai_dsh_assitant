---
status: 排查中
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-826：非 `mcp__` 拼写的显式规则命中 MCP 资源工具时 `producesUntrusted` 默认 false，且不按 `arguments.server` 校验授权

> 严重级别：P2（需显式写一条命中资源工具的规则如 `match: read_mcp_resource`；此时资源读取可为任意 server 且 `producesUntrusted:false`，外部资源内容进上下文却不打 untrusted 污点）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

表示轴：`read_mcp_resource` 显式规则与 `mcp__crm__*` 通配规则同语义对拍；读 `clampToPhysicalCeiling` 的 `mcpLike` 来自规则拼写。

```
pnpm exec tsx runtime/tmp/scratch/round4/ifc/probe-resource-taint.ts
```

## 现象与现场证据

```
explicit read_mcp_resource only -> { "allowed": true, "risk": "read",
  "taint": { "producesUntrusted": false, ... }, "matchedRuleIds": ["res-read"] }
wildcard only -> { "allowed": true, "risk": "read",
  "taint": { "producesUntrusted": true, ... }, "matchedRuleIds": ["crm-wild"] }
```

- `core/ifc/tool-policy.ts:339-343` 的 isMcpPatternOrServer；`:374-377` 的 defaultUntrusted = UNTRUSTED_PRODUCER_TOOLS.has(match) || mcpLike；`:605-628` 的显式规则分支只 merge 显式条目。
- 资源读取成功后的 `applyPolicyTaint`（ifc-hooks.ts:686）依赖该 decision；false 就不会 markUntrusted。
- 该分支完全不用 arguments.server 核对 server 级授权。
- 可达性：`hasAnyAllowedMcpResourceServer` 只从带 mcpServer / mcp-resource: / mcp__ 的条目抽 server；只有显式 read_mcp_resource 时资源工具被 surface 裁掉，需并存任意一条 server 级条目（如 mcp-resource:other）。
- 相反证据：BUG-690 测试只断言 risk/requiresCleanOrigin，没断言 producesUntrusted；security.md §8(D) 要求「按 arguments.server 校验授权并传导污点」。

## 根因（读码确认）

- mcpLike 由规则拼写推导，`read_mcp_resource` 不是 mcp-like → 默认 taint false；显式分支不校验 args.server。

## 复现

1. tool-policies.yaml：`- match: read_mcp_resource; allowedTiers:[cabinet-general]; risk: read` + 一条 server 级条目（mcp-resource:other）让资源工具可见。
2. `evaluateToolPolicy(snapshot, seat, 'read_mcp_resource', {server:'unlisted'})` → allowed:true, producesUntrusted:false。
3. 对照 mcp__other__* 通配 → producesUntrusted:true。
4. 真实会话调用 read_mcp_resource 成功后 host.taint.effective(sid).untrustedInput 仍 false。

## 修复方案（候选，未选定）

- 方案 A：资源工具返回分支强制 producesUntrusted:true 并校验 server 有 server 级授权（代价：改「显式规则全 server 可读」的语义）。
- 方案 B：编译期对能匹配 MCP_RESOURCE_TOOLS 的规则 defaultUntrusted=true，并在显式分支查 args.server 授权（代价：compile 层覆盖 read_* 通配）。
- 方案 C：只修 taint（代价：授权轴仍违反合同）。
