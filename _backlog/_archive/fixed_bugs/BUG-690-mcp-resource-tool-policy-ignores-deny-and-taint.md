---
status: 已修
severity: P1
opened: 2026-12-19
source: contract
---

# BUG-690：evaluateMcpResourceTool 忽略显式 deny 规则、将 external-approval 降级为 read 并硬编码 requiresCleanOrigin: false

> 严重级别：P1（MCP 资源读取绕过外联审批、干净起点约束与显式拒绝策略）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S6 回归 2 绿 · tool-policy / ifc-mcp-classification / ifc-and-calc / tool-catalog / companion / matrix 46/46 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

## 抓法

合同定向探索：用 tsx 临时脚本编译含 `mcp__crm__read_deal`（`external-approval` + `requiresCleanOrigin: true`）的 ToolPolicy 快照，实跑 `evaluateToolPolicy(..., 'read_mcp_resource', { server: 'crm' })` 返回 `risk: 'read'` 与 `requiresCleanOrigin: false`。

## 现象与现场证据
- 读码检查 [tool-policy.ts](../../packages/dsh-smart-assistant/src/core/ifc/tool-policy.ts#L575-L742)：`evaluateMcpResourceTool` 按服务器反查非 `deny` 工具规则后固定返回 `risk: "read"` 与 `requiresCleanOrigin: false`，且未优先评估针对 `*_mcp_resource*` 本身的显式 `deny` 规则。
- 实跑 PoC（`PoC7`）：策略仅允许 `mcp__crm__read_deal`（`risk: "external-approval", requiresCleanOrigin: true`）时，`evaluateToolPolicy(..., "read_mcp_resource", { server: "crm" })` 返回 `{ allowed: true, risk: "read", taint: { requiresCleanOrigin: false } }`。

## 根因（读码确认）
- 资源工具授权分支采用宽松派生默认值，未继承目标服务器最严风险与 `requiresCleanOrigin` 污点约束，也未先跑工具级显式 `deny`。

## 复现
1. 在 `tool-policies.yaml` 仅给 `crm` 配 `mcp__crm__read_deal`（`risk: external-approval, requiresCleanOrigin: true`）或显式 `deny` `read_mcp_resource`。
2. 调用 `evaluateToolPolicy(snapshot, seat, "read_mcp_resource", { server: "crm" })`，观察返回 `{ allowed: true, risk: "read", taint: { requiresCleanOrigin: false } }`。

## 修复方案（候选，未选定）
- 方案 A：先评估显式匹配 `*_mcp_resource*` 的规则（含 `deny`），再派生时继承目标服务器最严风险与 `requiresCleanOrigin`（代价：受控服务器读资源也会弹窗确认）。
- 方案 B：要求 `*_mcp_resource*` 必须在 `tool-policies.yaml` 显式授权（fail-closed，不隐式继承）（代价：已有 MCP 配置需补一行 resource 规则）。

## 修好定义

1. evaluateMcpResourceTool 先评估显式匹配 resource tool 名的 rule（含 deny）；被显式 deny 时立即拒绝。
2. 无 wildcard/mcp-resource ceiling 时按 per-tool allowed entries 的 strict risk/taint 派生（保留 external-approval，继承 requiresCleanOrigin），不再硬编码 read/requiresCleanOrigin:false。
3. 回归测试覆盖；原 tool-policy 测试仍绿。

## 修复落地（2026-12-20）

- 变更：`src/core/ifc/tool-policy.ts` `evaluateMcpResourceTool` 增 `explicitEntries`（`matchesToolPattern(entry.match, toolName)`，含 deny）先行 merge 判定；该 entries 并入 ceiling 与 per-tool 派生，fallback 不再硬编码 `risk: 'read'`/`requiresCleanOrigin:false`，改用 `mergeMatchingEntries([...allowedEntries, ...explicitEntries])` 继承最严 risk/taint。
- 回归：`tests/core/round1-s6-mcp-policy.spec.ts` BUG-690：`read_mcp_resource` 对 crm 返回 external-approval + requiresCleanOrigin；`*_mcp_resource*` deny 直接拒绝。
