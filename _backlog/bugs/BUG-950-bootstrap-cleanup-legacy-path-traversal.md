---
status: 排查中
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-950：bootstrap.mjs --cleanup-legacy 绕过 PROFILE_NAME 与目录包含校验，可穿越重写任意 cordis.patch.yml

> 严重级别：P1（路径穿越 / 发布安装器缺陷）｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：排查中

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
