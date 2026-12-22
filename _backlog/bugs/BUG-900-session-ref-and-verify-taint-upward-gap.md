---
status: 排查中
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-900：sessionReferenceResolver.prepare 漏向上传播污点，且 read_document 漏 expandTildePath / verify_deliverable 漏检自身目标污点

> 严重级别：P1（污点传播断链 / 路径解析差异）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：排查中

## 抓法
读码审计 `packages/dsh-smart-assistant/src/host/ifc-hooks.ts:996-1025` 与 `packages/dsh-smart-assistant/src/host/verify-tool.ts:865,1094-1105`。

## 现象与现场证据
- 源码 `ifc-hooks.ts:1018-1024`（`guardedPrepare`）只调用 `host.taint.markUntrusted(callerSid, ...)` / `markConfidential(callerSid, ...)`，未像 `verify-tool.ts` 一样调用 `taintAncestors`。
- 源码 `verify-tool.ts:865`（`read_document`）调用 `resolveCanonicalSync(file_path, cwd)`，漏掉 `expandTildePath(file_path, host.userHome)`（与 `guard.ts` 不一致）。
- 源码 `verify-tool.ts:1094-1105`（`verify_deliverable`）只检查引用的 `citationsFromRecord(markdown)` 的 `isConfidentialReadTarget`，未检查 `isUntrustedReadTarget` 与目标文件 `targetFile` 本身的密级/可信度。

## 根因（读码确认）
- 多处工具/引用入口各自手写污点与路径规范化调用，未统一通过共享 helper。

## 复现
1. 由普通子代理通过 `@session` 引用外源/机密会话后，检查父会话污点未更新。
2. 调用 `read_document({ file_path: "~/docs/ext.pdf" })`，对比 `guard.ts` 展开了 `~` 而 `read_document` 按 `<cwd>/~/docs/ext.pdf` 解析。

## 修复方案（候选，未选定）
- 方案 A：抽取 `propagateReadTaint(host, sid, canonicalPath, cwd, seat)` 与统一 `resolveGuardTargetPath` helper，覆盖 `sessionReferenceResolver`、`read_document` 与 `verify_deliverable`（代价：小幅重构，消除同类漏面）。
- 方案 B：仅在三处分别补行（代价：保留多份路径/污点调用拷贝）。
