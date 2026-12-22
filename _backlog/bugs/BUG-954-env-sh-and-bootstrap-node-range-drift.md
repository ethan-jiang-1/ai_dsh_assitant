---
status: 排查中
severity: P1
opened: 2026-12-23
source: toolchain
---

# BUG-954：tools/dev/env.sh 与 bootstrap.mjs 放行不满足 engines.node（^24.22.3 || >=26.13.1）的 Node 版本

> 严重级别：P1（运行时版本门禁漂移（BUG-862 邻格））｜发现：2026-12-23（Round-6 对抗审计 · toolchain）｜状态：排查中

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
