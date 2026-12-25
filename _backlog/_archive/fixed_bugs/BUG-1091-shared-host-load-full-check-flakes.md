---
status: 已修
severity: P2
opened: 2026-12-25
source: gate
classes: [M12]
---

# BUG-1091：共享主机重负载下全量 check 每次 1–2 例不同测试 flake，单文件重跑均绿

> 严重级别：P2（测试 flake，非产品缺陷）｜发现：2026-12-25（gate）｜状态：已修 ｜ 审查：agent — 有界等待可观察结果，断言未放宽 ｜ 去向：none

## 抓法

修完 BUG-1087–1090 后跑 `pnpm check` 全量两次：

- 第 1 次（13m06s，1610/1612）：`tests/host/real-loop-replay-and-chaos.spec.ts` 的 exhausted-retry 用例 `expected failServer.requests to have length 2, got 1`；同时 `tests/checks/eval-harness.test.ts` 因 eval pin 过期失败（已刷新 pin）。chaos 单文件重跑 **16/16 通过（39.2s）**。
- 第 2 次（28m49s，1611/1612）：`tests/host/cabinet-real-controller-seams.spec.ts` 的 confidential-seat `session_recall` 用例 `expected 'Error: session-search persistence obs…' to contain 'COBALT_SECRET_LEDGER_9481'`。单文件重跑 **3/3 通过（54.4s）**。

## 最早可拦截层

测试稳健性 / 共享主机预算层（不是产品缺陷）。两次都只是全量并发下的时序窗口；单文件重跑即绿。

## 现象与现场证据

- 第 2 次全量：`transform 185.46s`、`import 901.04s`、`tests 1952.01s`、总 1544.79s（对比第 1 次 744.70s）——共享主机重负载。
- 第 1 次 chaos 失败：`tests/host/real-loop-replay-and-chaos.spec.ts:378`；第 2 次 controller-seams 失败：`tests/host/cabinet-real-controller-seams.spec.ts:276`。
- 两次单文件重跑全绿（上面）。
- 环境里同时有多个 `vitest-vscode` 进程。

## 根因（假设）

- 共享主机重负载下：mock LLM server 的重试延迟窗口、真实 SQLite sessionQuery 的写入/查询时序被拉长，`whenIdle()`/一次性断言先于结果落地 → 不同用例各 flake 一次。
- 不是本次改动引起（两用例与 1087–1090 改动无交集）；单文件重跑均绿。

## 复现

1. 在共享主机重负载下跑 `pnpm check`（全量）。
2. 观察某一两个用例偶发失败；单文件重跑绿。

## 修复方案（候选，未选定）

- 方案 A：给这两处加有界等待（如 chaos 等 `requests.length === 2`；controller-seams 等 sessionQuery 就绪）而不是一次性断言。
- 方案 B：全量跑时降低 worker 数 / 把重 SQLite 用例串行化。
- 方案 C：认定为环境负载 flake，记录观察；不在本轮修。

## 修好定义

- 值域：chaos exhausted-retry 用例在 whenIdle 后最多等 5s 让 `failServer.requests.length === 2` 落地；controller-seams 的 owner recall 在 10s 内最多 50 次（200ms 间隔）重试直到 `allowedText.includes(secretToken)`；仍不满足则断言失败。
- 表示：等待的是可观察结果（requests 数量 / recall 文本含 token），不是固定 sleep 或放宽断言。
- 时序：whenIdle 可能早于 retry 请求落地；SQLite persistence observation 可能在重负载下失败一次 → 有界等待 / 重试。
- 相反证据：两次全量 check 的单次失败、单文件重跑全绿；原断言是一次性的 `toHaveLength(2)` 与 `toContain(secretToken)`。
- 升维：测试稳健性 / 共享主机预算层；不改产品代码、不新增门禁。
- L1重构：把两处一次性时序断言改成有界等待 / 重试（可观察结果收敛），不是加 sleep 或 retry 掩盖逻辑失败。

## 修复落地证据

- 修复：chaos exhausted-retry 用例 whenIdle 后加 5s 有界等待直到 `failServer.requests.length === 2`；controller-seams owner recall 加 10s 有界重试（最多 50 次 / 200ms）直到 recall 文本含 `COBALT_SECRET_LEDGER_9481`。
- 绿：两文件合跑 19/19 passed（42.9s；chaos 25.7s、controller-seams 4.1s）。
- 审查：agent — 有界等待可观察结果，断言未放宽。
