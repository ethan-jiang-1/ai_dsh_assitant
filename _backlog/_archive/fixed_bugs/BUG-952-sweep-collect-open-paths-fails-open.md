---
status: 已修
severity: P1
opened: 2026-12-23
source: toolchain
---

# BUG-952：sweep.ts collectOpenPaths 在 lsof 超缓冲/信号终止/status > 1 且空 stderr 时 fail-open 返回空列表

> 严重级别：P1（破坏性删除风险 / fail-open）｜发现：2026-12-23（Round-6 对抗审计 · toolchain）｜状态：已修 ｜ 审查：agent — S8 4-shot 独立对抗复核抓出 P1-1..P1-6 与 P2-7..P2-10（env.sh 无 PATH node 自举、package.json preinstall 同步完整 range、satisfiesNodeRange 锚定/拒空分支/拒预发布、buildWindowsSpawnSpec 尾部反斜杠转义与原子 patch 写、dev-credentials.ts resolve() 去尾斜杠、handoff-scan.ts 取消 NUL 跳过并补齐 .map/.svg/.xml/.patch/.npmrc/.env.*、e2e-world.ts 悬空子软链追踪、tool-catalog.ts 补入 dsh-plan-mode 并迁入 HEADLESS_CODING_ROWS 纯核 SSOT 兼容 Node 24 strip-only）均已当场修齐 ｜ 去向：none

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

## 修好定义
- 值域：`tests/checks/sweep.test.ts` `BUG-952` — 覆盖 `status:1` 空 stderr 放行、`status:1` 有 stderr 抛错、maxBuffer/SIGTERM/status:2/ENOENT 均抛错及 `status:0` 去重。
- 表示：同上 `it()`。
- 时序：不适用 + 理由：单次同步调用退出码契约。
- 相反证据：macOS 真实 `lsof` 空结果路径与既有 sweep 用例全绿。
