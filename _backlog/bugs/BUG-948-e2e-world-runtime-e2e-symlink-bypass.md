---
status: 排查中
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-948：assertIsolatedE2ePath 对 expected.root 执行 realpath 仍被 runtime/e2e 自身软链绕过（BUG-870 残留）

> 严重级别：P1（隔离边界逃逸 / 凭据外落）｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：排查中

## 抓法
围绕 Round-5 `BUG-870` 审计 `tools/dev/e2e-world.ts:107` 并实跑 Node 24 探针。

## 现象与现场证据
- 源码 `tools/dev/e2e-world.ts:107`：`const canonicalRoot = canonicalForContainment(expected.root)`，对 `runtime/e2e` 自身跟了软链。
- 实跑探针输出：`P_E2E_SYMLINK_BYPASS: true`（将 `rt/e2e` 软链到外部 `ext/` 后，`assertIsolatedE2ePath(e2ePaths(rt).home, rt)` 放行通过）。

## 根因（读码确认）
-  containment 锚点使用了可被软链重定向的 `expected.root` 的 realpath，而非钉死在 `join(canonicalForContainment(runtimeBase), E2E_ZONE_NAME)`。

## 复现
1. 创建临时目录 `rt/`、`ext/` 并建立软链 `rt/e2e -> ext`。
2. 调用 `assertIsolatedE2ePath(e2ePaths(rt).home, rt)`，确认不抛错返回成功。

## 修复方案（候选，未选定）
- 方案 A：将 `canonicalRoot` 钉死为 `join(canonicalForContainment(runtimeBase), E2E_ZONE_NAME)` 并显式拒绝 `lstatSync(expected.root).isSymbolicLink()`（代价：极小）。
- 方案 B：仅在 `ensureE2eZone` 检查 `expected.root` 软链（代价：其他入口如 `cleanE2eWorld` 仍暴露）。
