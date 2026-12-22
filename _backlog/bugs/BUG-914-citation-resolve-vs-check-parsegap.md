---
status: 排查中
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-914：resolveCitationWorkspacePath 与 checkCitations 存在 ParseGap，dir%20a 目录可掩护 dir a 文件绕过硬拒与污点

> 严重级别：P1（ParseGap / 硬拒与污点绕过（BUG-851 邻格））｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：排查中

## 抓法
应用 RE-31 Ch.02 检查-执行差分审计 `src/core/verify/citations.ts:161-169,227-241` 与 `src/host/verify-tool.ts:437-450,1094-1105`，并实跑 Node 24 探针。

## 现象与现场证据
- 源码 `citations.ts:161-169`：`resolveCitationWorkspacePath` 返回首个 `existsSync(path)` 的候选（对目录也为 `true`）。
- `citations.ts:227-241`（`checkCitations`）遇目录返回 `unreadable` 后继续试下一个候选（URL 解码后的 `dir a`），而未再次执行 `checkHardGuardSync` 与污点标记。
- 实跑探针输出：`P_CIT_PARSEGAP: {"guardedPath":"/dir%20a","citOk":true}`。

## 根因（读码确认）
- 护栏检查与真实读取使用了两套不同语义的候选选择逻辑（`existsSync` vs `fs.resolveRegularFile`），产生典型 ParseGap。

## 复现
1. 在工作区同时创建目录 `dir%20a/` 与受限/机密文件 `dir a`（2 行）。
2. 调用 `resolveCitationWorkspacePath(ws, "dir%20a")` 命中目录；调用 `checkCitations(ws, [{ claim: "c", target: "dir%20a:L1-L2", line: 1 }])` 却读取并验证了文件 `dir a`。

## 修复方案（候选，未选定）
- 方案 A：让 `verify-tool.ts` 对 `citationPathCandidates(loc.filePath)` 返回的**全部**候选（或 `checkCitations` 通过回调）执行 `checkHardGuardSync` 与污点追踪（代价：彻底消除候选分歧）。
- 方案 B：在 `resolveCitationWorkspacePath` 改用与 `checkCitations` 相同的 `isFile()` 语义（代价：若中间被替换仍需单一事实源，不如方案 A 彻底）。
