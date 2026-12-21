---
status: 排查中
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-823：`read_mcp_resource` 有 `mcp__<server>__*` 通配规则时丢掉逐工具最严 risk/requiresCleanOrigin，并把显式 external-approval 静默降级成 read

> 严重级别：P1（MCP 资源读取可绕过 external-approval 审批与 requiresCleanOrigin 干净起点约束；同一 server 同时有通配 allow 与逐工具严格规则即可无审批卡读资源）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

合同定向（security.md §8(D)：资源工具「继承该 server 允许工具的最严 risk 与 requiresCleanOrigin 污点」）：组合 wildcard + per-tool 规则，直调 evaluateToolPolicy。

```
pnpm exec tsx runtime/tmp/scratch/round4/ifc/probe-policy.ts
```

## 现象与现场证据

```
A wildcard+pertool -> { "allowed": true, "risk": "read", "taint": { "requiresCleanOrigin": false }, "matchedRuleIds": ["wild"] }
B explicit-resource-approval + wildcard -> { "allowed": true, "risk": "read", "matchedRuleIds": ["wild","res-approval"] }
D pertool only -> { "allowed": true, "risk": "external-approval", "requiresCleanOrigin": true }
```

- `core/ifc/tool-policy.ts:607-628`：`ceilingEntries = [...wildcardEntries, ...resourceEntries, ...explicitEntries]` 不含 `evaluateServerToolPatterns(...).allowedEntries`；`:630-647` 的 per-tool 派生只在无 ceiling 时跑（通配存在时永远到不了）。
- 末尾 `risk === 'external-approval' && wildcardEntries.every(w => w.risk !== 'external-approval') ? 'read'` 把显式 `read_mcp_resource` 规则的 approval 也降成 read。
- `host/ifc-hooks.ts:354` 只在 `policyDecision.risk === 'external-approval'` 或 confidentialRead 的 MCP 弹 ask。
- 相反证据：`tests/core/round1-s6-mcp-policy.spec.ts` 的 BUG-690 只覆盖「无 wildcard」分支；没有 wildcard+per-tool 用例。

## 根因（读码确认）

- ceiling 合并没有并入 server 的逐工具 allowedEntries；且存在通配时把显式 external-approval 主动降级。

## 复现

1. 写 `tool-policies.yaml`：`match: mcp__crm__*` risk read；`match: mcp__crm__read_deal` risk external-approval, taint requiresCleanOrigin:true。
2. `evaluateToolPolicy(snapshot, seat('cabinet-general'), 'read_mcp_resource', {server:'crm'})`。
3. 实际 `risk:'read'`, `requiresCleanOrigin:false`, `matchedRuleIds:['wild']`；期望 external-approval + requiresCleanOrigin:true。
4. 变体 B：第二条 `match: read_mcp_resource` + external-approval，仍被降成 read。

## 修复方案（候选，未选定）

- 方案 A：有通配时也并入 evaluateServerToolPatterns(...).allowedEntries，并删掉 approval→read 的降级表达式（代价：更常弹审批卡，符合合同）。
- 方案 B：资源工具只认资源专属授权（mcp-resource:<server> / 带 mcpServer 的显式规则），server 通配不再隐式派生资源读取（代价：现有部署需补规则）。
- 方案 C：只修降级保留显式 approval（代价：不继承最严 taint，仍不满足合同）。
