---
status: 已修
severity: P1
opened: 2026-12-23
source: toolchain
---

# BUG-951：bootstrap.mjs Windows 下 shell: true + 无效 "" 转义与未转义 command 导致命令注入

> 严重级别：P1（命令注入 / 发布安装器缺陷）｜发现：2026-12-23（Round-6 对抗审计 · toolchain）｜状态：已修 ｜ 审查：agent — S8 4-shot 独立对抗复核抓出 P1-1..P1-6 与 P2-7..P2-10（env.sh 无 PATH node 自举、package.json preinstall 同步完整 range、satisfiesNodeRange 锚定/拒空分支/拒预发布、buildWindowsSpawnSpec 尾部反斜杠转义与原子 patch 写、dev-credentials.ts resolve() 去尾斜杠、handoff-scan.ts 取消 NUL 跳过并补齐 .map/.svg/.xml/.patch/.npmrc/.env.*、e2e-world.ts 悬空子软链追踪、tool-catalog.ts 补入 dsh-plan-mode 并迁入 HEADLESS_CODING_ROWS 纯核 SSOT 兼容 Node 24 strip-only）均已当场修齐 ｜ 去向：none

## 抓法
读码审计 `packages/dsh-smart-assistant/bootstrap.mjs:257-277`。

## 现象与现场证据
- 源码 `bootstrap.mjs:257-277` 在 Windows 使用 `shell: true` 并用 `.replaceAll('"', '""')` 包裹参数（这不是 `cmd.exe` 的有效转义，不防 `%VAR%`/`!VAR!`/`&`/`|`），且 `command` 原样传给 `cmd.exe /c`。

## 根因（读码确认）
- Windows 调用 `dsh` shim 时退化为字符串拼接 shell 模式而非直接安全传参。

## 复现
1. 在 Windows 上向 `bootstrap.mjs` 传入含 `&` / `|` / `%VAR%` 的 `--dsh`、`--home` 或 `--workspace` 路径。

## 修复方案（候选，未选定）
- 方案 A：优先解析真实 `.js` 入口用 `process.execPath` 直接 `execFileSync`（`shell: false`）；若确需走 `.cmd`，对参数严格做 `cmd.exe` 元字符拒收或正确转义（代价：需在 Windows CI/模拟单测验证）。
- 方案 B：至少在 `toolArgs` 前拒收含 `&|<>^%!"` 等危险元字符的路径（代价：拦截极端合法 Windows 目录名）。

## 修好定义
- 值域：`tests/checks/bootstrap-and-release.test.ts` `BUG-951` — 覆盖 `.js` `shell: false`、命令与参数元字符拒收、尾部反斜杠 `C:\dir\\` 转义。
- 表示：同上 `it()`。
- 时序：不适用 + 理由：纯参数构造与拒收。
- 相反证据：合法 `dsh.cmd --profile assistant` 正常返回安全引用参数。
