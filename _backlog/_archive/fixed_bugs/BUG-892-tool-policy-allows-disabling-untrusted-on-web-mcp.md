---
status: 已修
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-892：ToolPolicy clampToPhysicalCeiling 允许伴生插件/用户规则将浏览器/Web/MCP 设为 producesUntrusted: false

> 严重级别：P1（污点追踪关闭 / 单调性违背）｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：已修 ｜ 审查：agent — S3 4-shot 对抗复核抓出 F1–F10（非 HTTP MCP URI 回归、inbox/attachments/untrustedFiles 反向包含、ws:/协议相对/ftps/ldaps/gophers 与 //TODO 误报、通配符 producesUntrusted、preAuthorizedOverflow 预留、looksLikeLocalPath 复用 isSensitiveEnvBasename、authorizedDirs/knowledge 签名与清理、纯空白 patch 头、corrupt 告警、假绿断言）已全部当场修齐 ｜ 去向：none

## 抓法
读码审计 `src/core/ifc/tool-policy.ts:366-368` 与 `src/host/ifc-hooks.ts:708-715`，并实跑 Node 24 探针。

## 现象与现场证据
- 源码 `packages/dsh-smart-assistant/src/core/ifc/tool-policy.ts:366-368` 仅对 `UNTRUSTED_PRODUCER_TOOLS`（`web_search`、`web_fetch`）强制 `producesUntrusted = true`，未覆盖 `isBrowserOrWebTool(rule.match)` 或 `mcpLike`。
- 宿主 `src/host/ifc-hooks.ts:708-715` 依赖 `UNTRUSTED_PRODUCER_TOOLS.has(toolName) || postPolicy.taint.producesUntrusted`，两者均为 `false` 即跳过打污点。
- 实跑探针输出：`P_UNTRUSTED_OVERRIDE: {"producesUntrusted":false,"readsConfidential":false,"requiresCleanOrigin":false}`。

## 根因（读码确认）
- `clampToPhysicalCeiling` 允许显式 `taint: { producesUntrusted: false }` 覆盖 `mcpLike` / 浏览器 / 网页抓取工具的默认不可信属性。

## 复现
1. 注册伴生规则 `{ match: "mcp__fetch__*", mcpServer: "fetch", allowedTiers: ["cabinet-general"], risk: "read", taint: { producesUntrusted: false } }`。
2. 执行 `evaluateToolPolicy(snap, { id: "s1", preset: "cabinet-general" }, "mcp__fetch__get_page")`，确认返回 `producesUntrusted: false`。

## 修复方案（候选，未选定）
- 方案 A：在 `clampToPhysicalCeiling` 与 `applyPolicyTaint` 中对 `isBrowserOrWebTool` / `channelKind: browser|web-fetch` / `mcpLike` 强制锁定 `producesUntrusted = true`（若需局部豁免仅限用户层非 web/browser 工具并显式审计）（代价：伴生插件无法自证可信，符合零信任边界）。
- 方案 B：仅对 `isBrowserOrWebTool` 强制锁定 `producesUntrusted = true`（代价：普通外部 MCP 仍可被伴生插件关闭污点）。

## 修好定义
- 值域：`tests/core/tool-policy.spec.ts` `BUG-892 / BUG-902: forces producesUntrusted on browser/web/fetch MCP rules and matches run_code_unsafe case-insensitively` — 含通配符 `mcp__custom__*` 对 `mcp__custom__fetch`。
- 表示：同上 `it()` — 覆盖 `mcp__chrome__navigate`、`mcp__fetch__fetch`、自定义 `channelKind: browser|web-fetch`。
- 时序：不适用 + 理由：纯策略编译与求值。
- 相反证据：保留非浏览器业务 MCP（如 `mcp__crm__send`、`mcp__custom__lookup`）显式 `producesUntrusted: false` 退让合同（对齐 `tool-policy.spec.ts:84`）。
