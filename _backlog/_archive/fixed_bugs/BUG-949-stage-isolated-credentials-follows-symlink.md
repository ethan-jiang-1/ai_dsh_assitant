---
status: 已修
severity: P1
opened: 2026-12-23
source: toolchain
---

# BUG-949：stageIsolatedCredentials 写入 live .credentials.yaml 时跟随既有软链并修改目标权限为 0600

> 严重级别：P1（软链覆写 / 凭据泄漏）｜发现：2026-12-23（Round-6 对抗审计 · toolchain）｜状态：已修 ｜ 审查：agent — S8 4-shot 独立对抗复核抓出 P1-1..P1-6 与 P2-7..P2-10（env.sh 无 PATH node 自举、package.json preinstall 同步完整 range、satisfiesNodeRange 锚定/拒空分支/拒预发布、buildWindowsSpawnSpec 尾部反斜杠转义与原子 patch 写、dev-credentials.ts resolve() 去尾斜杠、handoff-scan.ts 取消 NUL 跳过并补齐 .map/.svg/.xml/.patch/.npmrc/.env.*、e2e-world.ts 悬空子软链追踪、tool-catalog.ts 补入 dsh-plan-mode 并迁入 HEADLESS_CODING_ROWS 纯核 SSOT 兼容 Node 24 strip-only）均已当场修齐 ｜ 去向：none

## 抓法
读码审计 `tools/dev/lib/dev-credentials.ts:275-298`。

## 现象与现场证据
- 源码 `dev-credentials.ts:275-298` 直接执行 `writeFileSync(targetPath, serialized, { encoding: 'utf8', mode: 0o600 })` 与 `chmodSync(targetPath, 0o600)`。
- 未校验 `targetPath` 是否为软链（亦未采用 `O_NOFOLLOW` 或 tmp+rename）。

## 根因（读码确认）
- 与 `BUG-948` 组合后可将真实 `DEEPSEEK_API_KEY` / OAuth 凭据写入任意外部可写软链目标并更改其文件权限。

## 复现
1. 预置 `<targetDshHome>/.credentials.yaml` 为指向外部文件的软链，调用 `prepareE2eHome()` / `stageIsolatedCredentials()`。

## 修复方案（候选，未选定）
- 方案 A：写前用 `lstatSync` 拒绝软链，并通过同目录随机临时文件 + `renameSync`（或 `O_NOFOLLOW`）原子替换（代价：极小）。
- 方案 B：写前直接 `rmSync` 既有软链再新建（代价：极小，但不及原子替换抗竞态）。

## 修好定义
- 值域：`tests/checks/dev-credentials.test.ts` `BUG-949` — 预置软链 `.credentials.yaml` 及尾斜杠软链目录 `sym-home/` 均抛错且外部文件字节与 0644 权限未被修改。
- 表示：同上 `it()`。
- 时序：临时独占写 + 原子 rename 消除 TOCTOU 竞态。
- 相反证据：正常隔离目录凭据写入与读取测试全绿。
