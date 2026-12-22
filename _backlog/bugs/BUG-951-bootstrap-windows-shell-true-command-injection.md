---
status: 排查中
severity: P1
opened: 2026-12-23
source: toolchain
---

# BUG-951：bootstrap.mjs Windows 下 shell: true + 无效 "" 转义与未转义 command 导致命令注入

> 严重级别：P1（命令注入 / 发布安装器缺陷）｜发现：2026-12-23（Round-6 对抗审计 · toolchain）｜状态：排查中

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
