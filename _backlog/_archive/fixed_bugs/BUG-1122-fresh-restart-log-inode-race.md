---
status: 已修
severity: P2
opened: 2026-12-31
source: runtime
classes: [M7]
---

# BUG-1122：pnpm start --fresh 复用 server.log：旧包装器补写让 grep 判为二进制，URL 抓取失败

> 严重级别：P2｜发现：2026-12-31（runtime）｜状态：已修｜审查：agent — 定向测试 + 换口实测｜去向：none

## 抓法

- 2026-12-31 21:31 CST，用户要求「重新启动一下这个插件」；按 `dev-startup` 在已有健康 dev 实例
  （pid 68380，port 60267）时跑 `pnpm start --fresh`，第一次即被此问题拦下。

## 最早可拦截层

- 层：L3 脚本级 —— `tests/checks/` 目前没有覆盖 `tools/dev/start.sh` 日志复用的测试；可用 stub
  旧 writer 持有日志 fd 后截断来稳定复现（`source: runtime` 不强制填）。

## 现象与现场证据

- 第一次 `pnpm start --fresh` 退出 1。旧实例 68380 被收掉、新候选 43980 起在 62862 之后，preflight
  实际收到的参数是 `Binary file /Users/bowhead/ai_dsh_assitant/runtime/state/start/server.log matches`，
  随后 `TypeError: Invalid URL`（input `/`，base 是上面那串），`✗ preflight 红——不交这个实例`。
  同次 stderr 还有 `▸ 收掉同 home 残留 dev 实例（pid 68380, ports=[60267], locks=0）`。
- 当时 `runtime/state/start/server.log` 为 538 字节，`file` 报 `data`；`od -c` 显示前 393 字节是这次
  新实例的完整正常日志（含 `dsh web: http://127.0.0.1:62862/?token=…`），接着是 NUL 洞，末尾是
  `[ELIFECYCLE] Command failed with exit code 137.`。
- 紧接着（已无活实例）重试 `pnpm start --fresh` 成功（port 62992）；再在活实例上跑一次
  `pnpm start --fresh` 也成功（port 63369，总 45.4s）。两次成功时 `server.log` 为 393 字节 UTF-8
  文本、无 NUL —— 说明是时序相关的偶发，不是每次都炸。
- 22:37 换口（`ASSISTANT_DEV_PORT=0 pnpm start`）停掉 3085 实例时同一模式再犯：`server.log`
  前段是新实例的 `dsh web: http://127.0.0.1:52121/?token=…`，随后 NUL 洞 + 旧 3085 的
  `sh: line 1: … Killed: 9 node tools/dev/dsh.ts --profile dev --port 3085 --no-open` +
  `[ELIFECYCLE] Command failed with exit code 137.`；preflight 未拿到 URL，实例被清账本。

## 根因（读码确认 / 假设）

- 读码确认：`tools/dev/start.sh:178` 用 `: > "$log"` **原地**截断日志，`:180` 把新启动输出重定向到
  同一 inode；`tools/dev/dsh.ts:252` 用 `stdio: 'inherit'`，pnpm 包装器也继承同一个 fd。
  `tools/dev/start.sh:155` 的 `instance --stop-home-holders` 会在 TERM 等 5s 后 SIGKILL
  （`tools/dev/instance.ts:281` 起）；旧 pnpm 包装器在子进程被杀后于继承的 fd 上补写
  `[ELIFECYCLE] … exit code 137.`，此时文件已被新启动截断，它按旧偏移写入，于是留下 NUL 洞。
- 假设（与现场一致）：BSD `grep -Eo`（`tools/dev/start.sh:194`）遇 NUL 把文件判为 binary，改打
  `Binary file … matches` 而不是 URL；`url` 变成这串文字，preflight 的 `new URL()` 才抛 TypeError。
  现场中 URL 抓取失败发生在 preflight 之前，说明 NUL 在 grep 时已经存在。

## 复现

1. 在有一个健康 dev 实例（`runtime/state/start/instance-dev-*.json` 指向的 home 是
   `runtime/harness-home`）时跑 `pnpm start --fresh`。
2. 旧实例停机期间/之后旧 pnpm 包装器补写 `[ELIFECYCLE] … exit code 137.`，`server.log` 出现 NUL，
   preflight 拿到 `Binary file … matches` 而 `TypeError: Invalid URL`。
3. 非必现（见上：2 次成功 1 次失败）；无旧实例时重试即成功。

## 修复方案（候选，未选定）

- 方案 A：启动前 `rm -f "$log"`（或 `mv` 走旧日志）让新日志换新 inode；旧 fd 的迟到写入落到
  被 unlink 的 inode，不再污染新日志。代价：改动小，需加脚本级回归。
- 方案 B：URL 抓取改用 `grep -a` 强制按文本读，或直接从新启动进程的 stdout 取 URL。代价：治标，
  `server.log` 仍是带 NUL 的坏文件。
- 方案 C：等旧实例的 pnpm/launcher 包装器链真正退出后再截断（或不再共享同一个重定向 fd）。
  代价：要可靠识别包装器 pid，停机可能更慢。

## 修好定义

- 值域：每次启动的 `server.log` 是新 inode，旧实例包装器迟到的 `[ELIFECYCLE] … 137.` 写不到
  新日志；URL 抓取不再拿到 `Binary file … matches`。回归：`tests/checks/dev-start-port.test.ts`
  「start.sh starts each boot on a fresh server.log inode (BUG-1122)」。
- 表示：`tools/dev/start.sh` 从 `: > "$log"` 改为 `rm -f "$log"`，由后面的 `> "$log"` 重建。
- 时序：覆盖「旧实例停止 → 新启动已截断日志 → 旧 pnpm 包装器才补写」这个竞态；旧 fd 写的是被
  unlink 的 inode。
- 相反证据：修复前同一路径既有失败（21:31、22:37）也有成功（21:32、21:35），不能拿「重试成功」
  当修好证据；修复后按同一换口路径实测（见下）。
- 升维：M7 的时序类在此没有更高一层共享日志所有者可改（`server.log` 只属 dev 启动脚本，不是
  产品运行时面）；脚本级 inode 分离即该竞态的最高可拦截层，改成随机日志文件名会破坏
  `runtime/state/start/server.log` 的 diagnose 固定路径。

## 修复落地

- `tools/dev/start.sh`：`: > "$log"` → `rm -f "$log"`（注释指回本卡）。
- `tests/checks/dev-start-port.test.ts`：静态钉住 `rm -f "$log"` 且不得回到 `: > "$log"`。
- 复验：定向测试通过；修复后 `ASSISTANT_DEV_PORT=0 pnpm start`（停 3085 起随机口）成功，
  再 `pnpm start` 回到 3085 成功。
