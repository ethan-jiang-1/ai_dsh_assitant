---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-826：非 `mcp__` 拼写的显式规则命中 MCP 资源工具时 `producesUntrusted` 默认 false，且不按 `arguments.server` 校验授权

> 严重级别：P2（需显式写一条命中资源工具的规则如 `match: read_mcp_resource`；此时资源读取可为任意 server 且 `producesUntrusted:false`，外部资源内容进上下文却不打 untrusted 污点）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r2-*.spec.ts + tests/checks/round4-r2-gate4-ask-user.test.ts 14/14 绿（修前 11 红） ｜ 去向：none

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

## 修好定义

- **值域**：显式 `read_mcp_resource` 规则（无 `mcpServer`）不再是 server 级授权——`arguments.server` 没有 server 级授权（无 `mcp__<server>__*`、`mcp-resource:<server>`、该 server 的 allowed 逐工具规则）时 fail-closed；有授权时 allowed 且 `taint.producesUntrusted===true`；`server` 缺失/空白仍拒绝。→ `tests/core/round4-r2-ifc.spec.ts` 的 `BUG-826 值域: explicit resource rule without server-level grant fails closed`。
- **表示**：`read_mcp_resource`、`read_*` 通配、`mcp__crm__*`、`mcp-resource:crm` 与带 `mcpServer: 'crm'` 的显式规则得到同一授权/污点结论（`producesUntrusted:true`），不再由规则拼写决定 taint。→ 同文件 `BUG-826 表示: explicit, wildcard and per-tool spellings all produce untrusted taint with server-scoped auth`。矩阵行：能力=三个 MCP_RESOURCE_TOOLS × 档位=cabinet-general × 能力开关=显式 / 通配 / 资源 / per-tool / 带 mcpServer 规则 × 入口=evaluateToolPolicy（ifc-hooks 同源）× 参数拼写=arguments.server 有 / 无 server 级授权 → 同一 server-scoped + `producesUntrusted:true` 判定。
- **时序**：不适用——纯同步无状态函数；`tools/post-execute` 的 `applyPolicyTaint` 消费同一个 `decision.taint`，无缓存 / TOCTOU。
- **相反证据**：`tests/core/round1-s6-mcp-policy.spec.ts` 的 BUG-690 it 与 `tests/core/tool-policy.spec.ts` 的 `isMcpResourceServerAllowed` / `hasAnyAllowedMcpResourceServer` 断言必须继续绿；新增 `BUG-826 相反证据: BUG-690 derived risk/requiresCleanOrigin and explicit deny remain green`。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/core/ifc/tool-policy.ts` 的 `evaluateMcpResourceTool`：显式 `read_mcp_resource` 规则只作收紧 / deny，不再单独授权 server；只有 server 级条目（`mcp__<server>__*`、`mcp-resource:<server>`、该 server 的 per-tool allowed entries、带 `mcpServer === server` 的显式规则）才进 `serverEntries`，否则 fail-closed；allowed 返回分支强制 `taint.producesUntrusted: true`（非 `mcp__` 拼写不再丢污点）。
- 回归：`tests/core/round4-r2-ifc.spec.ts` 的 `BUG-826 值域: explicit resource rule without server-level grant fails closed`、`BUG-826 表示: explicit, wildcard and per-tool spellings all produce untrusted taint with server-scoped auth`、`BUG-826 相反证据: BUG-690 derived risk/requiresCleanOrigin and explicit deny remain green`。修前显式规则 + `mcp-resource:other` 时 server=`unlisted` allowed=true，explicit+perTool 的 `producesUntrusted=false`；修后 3 个 it 绿（三文件 14/14）。
- 相邻 suite：同 823 的 12 core files / 95 tests 与 `tests/host/companion-and-mcp-containment.spec.ts` 绿；全量 core 50 files / 347 tests 绿。
