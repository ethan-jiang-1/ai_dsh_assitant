---
status: 已修
severity: P2
opened: 2026-12-17
---

# BUG-670：`pnpm e2e` 旅程全绿后进程偶发不退出

> 严重级别：P2（开发/CI 证据工具：成功后偶发挂住会拖到 CI 超时，可手动终止；无数据损坏）｜发现：2026-12-17（复跑 `pnpm e2e` 与 `node probes/cdp/webui-frozen-journeys.ts` 取证时观察）｜状态：已修 ｜ 审查：agent — 修复后连续 2 次 `node probes/cdp/webui-frozen-journeys.ts` 均自行 exit 0、12/12 绿（`approvalAsks=0`）；`pnpm typecheck` 5/5、`pnpm exec oxlint --type-aware --disable-nested-config --deny-warnings probes/cdp/webui-frozen-journeys.ts` 0 error；`pnpm verify` Gate 13/15/16 ok（Gate 11 为既有 `_dist` 手册 provenance 红） ｜ 去向：none（缺陷 why 住本卡；显式退出看门狗、teardown 与 SIGKILL 兜底锁行为，无需另立 Note）

## 现象与现场证据

- 同一会话内先跑过一次 `pnpm e2e`：双端构建后 J1–J12 全绿、`approvalAsks=0`，命令正常退出。
- 随后连续复跑：
  - 第 1 次 `pnpm e2e 2>&1 | tail -18`：超过 420s 未返回，转后台后仍 running；输出被 `tail` 缓冲，无法确认当时跑到哪；`job_kill` 终止。
  - 第 2 次 `pnpm e2e > runtime/tmp/scratch/quiet-runtime/e2e.log 2>&1`（后台）：日志显示逐条 J1–J12 全绿、`.. consoleProblems=0, exceptions=0, failedRequests=0, assistantCalls=7, activeSessions=4, approvalAsks=0`、`frozen-cdp-journeys: ALL 12 JOURNEYS GREEN (UI + disk + session ledger)`；进程打印后没有退出，数分钟仍无 `EXIT_CODE:` 行，`job_kill` 终止。
  - 第 3 次 `node probes/cdp/webui-frozen-journeys.ts --keep-tmp`（后台）：结果同上，且 finally 打印了 `probeHome retained for inspection: …`（说明 try/finally 已走完），进程仍不退出。读取 retained home 的 `cdp-frozen-journeys.pid`（48050）后 `kill -0 48050` 输出 `pid 48050 gone`：DSH 服务已退出。随后 `pgrep -fl "Google Chrome"` 未发现 probe 残留进程。
  - 之后连续 8 次复跑（3 次 direct + 4 次循环 + 1 次 `pnpm e2e`；期间临时加过 `CABINET_JOURNEY_DEBUG_HANDLES=1` 的 unref'd 4s 资源打印）均正常退出，未再复现；诊断行没有机会打印，故残留句柄未能点名；临时诊断代码已在修复前移除。

## 根因（读码确认 / 假设）

- **已确认（退出机制层面）**：结果与 finally 都走完后进程仍不退出，而探测服务 PID 已不存在 → 残余的是脚本清理之外的异步句柄。旧实现既不显式退出，也不注册 `registerProbeTeardown`；同目录 `webui-ux-walk.ts`（末尾 `process.exit(report.ok ? 0 : 1)`、注册 teardown）与 `webui-shots.ts`（末尾 `process.exit(...)`）都显式退出，只有 `webui-frozen-journeys.ts` 依赖事件循环自然排空。
- **同源清理缺口（读码确认）**：成功路径只 `SIGTERM` 后 `await delay(400)` 就把 `booted = undefined`，未确认服务是否已退出；`finally` 只在 `booted` 仍被引用时才 `SIGKILL`，若服务退出慢于 400ms 就不会再被强制收割。该次复现中服务已退出（PID gone），所以它不是本次挂住的主因，但属于同一收尾窗口，一并补上。
- **未确认（假设）**：具体残留句柄未点名；按代码最可能来自 Chrome/CDP/undici 的长连接或子进程管道（例如 Chrome helper 持有 stderr pipe / CDP WebSocket 关闭后尚未回收）。未对该假设下结论；若再复发，用 `process.getActiveResourcesInfo()` 或等价手段取证。

## 复现

1. 在仓库根（Node 24，`lib/` 与 dev profile 就绪）运行 `pnpm e2e`（或直接 `node probes/cdp/webui-frozen-journeys.ts`）。
2. 等 J1–J12 全绿并打印 `ALL 12 JOURNEYS GREEN`。
3. 观察进程：本次连续复跑中出现过打印结果后长时间不退出（一次保留 `--keep-tmp` 现场时 finally 已走完）；现象间歇出现，后续 8 次复跑未再出现。

## 修复方案（已选 C：显式退出看门狗 + 收尾加固）

- **方案 A（定位并释放具体残留句柄）**：用 `process._getActiveHandles()` / `process.getActiveResourcesInfo()` 定位后逐项释放（代价：需稳定复现；本轮未做到）。
- **方案 B（收尾加固）**：`registerProbeTeardown` 覆盖 `SIGINT`/`SIGTERM`/`exit` 清理；成功路径在 `SIGTERM` 后 400ms 仍存活则 `SIGKILL`（代价：只解决服务子进程，不能保证第三方句柄不挂住主进程）。
- **方案 C（选定，显式退出看门狗）**：顶层 `finally` 完成后注册一个 unref 的 3s 看门狗，若事件循环仍被残留句柄保持存活，就以当前判定退出码 `process.exit(...)`；无残留时事件循环自然排空、进程立即退出，因此不额外拖延正常路径。配合 B 的 teardown 与 SIGKILL 兜底。代价：残留句柄仍可能存在（被掩盖），复发时需回到方案 A 取证；好处是 CLI 退出与测试结论不受其影响，且与同目录探针的显式退出模式一致。

## 修好定义

1. 结果打印与清理结束后，若仍有残留句柄，进程在 3s 内自行退出（无须外部 kill），退出码保持判定结果（成功 0 / 失败 1）；无残留时维持立即自然退出。
2. `SIGINT` / `SIGTERM` / 退出路径会清理浏览器、探针服务与 pid 文件；成功路径 `SIGTERM` 后 400ms 服务仍存活则 `SIGKILL`。
3. 连续 2 次 `node probes/cdp/webui-frozen-journeys.ts` 均 12/12 绿且自行 exit 0；lint/typecheck 绿；`pnpm verify` 不因本修复引入新红。

## 修复落地（2026-12-17）

- `probes/cdp/webui-frozen-journeys.ts`：服务启动后注册 `registerProbeTeardown`；成功路径 `SIGTERM` 后 `delay(400)`，检查 `exitCode`/`signalCode`，仍存活则 `SIGKILL`；顶层 `finally` 后注册 unref 的 3s 退出看门狗（恢复当前判定退出码）；移除临时 `CABINET_JOURNEY_DEBUG_HANDLES` 诊断代码。
- 验证：修复后连续 2 次 `node probes/cdp/webui-frozen-journeys.ts` 均自行退出（exit 0），每次 `J1–J12` 全绿、`approvalAsks=0`；`pnpm typecheck` 5/5；`pnpm exec oxlint --type-aware --disable-nested-config --deny-warnings probes/cdp/webui-frozen-journeys.ts` 0 error。
