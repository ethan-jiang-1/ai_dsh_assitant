---
status: 已修
severity: P2
opened: 2026-12-02
---

# BUG-173：`bootstrap.mjs` 遇 0 字节损坏 `bootstrap.pid` 因 `process.kill(0, 0)` 误判存活，陷入启动与 `--stop` 死锁

> 严重级别：P2（发行安装器故障恢复死锁与启动超时进程/PID 泄漏）｜发现：2026-12-02（RE-03 探索式测试 E5 实跑探针确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
当发行安装器 `packages/dsh-smart-assistant/bootstrap.mjs` 在异常断电或写入中断后留下 0 字节（或 `"0"`）的 `bootstrap.pid` 时，用户启动会被拒并提示先跑 `--stop`，按提示跑 `--stop` 又因非法 pid 文件被拒，陷入必须手工删文件的死锁；同时启动超时或提前退出分支也会遗留孤儿 `bootstrap.pid` 或卡死子进程。

## 现象与现场证据

运行 `node runtime/tmp/explore/e5-dirty-home-ops/probe5-bootstrap-and-audit.mjs`（隔离 home 写入 0 字节 `bootstrap.pid`）实测输出：

1. 启动 `bootstrap.mjs --package ... --home <home> --dsh <stub>` → `status: 1`，stderr：`bootstrap: another instance is already recorded at .../bootstrap.pid; run --stop first`；
2. 按提示执行 `bootstrap.mjs --package ... --home <home> --stop` → `status: 1`，stderr：`bootstrap: invalid pid file .../bootstrap.pid`。

## 根因（读码确认）

1. [bootstrap.mjs:566-573](../../packages/dsh-smart-assistant/bootstrap.mjs#L566-L573)：读取 `const old = Number(readFileSync(pidFile, 'utf8').trim())` 后未校验 `Number.isInteger(old) && old > 0`；空文件使 `Number('') === 0`，POSIX 下 `process.kill(0, 0)` 向自身进程组发信号必成功，触发误报已有运行实例；
2. 而 [bootstrap.mjs:402-403](../../packages/dsh-smart-assistant/bootstrap.mjs#L402-L403) 的 `stopInstance()` 拒绝 `pid <= 0`，导致 `--stop` 也无法清理该文件；
3. 同文件 [bootstrap.mjs:602-611](../../packages/dsh-smart-assistant/bootstrap.mjs#L602-L611) 在进程提前退出与 90s 超时分支均未清理刚写入的 `pidFile`（超时分支也未终止卡死子进程）。

## 复现

1. 在仓库根目录执行 `node runtime/tmp/explore/e5-dirty-home-ops/probe5-bootstrap-and-audit.mjs`。
2. 观察 5A.1 报 `another instance is already recorded ...; run --stop first`（exit 1），5A.2 按提示运行 `--stop` 报 `invalid pid file`（exit 1）。

## 修复方案（选定）

- **方案 A（推荐）**：在 [bootstrap.mjs:567](../../packages/dsh-smart-assistant/bootstrap.mjs#L567) 增加 `if (Number.isInteger(old) && old > 0)` 保护（非法/0 字节 pid 视作陈旧文件自动清理）；`stopInstance()` 遇空/非法 pid 文件时告警并删除自愈；启动提前退出与 90s 超时分支补齐 `rmSync(pidFile, { force: true })` 及超时 `terminateTree(child.pid)`。代价：改动极小且彻底根治死锁与孤儿泄漏。
- **方案 B（仅修启动校验 + 原子写 pid 文件）**：启动前校验 `old > 0` 并用 tmp+rename 原子写 `bootstrap.pid`，保留 `--stop` 对损坏文件报错。缺点：外部因素留下空 pid 文件时 `--stop` 仍无法自愈。

## 修好定义

1. 空的/非整数 pid 文件不再被当成 pid 0：启动时按陈旧文件清理，`.cabinet-desk` 之类的死锁解除。
2. `--stop` 能清掉非法 pid 文件（删除并报「removed invalid pid file」），不再因 `pid <= 0` 拒绝。
3. 子进程提前退出或 90s 超时的失败分支都会删除刚写的 pid 文件；超时还会终止卡死子进程。
4. 测试：`recordedPid('') / '0' / '-7' / 'abc'` 均为 `undefined`，`'1234'` 为 1234。

## 验收证据

- 代码：`bootstrap.mjs` 新增 `recordedPid()`（仅正整数有效），启动检查与 `--stop` 共用；`--stop` 对非法文件改为删除并返回；提前退出与超时分支清理 pid 文件，超时分支先 SIGTERM 子进程组。
- 单测：`tests/checks/bootstrap-and-release.test.mjs` 的 `recordedPid` 六组输入断言。
