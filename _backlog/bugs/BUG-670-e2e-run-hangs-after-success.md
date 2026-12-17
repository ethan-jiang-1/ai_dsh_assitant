---
status: 排查中
severity: P2
opened: 2026-12-17
---

# BUG-670：`pnpm e2e` 旅程全绿后进程偶发不退出

> 严重级别：P2（开发/CI 证据工具：成功后偶发挂住会拖到 CI 超时，可手动终止；无数据损坏）｜发现：2026-12-17（复跑 `pnpm e2e` 取证时观察）｜状态：排查中

## 现象与现场证据

- 同一会话内先跑过一次 `pnpm e2e`：双端构建后 J1–J12 全绿、`approvalAsks=0`，命令正常退出。
- 随后为静默运行铁律取证连续复跑两次：
  - 第 1 次执行 `pnpm e2e 2>&1 | tail -18`：超过 420s 未返回，被运行器转后台后仍 running；两次 `job_output` 等待无新输出（输出经 `tail` 缓冲，无法确认当时跑到哪），最终 `job_kill` 终止。
  - 第 2 次执行 `pnpm e2e > runtime/tmp/scratch/quiet-runtime/e2e.log 2>&1`（后台）：日志显示 `node probes/cdp/webui-frozen-journeys.ts` 依次打完 J1–J12，末两行是
    ```
    ..   consoleProblems=0, exceptions=0, failedRequests=0, assistantCalls=7, activeSessions=4, approvalAsks=0
    frozen-cdp-journeys: ALL 12 JOURNEYS GREEN (UI + disk + session ledger)
    ```
    但进程在打印结果后没有退出；等待数分钟日志仍无 `EXIT_CODE:` 行，最终 `job_kill` 终止。
- 该日早前的 `pnpm check` 跑到过一次与本次无关的 client 测试超时；本次 `pnpm e2e` 的断言输出本身是全绿的。

## 根因（假设，待查）

- （假设）`webui-frozen-journeys.ts` 成功路径收尾后仍有未释放的资源（Chrome / CDP WebSocket / 子进程 / prefix proxy / keep-alive / 定时器），使 Node 事件循环无法自然 drain，进程打印 `ALL 12 JOURNEYS GREEN` 后挂住。
- （假设）第 1 次被终止的 run 与第 2 次 run 之间存在未清理的 Chrome / probe 服务残留，触发或放大了挂住；尚未用 `process._getActiveHandles()` / `process.getActiveResourcesInfo()` 或等价手段证实。
- 本次对 `probes/cdp/frozen-journeys-core.ts` 只加同步 JSONL 扫描（无新异步资源）；与本缺陷是否相关仍需对照验证，不能先归因于外部环境。

## 复现

1. 在仓库根（Node 24，`lib/` 与 dev profile 就绪）执行 `pnpm e2e`，或把输出重定向到 `runtime/tmp/scratch/` 下的日志。
2. 等 `node probes/cdp/webui-frozen-journeys.ts` 打印 12 条 `ok [J…]` 与 `ALL 12 JOURNEYS GREEN (UI + disk + session ledger)`。
3. 继续等待：本次连续复跑中，进程没有自行退出，必须手动终止；同一会话早前的一次正常退出。触发是否与连续复跑/上次残留有关尚未定性。

## 修复方案（候选，未选定）

- 方案 A：先打印 `process._getActiveHandles()` / `process.getActiveResourcesInfo()` 或在带 inspector 的跑法下定位残留句柄，修掉具体资源释放（代价：需诊断时间，可能触及 CDP 驱动与 probe 收尾）。
- 方案 B：在 `webui-frozen-journeys.ts` 的 `finally` 里统一关闭/终止 Chrome、WebSocket、子进程与 proxy，并确保所有定时器 `unref()`（代价：需逐一核对收尾路径，避免误杀仍在用的连接）。
- 方案 C：成功打印完报告后显式 `process.exit(0)`（代价：掩盖真实残留，只可作止血；若仍有残留会继续影响后续 run）。
