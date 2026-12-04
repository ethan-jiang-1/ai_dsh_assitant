---
status: 已修
severity: P0
opened: 2026-12-04
---

# BUG-267：`probes/cdp/probe-service.mjs` 对空 PID 文件传入 `kill(0, SIGTERM)` 误杀自身进程组且与 `webui-frozen-journeys` 文件名不匹配

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P0（0 字节 PID 文件经 `Number("")` 得 `0`，触发 POSIX 杀死整个调用者进程组，且 `webui-frozen-journeys.mjs` 传入的清理名与写入名不一致）｜发现：2026-12-04（源码深度审计（`probes/cdp/probe-service.mjs`、`webui-frozen-journeys.mjs`））｜状态：排查中

## 现象与现场证据

1. [probe-service.mjs](../../../probes/cdp/probe-service.mjs#L28-L37) `stopStaleProbeServices` 对读取内容仅判断 `Number.isInteger(stale)`，`Number("") === 0`（以及 `"-1"`）均为整数，`process.kill(0, 'SIGTERM')` 直接向调用者所属整个进程组发终止信号。
2. [webui-frozen-journeys.mjs](../../../probes/cdp/webui-frozen-journeys.mjs#L167-L180) 清理 `cdp-frozen-journeys.pid`，但第 180 行 `startProbeService` 传 `pidName: 'cdp-frozen-journeys'` 写出的文件名无 `.pid` 后缀；且第 98–101 行未做行缓冲若输出跨 chunk 会漏抓 URL。

## 根因（读码确认）

- `BUG-173` 在 `bootstrap.mjs` 补了 `stale > 0` 守卫，但探针目录独立拷贝的 `stopStaleProbeServices` 遗漏了相同防护与文件名约定。

## 复现

1. 在 `<probeHome>` 下创建 0 字节 `.cabinet-probe-service.pid` 后调用 `stopStaleProbeServices(probeHome)`。
2. 观察当前 Node 进程及所在进程组立即收到 `SIGTERM` 退出。

## 修复方案（候选，未选定）

- **方案 A**：校验 `Number.isInteger(stale) && stale > 0` 并核对进程命令行（复用类似 `pidAlive`），统一 `.pid` 命名并对 stdout 做行缓冲拼接（代价：~15 行脚本改动）。
- **方案 B**：将探针 PID 生命周期收归 `tools/dev/instance.mjs` 复用单套逻辑（代价：增加跨目录依赖）。

## 修好定义

- 按 Slice 1 根因修复基础设施、测试跑器、Eval、门禁、探针或发包链路，补齐互补反例并经 checks 门禁套验证通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 1）
- 关联验证套件：[tests/checks/](../../../tests/checks/README.md) · [checks/gates/](../../../checks/gates/shared.mjs) · [checks/test/run.mjs](../../../checks/test/run.mjs) · [checks/eval/](../../../checks/eval/lib/harness-adapter.mjs)
- 验证结果：`pnpm test:checks` + `pnpm probe:gates` + `pnpm pack-parity` + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke`；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
