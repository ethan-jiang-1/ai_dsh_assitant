---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-321：`install-hooks.mjs` 监听不存在的 `tools/release/bootstrap.mjs` 路径，致改动真安装器 `packages/dsh-smart-assistant/bootstrap.mjs` 时跳过发包门禁

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P2（防漂移 pre-push 勾子路径表指向历史错误路径，与仓库实际独立安装脚本路径脱节；同期发布脚本亦存在失败时 `readFileSync(distDir)` 崩 `EISDIR` 与临时目录泄漏）｜发现：2026-12-04（源码深度审计（`tools/maintenance/install-hooks.mjs`、`export-dist.mjs`、`install-parity.mjs`、`compat-matrix.mjs`））｜状态：排查中

## 现象与现场证据

1. [install-hooks.mjs](../../../tools/maintenance/install-hooks.mjs#L48) 写 `p === 'tools/release/bootstrap.mjs'`，而真实文件位于 `packages/dsh-smart-assistant/bootstrap.mjs`。
2. [export-dist.mjs](../../../tools/release/export-dist.mjs#L50-L55) 在 `pnpm pack` 失败输出空 stdout 时 `tarball` 拼接成目录导致 `readFileSync` 抛未捕获 `EISDIR`；[install-parity.mjs](../../../checks/release/install-parity.mjs#L165-L173) 通过时不清理 `home`；[compat-matrix.mjs](../../../checks/release/compat-matrix.mjs#L62-L63) 把包打进共享 `root` 引发残留与并发碰撞。

## 根因（读码确认）

- 安装器迁移至随包根目录及多版发包脚本重构后，路径列表与收尾清理未统一核对。

## 复现

1. 调用 `classifyChangedSurfaces(['packages/dsh-smart-assistant/bootstrap.mjs'])` -> 返回空 `[]`。
2. 跑 `pnpm install-parity`（不带 `--keep`）通过后检查 `runtime/tmp/release/install-parity/` 仍残余完整目录。

## 修复方案（候选，未选定）

- **方案 A**：将 `install-hooks.mjs` 修正为 `packages/dsh-smart-assistant/bootstrap.mjs`（并可加 Gate 检查路径表文件真实存在）；修复 `export-dist.mjs` `packed.status !== 0` 先报错退、`install-parity.mjs` 成功删临时目录、`compat-matrix.mjs` 打进独占 `home`。
- **方案 B**：保持按变更面提示规则不变，仅修正路径匹配与临时目录收尾（代价：最小变更零破坏）。

## 修好定义

- 按 Slice 1 根因修复基础设施、测试跑器、Eval、门禁、探针或发包链路，补齐互补反例并经 checks 门禁套验证通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 1）
- 关联验证套件：[tests/checks/](../../../tests/checks/README.md) · [checks/gates/](../../../checks/gates/shared.mjs) · [checks/test/run.mjs](../../../checks/test/run.mjs) · [checks/eval/](../../../checks/eval/lib/harness-adapter.mjs)
- 验证结果：`pnpm test:checks` + `pnpm probe:gates` + `pnpm pack-parity` + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke`；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
