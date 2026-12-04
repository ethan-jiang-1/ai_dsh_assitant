---
status: 已修
severity: P0
opened: 2026-12-04
---

# BUG-266：`tools/dev/instance.mjs --print-pid` 未复用 `pidAlive` 归属校验，OS 回收旧 PID 后 `start.sh --fresh` 盲杀无关进程

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P0（`instance --print-pid` 直接吐出账本残留 `pid`，即使进程已被系统回收给无关程序，`start.sh` 仍在 5 秒后发送 `SIGKILL`（含 `pid=0` 风险））｜发现：2026-12-04（源码深度审计（`tools/dev/instance.mjs`、`tools/dev/start.sh`））｜状态：排查中

## 现象与现场证据

1. [instance.mjs](../../../tools/dev/instance.mjs#L185-L188) `--print-pid` 分支直接 `console.log(String(entry.pid))`，未调用第 93–106 行专为修复 `BUG-156` 加入的 `pidAlive(entry.pid)` 进程命令行归属校验。
2. [start.sh](../../../tools/dev/start.sh#L108-L119) 先用 `old_pid=$(instance --print-pid ...)` 缓存 PID，随后即使用 `instance --stop` 正确拒杀并删账本，脚本仍在 `kill -0 "$old_pid"` 循环 5 秒后执行 `kill -KILL -- "-$old_pid" || kill -KILL "$old_pid"`。

## 根因（读码确认）

- `BUG-156` 修复仅覆盖了 `instance --check` 与 `--stop`，遗漏 `--print-pid` 以及 `start.sh` 中的二次兜底 `SIGKILL` 路径。

## 复现

1. 将 `runtime/state/start/instance-dev-*.json` 的 `pid` 改为一个无关长驻进程（如后台 `sleep 60`）。
2. 运行 `pnpm start --fresh`，观察 5 秒等待后该无关进程被 `SIGKILL` 强杀。

## 修复方案（候选，未选定）

- **方案 A**：在 `--print-pid` 中先校验 `entry.pid > 0 && pidAlive(entry.pid)`，否则退出码 1 不打印；同时在 `start.sh` 的强杀兜底前复验进程归属（代价：增加一次轻量 `ps` 检查）。
- **方案 B**：将强制收尾逻辑全部收口到 `instance.mjs --stop --force`，移除 `start.sh` 裸 `kill -KILL` 分支（代价：需同步 `tests/host/dev-instance-registry.spec.ts`）。

## 修好定义

- 按 Slice 1 根因修复基础设施、测试跑器、Eval、门禁、探针或发包链路，补齐互补反例并经 checks 门禁套验证通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 1）
- 关联验证套件：[tests/checks/](../../../tests/checks/README.md) · [checks/gates/](../../../checks/gates/shared.mjs) · [checks/test/run.mjs](../../../checks/test/run.mjs) · [checks/eval/](../../../checks/eval/lib/harness-adapter.mjs)
- 验证结果：`pnpm test:checks` + `pnpm probe:gates` + `pnpm pack-parity` + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke`；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
