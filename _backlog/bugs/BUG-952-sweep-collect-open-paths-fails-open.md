---
status: 排查中
severity: P1
opened: 2026-12-23
source: toolchain
---

# BUG-952：sweep.ts collectOpenPaths 在 lsof 超缓冲/信号终止/status > 1 且空 stderr 时 fail-open 返回空列表

> 严重级别：P1（破坏性删除风险 / fail-open）｜发现：2026-12-23（Round-6 对抗审计 · toolchain）｜状态：排查中

## 抓法
读码审计 `tools/maintenance/sweep.ts:53-70`。

## 现象与现场证据
- 源码 `sweep.ts:53-70` 捕获 `execFileSync('lsof', ...)` 异常时，仅在 `error.code === 'ENOENT'` 或 `stderr !== ''` 时抛错。
- 当 `lsof` 触发 `ERR_CHILD_PROCESS_STDIO_MAXBUFFER`、被信号终止（`status === null`）或 `status > 1` 且 `stderr === ''` 时，静默返回 `[]` 或截断输出。
- `pnpm sweep --apply` 因此丧失打开句柄保护，可能误删活跃运行态临时目录。

## 根因（读码确认）
- 未按 `lsof` 契约显式区分合法空结果（`status === 1` 且无 `signal`/`code`）与失败异常。

## 复现
1. 在单测中 stub `lsof` 以 `ERR_CHILD_PROCESS_STDIO_MAXBUFFER` 或 `status: 2, stderr: ""` 退出，确认 `collectOpenPaths` 未抛错并返回空/残缺数组。

## 修复方案（候选，未选定）
- 方案 A：仅在 `status === 0` 或（`status === 1 && error.signal == null && error.code == null`）时放行，其余异常一律 fail-closed 抛错（代价：极小，补负例单测）。
- 方案 B：改用逐子目录流式 `spawn` 避免 `maxBuffer`（代价：实现较重，仍需修 `status` 判定）。
