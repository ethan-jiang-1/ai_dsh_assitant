---
status: 已修
severity: P1
opened: 2026-12-23
source: toolchain
---

# BUG-954：tools/dev/env.sh 与 bootstrap.mjs 放行不满足 engines.node（^24.22.3 || >=26.13.1）的 Node 版本

> 严重级别：P1（运行时版本门禁漂移（BUG-862 邻格））｜发现：2026-12-23（Round-6 对抗审计 · toolchain）｜状态：已修 ｜ 审查：agent — S8 4-shot 独立对抗复核抓出 P1-1..P1-6 与 P2-7..P2-10（env.sh 无 PATH node 自举、package.json preinstall 同步完整 range、satisfiesNodeRange 锚定/拒空分支/拒预发布、buildWindowsSpawnSpec 尾部反斜杠转义与原子 patch 写、dev-credentials.ts resolve() 去尾斜杠、handoff-scan.ts 取消 NUL 跳过并补齐 .map/.svg/.xml/.patch/.npmrc/.env.*、e2e-world.ts 悬空子软链追踪、tool-catalog.ts 补入 dsh-plan-mode 并迁入 HEADLESS_CODING_ROWS 纯核 SSOT 兼容 Node 24 strip-only）均已当场修齐 ｜ 去向：none

## 抓法
围绕 Round-5 `BUG-862`（修复 Gate 6 `checks/gates/resolution.ts`）审计 `tools/dev/env.sh:34-41,76-81` 与 `packages/dsh-smart-assistant/bootstrap.mjs:81-101`。

## 现象与现场证据
- 源码 `tools/dev/env.sh:76-81` 将 `"^24.22.3 || >=26.13.1"` 剥前导非数字后传给 `awk` 按 `.` 切割（`B[3] = "3 || >=26" + 0 = 3`），导致仅比较 `>= 24.22.3`，放行 Node `25.x` 及 `26.0–26.13.0`。
- 源码 `packages/dsh-smart-assistant/bootstrap.mjs:81-101` 硬编码 `MIN_NODE = [24, 9, 0]`，放行 `24.9–24.22.2`、`25.x` 及 `26.0–26.13.0`。

## 根因（读码确认）
- `BUG-862` 只修复了 TypeScript 门禁 Gate 6，未同步修复 Shell 环境引导脚本与独立安装器。

## 复现
1. 读取 `tools/dev/env.sh:76-81`（实测 `node -e` 仅返回范围串）与 `bootstrap.mjs:81-101`（硬编码 `[24, 9, 0]`），对照 `package.json` 的 `engines.node: "^24.22.3 || >=26.13.1"`。

## 修复方案（候选，未选定）
- 方案 A：在 `env.sh` 中用 `node -e` 解析全部 `||` 分支范围（对齐 Gate 6 语义），在 `bootstrap.mjs` 中直接读取并校核 `packageManifest.engines.node`（代价：极小，补负例单测）。
- 方案 B：在 `env.sh` 与 `bootstrap.mjs` 手写硬编码分支表（代价：升级 Node 下界时再次漂移）。

## 修好定义
- 值域：`tests/checks/node-env.test.ts` 与 `tests/checks/bootstrap-and-release.test.ts` — 拒绝 `24.22.2`、`24.22.3-rc.1`、`25.0.0`、`26.13.0`、空 `||` 分支；放行 `24.22.3` 与 `26.13.1`；无 PATH node 时成功采纳 `26.13.1` 并跳过 `25.0.0`。
- 表示：同上两套单测实跑。
- 时序：不适用 + 理由：同步运行时版本判定。
- 相反证据：当前 Node `24.23.0` 零干扰放行。
