---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-313：`probes/cdp/cdp-driver.mjs` 未建独立进程组强杀遗留 Chrome 子进程、异常退出泄漏目录与进程且无视 `bootTimeoutMs`

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（CDP 探针浏览器启动失败或异常退出后留下孤儿 headless Chrome 与 `chrome-profile` 临时目录，并硬编码固定 10s/20s 轮询忽视入参超时）｜发现：2026-12-04（源码深度审计（`probes/cdp/cdp-driver.mjs`））｜状态：排查中

## 现象与现场证据

1. [cdp-driver.mjs](../../../probes/cdp/cdp-driver.mjs#L59-L107,L202-L242) 以默认选项（无 `detached: true`）`spawn` Chrome，且关闭时只调 `chrome.kill()` 而非按进程组 `-chrome.pid` 收尾（对比同目录 `webui-shots.mjs:283-287` 已记过的教训）。
2. 第 63–169 行启动序列无 `try/catch` 清理，任一步抛错均遗漏运行中的 Chrome 与刚新建的 `profileDir`；第 242 行 `void bootTimeoutMs` 直接弃用传入参数。

## 根因（读码确认）

- 跨工具共用失败清理缺失，参数签名与循环等待未接线。

## 复现

1. 调用 `launchCdpBrowser({ url: 'http://127.0.0.1:1/', bootTimeoutMs: 500 })` 并捕获抛错。
2. 观察调用等待远超 500ms 且异常抛出后 `chrome` 进程与 `runtime/tmp/cdp/chrome-profile/cdp-driver-*` 依然残留。

## 修复方案（候选，未选定）

- **方案 A**：用 `detached: true` 启动并用 `try/catch` 在启动中途任何失败时按 `-pid` 进程组强杀 + 清理 `profileDir`，将两轮轮询上限实际基于 `Date.now() + bootTimeoutMs` 推进。
- **方案 B**：绑定进程 `exit` / `SIGINT` 兜底收尾钩子并在 `close()` 清干净（代价：同 A，简单稳妥）。

## 修好定义

- 按 Slice 1 根因修复基础设施、测试跑器、Eval、门禁、探针或发包链路，补齐互补反例并经 checks 门禁套验证通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 1）
- 关联验证套件：[tests/checks/](../../../tests/checks/README.md) · [checks/gates/](../../../checks/gates/shared.mjs) · [checks/test/run.mjs](../../../checks/test/run.mjs) · [checks/eval/](../../../checks/eval/lib/harness-adapter.mjs)
- 验证结果：`pnpm test:checks` + `pnpm probe:gates` + `pnpm pack-parity` + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke`；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
