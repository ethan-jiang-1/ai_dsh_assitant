---
status: 已修
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-948：assertIsolatedE2ePath 对 expected.root 执行 realpath 仍被 runtime/e2e 自身软链绕过（BUG-870 残留）

> 严重级别：P1（隔离边界逃逸 / 凭据外落）｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：已修 ｜ 审查：agent — S8 4-shot 独立对抗复核抓出 P1-1..P1-6 与 P2-7..P2-10（env.sh 无 PATH node 自举、package.json preinstall 同步完整 range、satisfiesNodeRange 锚定/拒空分支/拒预发布、buildWindowsSpawnSpec 尾部反斜杠转义与原子 patch 写、dev-credentials.ts resolve() 去尾斜杠、handoff-scan.ts 取消 NUL 跳过并补齐 .map/.svg/.xml/.patch/.npmrc/.env.*、e2e-world.ts 悬空子软链追踪、tool-catalog.ts 补入 dsh-plan-mode 并迁入 HEADLESS_CODING_ROWS 纯核 SSOT 兼容 Node 24 strip-only）均已当场修齐 ｜ 去向：none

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

## 修好定义
- 值域：`tests/checks/e2e-world.test.ts` `BUG-948` — 覆盖 live/dangling 软链 `runtime/e2e` 与悬空子软链 `runtime/e2e/home -> runtime/harness-home/future-session` 均抛错。
- 表示：同上 `it()`。
- 时序：不适用 + 理由：同步路径边界校验。
- 相反证据：合法 `runtime/e2e` 与 `runtime/e2e/home` 正常放行。
