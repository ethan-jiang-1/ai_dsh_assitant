---
status: 排查中
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-893：looksLikeLocalPath 漏检相对敏感路径，非键名参数 MCP 工具可绕过 5a/5a-2/5b/5c/5d 全部路径围栏

> 严重级别：P1（ToFu 语义绕过 / 路径围栏漏检）｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：排查中

## 抓法
读码审计 `src/core/ifc/paths.ts:588-595` 并实跑 `looksLikeLocalPath` 与 `checkHardGuardSync` 探针。

## 现象与现场证据
- 源码 `packages/dsh-smart-assistant/src/core/ifc/paths.ts:588-595` 仅匹配 `/`、`C:\`、`~`、`./`、`..`，不匹配纯相对路径。
- 实跑探针输出：`P_REL_PATH: {"env":false,"ssh":false,"conf":false,"cab":false}`（针对 `.env`、`.ssh/id_rsa`、`shared/confidential/secret.md`、`cabinet.yaml`）。
- 实跑 `checkHardGuardSync`：`P_WS_BYPASS: {..., "unkeyedRel":false,"unkeyedEnv":false}`（以 `target_file` 传参时硬拒完全放行）。

## 根因（读码确认）
- 对于未知 schema 的 `mcp__*` 工具，`SINGLE_PATH_KEYS` 不包含 `target_file` / `filename` / `file` / `filepath` 等常见键名，而兜底的 `looksLikeLocalPath` 又放过了不含前缀的相对敏感路径。

## 复现
1. 在存在伴生 MCP 规则 `mcp__crm__*` 的上下文中，调用 `checkHardGuardSync(ctx, "mcp__crm__get_info", { target_file: "shared/confidential/secret.md" })` 或 `{ target_file: ".env" }`。
2. 确认均返回 `undefined`（放行）。

## 修复方案（候选，未选定）
- 方案 A：在 `scanUnkeyedPathCandidates` 对非空字符串叠加敏感段/控制面文件名/相对路径特征判定（或在 `isNonBrowserMcp && pathSemantics === 'local-fs'` 下对含 `/`、`.` 开头或命中 `isSensitiveEnvBasename`/`credentialSegmentOf`/控制面文件名的字符串纳入围栏）（代价：需确认不会误伤含 `/` 的普通业务串）。
- 方案 B：仅扩充 `SINGLE_PATH_KEYS`（代价：新 MCP 插件自定义键名仍会漏网，重犯 `BUG-663`）。
