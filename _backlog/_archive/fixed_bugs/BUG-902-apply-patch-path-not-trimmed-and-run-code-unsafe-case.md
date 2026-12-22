---
status: 已修
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-902：scanApplyPatchPaths 未 trim 路径前导空白，且 guard.ts 仅按大小写敏感拦截 run_code_unsafe

> 严重级别：P1（ParseGap / 硬拒绕过邻格）｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：已修 ｜ 审查：agent — S3 4-shot 对抗复核抓出 F1–F10（非 HTTP MCP URI 回归、inbox/attachments/untrustedFiles 反向包含、ws:/协议相对/ftps/ldaps/gophers 与 //TODO 误报、通配符 producesUntrusted、preAuthorizedOverflow 预留、looksLikeLocalPath 复用 isSensitiveEnvBasename、authorizedDirs/knowledge 签名与清理、纯空白 patch 头、corrupt 告警、假绿断言）已全部当场修齐 ｜ 去向：none

## 抓法
读码审计 `src/core/ifc/paths.ts:527` 与 `src/core/ifc/guard.ts:213` 并实跑 Node 24 探针。

## 现象与现场证据
- 源码 `packages/dsh-smart-assistant/src/core/ifc/paths.ts:527`：`const path = line.slice(prefix.length)` 未 `.trim()`，`extractToolPathArgs`（`:575`）原样推入围栏目标。
- 实跑探针输出：`P_APPLY_PATCH: {"scan":{"paths":["  /Users/foo/.ssh/id_rsa"]},"extracted":["  /Users/foo/.ssh/id_rsa"]}`（被 `resolveCanonicalSync` 当作相对路径 `<cwd>/  /Users/foo/.ssh/id_rsa` 而非 `/Users/foo/.ssh/id_rsa`）。
- 源码 `src/core/ifc/guard.ts:213` 与 `src/core/ifc/tool-policy.ts:346` 均为大小写敏感 `includes('run_code_unsafe')`，`RUN_CODE_UNSAFE` 不命中红线。

## 根因（读码确认）
- 路径提取与红线子串匹配未做规范化（`trim()` / `toLowerCase()`）。

## 复现
1. 调用 `extractToolPathArgs("apply_patch", { input: "*** Begin Patch\n*** Update File:   /Users/foo/.ssh/id_rsa\n@@\n+x\n*** End Patch" }, "/desk")`，确认返回值保留前导空格。

## 修复方案（候选，未选定）
- 方案 A：`scanApplyPatchPaths` 对 `path` 执行 `.trim()`，且 `guard.ts`/`tool-policy.ts` 红线判断统一折小 `toLowerCase().includes('run_code_unsafe')`（代价：几乎为零）。
- 方案 B：仅修 `scanApplyPatchPaths`（代价：保留大小写变体红线洞）。

## 修好定义
- 值域：`tests/core/ifc-and-calc.spec.ts`（无 toolPolicy 直测 `guard.ts`）与 `tests/core/tool-policy.spec.ts`。
- 表示：覆盖 `'*** Update File:   path   '`、纯空白 `'*** Update File:    '` 与 `'mcp__pw__RUN_CODE_UNSAFE'`。
- 时序：不适用 + 理由：纯同步词法校验。
- 相反证据：正常补丁头与常规工具名不受影响。
