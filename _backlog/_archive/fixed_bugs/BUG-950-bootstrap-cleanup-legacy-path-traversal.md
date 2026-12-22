---
status: 已修
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-950：bootstrap.mjs --cleanup-legacy 绕过 PROFILE_NAME 与目录包含校验，可穿越重写任意 cordis.patch.yml

> 严重级别：P1（路径穿越 / 发布安装器缺陷）｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：已修 ｜ 审查：agent — S8 4-shot 独立对抗复核抓出 P1-1..P1-6 与 P2-7..P2-10（env.sh 无 PATH node 自举、package.json preinstall 同步完整 range、satisfiesNodeRange 锚定/拒空分支/拒预发布、buildWindowsSpawnSpec 尾部反斜杠转义与原子 patch 写、dev-credentials.ts resolve() 去尾斜杠、handoff-scan.ts 取消 NUL 跳过并补齐 .map/.svg/.xml/.patch/.npmrc/.env.*、e2e-world.ts 悬空子软链追踪、tool-catalog.ts 补入 dsh-plan-mode 并迁入 HEADLESS_CODING_ROWS 纯核 SSOT 兼容 Node 24 strip-only）均已当场修齐 ｜ 去向：none

## 抓法
读码审计 `packages/dsh-smart-assistant/bootstrap.mjs:214-235` 并实跑子进程探针。

## 现象与现场证据
- 源码 `bootstrap.mjs:214-235` 在主参数校验（`:363-385`）之前提前分支执行并 `process.exit(0)`，未校验 `PROFILE_NAME` 或 `isInsideOrEqual(profilesRoot, profileDir)`。
- 实跑探针输出：`P_BOOTSTRAP_TRAVERSAL: {"out":"bootstrap: no pre-0.2.0 default-preset block and no package-owned preset selection in .../victim/cordis.patch.yml",...}`。

## 根因（读码确认）
- 早退分支跳过了后续统一实现的 profile 名与边界检查。

## 复现
1. 在 `<tmp>/victim/cordis.patch.yml` 写入内容。
2. 执行 `node packages/dsh-smart-assistant/bootstrap.mjs --cleanup-legacy --home <tmp>/bhome --profile ../../victim`。
3. 确认安装器越界读取/处理了 `victim/cordis.patch.yml`。

## 修复方案（候选，未选定）
- 方案 A：把 `PROFILE_NAME`、`RESERVED_PROFILES` 与 `isInsideOrEqual(profilesRoot, profileDir)` 提取为公共校验函数并在 `--cleanup-legacy` 入口最前端调用（代价：极小）。
- 方案 B：仅在 `--cleanup-legacy` 拒绝 `..`、`\` 和 `/`（代价：重复实现，易漏保留名校验）。

## 修好定义
- 值域：`tests/checks/bootstrap-and-release.test.ts` `BUG-950` — 子进程实测 `../../victim`、保留名 `web` 及软链 `cordis.patch.yml` 均返回 exit 2 拒绝。
- 表示：同上子进程实跑。
- 时序：原子 tmp+rename 写防 TOCTOU。
- 相反证据：既有合法 profile 清理与主安装流程行为保持不变。
