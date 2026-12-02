---
status: 排查中
severity: P2
opened: 2026-12-02
---

# BUG-173：`bootstrap.mjs` 遇 0 字节损坏 `bootstrap.pid` 因 `process.kill(0, 0)` 误判存活，陷入启动与 `--stop` 死锁

> 严重级别：P2（发行安装器故障恢复死锁与启动超时进程/PID 泄漏）｜发现：2026-12-02（RE-03 探索式测试 E5 实跑探针确认）｜状态：排查中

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

## 修复方案（候选，未选定）

- **方案 A（推荐）**：在 [bootstrap.mjs:567](../../packages/dsh-smart-assistant/bootstrap.mjs#L567) 增加 `if (Number.isInteger(old) && old > 0)` 保护（非法/0 字节 pid 视作陈旧文件自动清理）；`stopInstance()` 遇空/非法 pid 文件时告警并删除自愈；启动提前退出与 90s 超时分支补齐 `rmSync(pidFile, { force: true })` 及超时 `terminateTree(child.pid)`。代价：改动极小且彻底根治死锁与孤儿泄漏。
- **方案 B（仅修启动校验 + 原子写 pid 文件）**：启动前校验 `old > 0` 并用 tmp+rename 原子写 `bootstrap.pid`，保留 `--stop` 对损坏文件报错。缺点：外部因素留下空 pid 文件时 `--stop` 仍无法自愈。
