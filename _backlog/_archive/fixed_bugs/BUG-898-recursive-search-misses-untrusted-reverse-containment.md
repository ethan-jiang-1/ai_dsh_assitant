---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-898：ifc-hooks.ts 递归 grep/glob 仅对 confidential 根做反向包含污点，遗漏 untrusted 知识集合

> 严重级别：P1（污点追踪遗漏 / 对称性缺陷）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：已修 ｜ 审查：agent — S3 4-shot 对抗复核抓出 F1–F10（非 HTTP MCP URI 回归、inbox/attachments/untrustedFiles 反向包含、ws:/协议相对/ftps/ldaps/gophers 与 //TODO 误报、通配符 producesUntrusted、preAuthorizedOverflow 预留、looksLikeLocalPath 复用 isSensitiveEnvBasename、authorizedDirs/knowledge 签名与清理、纯空白 patch 头、corrupt 告警、假绿断言）已全部当场修齐 ｜ 去向：none

## 抓法
对 `packages/dsh-smart-assistant/src/host/ifc-hooks.ts:795-820` 做机密/不可信两轴对称性审计（RE-31 差分）。

## 现象与现场证据
- 源码 `packages/dsh-smart-assistant/src/host/ifc-hooks.ts:800-807`：`scopeCoversSecretRoot` 检查 `recursiveSearch && privateDirs.some(dir => isInsideDir(fold(dir), fold(canonical)))`。
- 但同循环第 800 行 `host.isUntrustedReadTarget(canonical, cwd, seat)` 只检查点路径 `canonical`，未对子目录中存在的 `external-untrusted` 知识集合做反向包含判定。

## 根因（读码确认）
- 对 `shared/knowledge/` 执行 `grep` 或 `glob` 时，虽然返回值直接包含不可信外源文档内容，但因根目录本身不是 `external-untrusted`，会话保持 `untrustedInput: false`。

## 复现
1. 在 `shared/knowledge/ext-col`（`trust: external-untrusted`）写入外源文档。
2. 以 `cabinet-general` 会话对父目录 `shared/knowledge` 调用 `grep`。
3. 检查返回值含外源文本，但 `host.effectiveSessionTaint(sid).untrustedInput` 仍为 `false`。

## 修复方案（候选，未选定）
- 方案 A：新增 `getUntrustedRootsForTaint(cwd, seat)`（覆盖集合级 `external-untrusted` 根以及含 `untrustedFiles` 文档的集合根），在 `recursiveSearch` 下与 `privateDirs` 对称执行反向包含打污点（代价：可能对确实扫描到混合目录的 `grep` 保守置位 `untrustedInput`）。
- 方案 B：在 `guard.ts` 禁止对包含不可信集合的父目录执行 `grep`/`glob`（代价：降低检索便利性）。

## 修好定义
- 值域：`tests/host/ifc-taint-hardening.spec.ts` `BUG-898` — 覆盖父目录 grep、省略 path 默认扫 deskDir/inbox/、及可信集合子目录含 untrustedFiles。
- 表示：同上 `it()` — 三种路径均将调用会话标为 `untrustedInput: true`。
- 时序：不适用 + 理由：post-execute 即时标污。
- 相反证据：既有 `BUG-144` 洁净 desk 读取对照组保持 `untrustedInput: false`。
