---
status: 排查中
severity: P1
opened: 2026-12-19
source: contract
---

# BUG-690：evaluateMcpResourceTool 忽略显式 deny 规则、将 external-approval 降级为 read 并硬编码 requiresCleanOrigin: false

> 严重级别：P1（MCP 资源读取绕过外联审批、干净起点约束与显式拒绝策略）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：排查中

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
