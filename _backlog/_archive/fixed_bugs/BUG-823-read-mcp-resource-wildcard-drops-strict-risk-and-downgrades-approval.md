---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-823：`read_mcp_resource` 有 `mcp__<server>__*` 通配规则时丢掉逐工具最严 risk/requiresCleanOrigin，并把显式 external-approval 静默降级成 read

> 严重级别：P1（MCP 资源读取可绕过 external-approval 审批与 requiresCleanOrigin 干净起点约束；同一 server 同时有通配 allow 与逐工具严格规则即可无审批卡读资源）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r2-*.spec.ts + tests/checks/round4-r2-gate4-ask-user.test.ts 14/14 绿（修前 11 红） ｜ 去向：none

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

## 修好定义

- **值域**：`mcp__crm__*` 通配存在 0/1/N 条、risk 四档（read/local-draft/external-approval/deny）与 `requiresCleanOrigin` 显式 true/false 组合下，资源工具决策取该 server 的通配 + 逐工具 allowed entries + 显式 tool-match 规则的最严并集；显式 external-approval 不再被降成 read。→ `tests/core/round4-r2-ifc.spec.ts` 的 `BUG-823 值域: wildcard keeps the strictest per-tool risk and requiresCleanOrigin`。
- **表示**：同语义的四种拼写（`mcp__crm__*` + `mcp__crm__read_deal` 逐工具、`mcp-resource:crm`、显式 `read_mcp_resource`）得到同一最严结论（external-approval + requiresCleanOrigin）。→ 同文件 `BUG-823 表示: four resource authorization spellings converge on the strictest decision`。矩阵行：能力=read_mcp_resource × 档位=cabinet-general × 能力开关=user rule（四种拼写）× 入口=evaluateToolPolicy（guard / pre-execute 同一函数）× 参数拼写 → 同一判定。
- **时序**：不适用——`evaluateToolPolicy` 是纯同步无状态函数，没有预算/锁/缓存/审批副作用；`ifc-hooks` 在同一 tick 内消费它的 `risk`，修复不改变调用时序。
- **相反证据**：`tests/core/round1-s6-mcp-policy.spec.ts` 的 `BUG-690: read_mcp_resource derives external-approval + requiresCleanOrigin and honours an explicit deny` 与 `tests/core/tool-policy.spec.ts` 的 `enforces fail-closed unknown MCP tools/resources and monotonic physical tier ceilings across 3 sources` 必须继续绿；新增 `BUG-823 相反证据: BUG-690 per-tool derivation and wildcard-only external-approval stay intact` 锁住无 wildcard 派生与 wildcard-only external-approval 不回退。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/core/ifc/tool-policy.ts` 的 `evaluateMcpResourceTool` 把 `evaluateServerToolPatterns(...).allowedEntries` 在 wildcard / resource ceiling 存在时也并入合并（`serverEntries = wildcard + resource + perTool.allowedEntries + serverBoundExplicit`），并删掉 `external-approval → read` 的降级表达式；显式 tool-match 规则继续先行判 deny，再与 server 级条目单调合并。
- 回归：`tests/core/round4-r2-ifc.spec.ts` 的 `BUG-823 值域: wildcard keeps the strictest per-tool risk and requiresCleanOrigin`、`BUG-823 表示: four resource authorization spellings converge on the strictest decision`、`BUG-823 相反证据: BUG-690 per-tool derivation and wildcard-only external-approval stay intact`。修前 3 文件 14 tests 中 11 红（值域得 `risk:'read'` 而非 `external-approval`；表示 wildcard+per-tool 得 `read` / `requiresCleanOrigin:false`），证据存 `runtime/tmp/scratch/round4/ifc/r2-prefix-red.txt`；修后三文件 14/14 绿。
- 相邻 suite：12 个 core IFC/policy suite（`tool-policy` · `round1-s6-mcp-policy` · `round3-r4-security-neighbors` · `round3-r3-arg-depth-fences` · `ifc-and-calc` · `ifc-unkeyed-path-fences` · `ifc-round1-s1-path-fences` · `ifc-mcp-classification` · `tool-catalog` · `ifc-s2-guards` · `knowledge-and-ifc` · `knowledge-mount-fences`）95/95 绿；全量 core 50 files / 347 tests 绿；`tests/host/companion-and-mcp-containment.spec.ts`、`tests/host/security-tool-matrix.spec.ts` 绿。
