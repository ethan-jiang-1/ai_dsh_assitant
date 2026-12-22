---
status: 已修
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-893：looksLikeLocalPath 漏检相对敏感路径，非键名参数 MCP 工具可绕过 5a/5a-2/5b/5c/5d 全部路径围栏

> 严重级别：P1（ToFu 语义绕过 / 路径围栏漏检）｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：已修 ｜ 审查：agent — S3 4-shot 对抗复核抓出 F1–F10（非 HTTP MCP URI 回归、inbox/attachments/untrustedFiles 反向包含、ws:/协议相对/ftps/ldaps/gophers 与 //TODO 误报、通配符 producesUntrusted、preAuthorizedOverflow 预留、looksLikeLocalPath 复用 isSensitiveEnvBasename、authorizedDirs/knowledge 签名与清理、纯空白 patch 头、corrupt 告警、假绿断言）已全部当场修齐 ｜ 去向：none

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

## 修好定义
- 值域：`tests/core/ifc-and-calc.spec.ts` `BUG-893 / BUG-894 / BUG-899 / BUG-902` — 覆盖 `.env`、`confidential/board.txt`、`.credentials.json`、`chief/seat.yaml`、`cabinet.yaml`、`.pack-lock.json`。
- 表示：同上 `it()` — 验证无键名 MCP 参数经 `checkHardGuardSync` 拦截。
- 时序：不适用 + 理由：纯同步参数扫描。
- 相反证据：`.env.example` 与 `shared/notes` 返回 `false`，不误伤正常业务文本。
