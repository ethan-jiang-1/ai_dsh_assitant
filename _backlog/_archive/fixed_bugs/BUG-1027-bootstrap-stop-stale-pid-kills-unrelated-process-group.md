---
status: 已修
severity: P1
opened: 2026-12-25
source: audit
classes: [M9]
---

# BUG-1027：bootstrap `--stop` 只信 pid 文件、不校验进程身份——重启后 PID 复用会 SIGTERM 无关进程组

> 严重级别：P1（`--stop` 读 `<home>/bootstrap.pid` 后直接 `process.kill(-pid, SIGTERM)`；崩溃/重启后 PID 被无关进程复用会杀掉整个无关进程组，启动时的「已有实例」判断同样误判）｜发现：2026-12-25（Round-8 对抗审计 · lead）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
建一个临时 home，把 `bootstrap.pid` 写成一条 detached `sleep 120`（进程组组长）的 PID，再跑 `node packages/dsh-smart-assistant/bootstrap.mjs --stop --home <tmp>`，看它是否杀掉了该无关进程。

## 现象与现场证据
```
$ node -e 'const {spawn}=require("node:child_process");const fs=require("node:fs");const h=process.argv[1];const c=spawn("sleep",["120"],{detached:true,stdio:"ignore"});c.unref();fs.writeFileSync(h+"/bootstrap.pid",String(c.pid)+"\n");...'
spawned pid 37786
$ kill -0 37786 && echo alive-before
alive-before
$ node packages/dsh-smart-assistant/bootstrap.mjs --stop --home "$H"
bootstrap: stopped process group 37786
exit=0
$ kill -0 37786 2>/dev/null && echo alive-after || echo dead-after
dead-after
```

`bootstrap.json` 里其实写了 `pid` / `url` / `startedAt`（`bootstrap.mjs:880-881`），但 `stopInstance` 从不读 `stateFile`，也没有任何启动时间/命令行/随机 token 的身份校验。

## 根因（读码确认）
`packages/dsh-smart-assistant/bootstrap.mjs:627-680` 的 `processAlive`/`stopInstance` 只做 `recordedPid(pidFile)` → `terminateTree(pid)`；`terminateTree` 先 `process.kill(-pid, 'SIGTERM')` 再 fallback `process.kill(pid, 'SIGTERM')`。PID 文件没有进程身份绑定。启动时的「another instance is already recorded at pidFile」分支（:820-832）同样只 `process.kill(old, 0)`。

## 复现
1. 建临时 home 目录（如 `mktemp -d`）。
2. `node -e` 起一个 detached `sleep 120`，把它的 PID 写进 `<home>/bootstrap.pid`。
3. `node packages/dsh-smart-assistant/bootstrap.mjs --stop --home <home>` → 输出 `stopped process group <pid>`、exit 0，`kill -0 <pid>` 已不存在。
4. 同理，若该 PID 是活着的无关进程，下一次 bootstrap 启动会报「another instance is already recorded」并拒绝启动。

## 修复方案（候选，未选定）
- 方案 A（推荐）：在 `bootstrap.json` 里记录可校验的进程身份（进程启动时间/命令行哈希/随机 token 通过环境变量传给子进程），`stopInstance` 与启动前的「已有实例」判断先核对身份，不符就把 pid 文件当 stale、不 kill。代价：中，需跨平台读取启动时间（macOS/Linux `/proc`、`ps`；Windows 用 `wmic`/PowerShell 或任务对象）。
- 方案 B：改用子进程句柄 + `stateFile` 的 `startedAt` 与 `process.uptime()` 推算启动时刻，允许一定误差后判定是否同一实例。代价：中，跨平台精度/休眠漂移需处理。
- 方案 C：不自动 kill 未知 PID：`--stop` 只删除 pid/state 并打印「请人工确认」，另提供 `--stop --force` 才杀。代价：最保守，但破坏现有 `--stop` 体验。

## 修好定义
- 值域：只有 pid 无 token 的旧 `bootstrap.pid` / `bootstrap.json` token 不匹配 → `--stop` 不发信号、只清 pid/state；身份匹配（环境 token 或打开 bootstrap.log 的句柄）→ 正常停止；`--force` 才强制。`tests/checks/bootstrap-process-identity.test.ts` 的「refuses to signal a live unrelated pid recorded only in a legacy bootstrap.pid」「... token does not match」「stops the recorded instance ...」「--force is the explicit escape hatch ...」覆盖。
- 表示：每次启动 `randomBytes(16)` 生成 `instanceToken` 写入 `bootstrap.json` 并注入 `DSH_BOOTSTRAP_INSTANCE_TOKEN`；`--stop`/启动判断先验证身份（`/proc` 或 `ps eww`，回退 `lsof` 打开 log），不匹配视为 stale。
- 时序：崩溃/重启后 PID 被别的进程复用不会 SIGTERM 它；只有本实例 token/句柄匹配才发信号。
- 相反证据：旧 `--stop` 只读 pid 文件直接 kill；无测试要求旧 pid 文件必须可杀。
- 升维：进程身份不是 PID 本身能证明的，必须带 per-launch token/启动身份。
- L1重构：`bootstrap` 统一 `instanceToken` 身份 + `--stop --force` 显式逃生口，`stopInstance`/启动前检查共用。
