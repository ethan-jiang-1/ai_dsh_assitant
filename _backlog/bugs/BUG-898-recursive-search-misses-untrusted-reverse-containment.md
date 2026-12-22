---
status: 排查中
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-898：ifc-hooks.ts 递归 grep/glob 仅对 confidential 根做反向包含污点，遗漏 untrusted 知识集合

> 严重级别：P1（污点追踪遗漏 / 对称性缺陷）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：排查中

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
