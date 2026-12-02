---
status: 已修
severity: P1
opened: 2026-12-02
---

# BUG-156：`tools/dev/start.sh` 与 `instance.mjs` 复用账本无视 `ASSISTANT_DSH_HOME` / 附加 `--patch`、硬编码 `--profile dev`，且未校验 PID 归属即强杀无关进程组

> 严重级别：P1（打破双 home 隔离硬规则、跨 home 串台交接及 PID 复用误杀无关进程风险）｜发现：2026-12-02（RE-03 探索式测试 E5 实跑探针确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
根 `AGENTS.md` 硬规则 #2 承诺通过 `ASSISTANT_DSH_HOME` 提供隔离出口，[dev-startup](../../.agents/skills/dev-startup/SKILL.md) 承诺带 `--patch` 等转发参数跳过复用、实例账本仅复用健康匹配的同环境实例。实测表明 `tools/dev/instance.mjs` 与 `tools/dev/start.sh` 共享全局单一账本且硬编码 `runtime/harness-home` 与 `--profile dev`，造成隔离 home 串台、实验 patch 污染默认复用槽以及未校验进程归属直接强杀无关进程。

## 现象与现场证据

运行 `node runtime/tmp/explore/e5-dirty-home-ops/probe2-dev-launcher-instance.mjs`（使用隔离 `fake-repo` 与 `alt-home`，未触碰真实 `runtime/harness-home` 与 `runtime/tmp/start/instance.json`）实测输出：

1. **跨 home 串台 & 漏检隔离 home 变更（Test 2A.1–2A.2）**：在 `fake-repo` 登记默认实例后，更新隔离 `alt-home` 下的 `dev-overlay-dev.yml` 与 `profiles/dev/cordis.patch.yml` mtime 至 `+60s`，再以 `ASSISTANT_DSH_HOME=<altHome>` 执行 `node tools/dev/instance.mjs --check <fakeRepo> dev` → 仍返回 `status: 0` 与默认实例 URL `http://127.0.0.1:45678/?token=abc123`。
2. **`start.sh` 硬编码 `--profile dev` 且不感知 `ASSISTANT_DSH_HOME`（Test 2B.1–2B.5）**：
   - [start.sh:95](../../tools/dev/start.sh#L95) 读取 `profile="${ASSISTANT_DEV_PROFILE:-dev}"`；
   - [start.sh:144](../../tools/dev/start.sh#L144) 却写死 `pnpm dsh --profile dev ...`；
   - [start.sh:177](../../tools/dev/start.sh#L177) 仍把该 `dev` 进程登记到 `"$profile"` 下；且 `pnpm start -- --patch debug.yml` 启动的带 patch 实例同样覆盖默认复用账本，导致下次无参 `pnpm start` 复用带实验 patch 的实例。
3. **未校验 PID 归属即强杀无关进程（Test 2A.3）**：将无关 `node -e "setTimeout(()=>{}, 30000)"` 进程 PID 写入账本模拟 PID 复用，`instance.mjs --stop` 直接将其杀死（`aliveBefore: true -> aliveAfter --stop: false`）。

## 根因（读码确认）

1. [instance.mjs:41-43, 92-123](../../tools/dev/instance.mjs#L41-L43)：单一全局路径 `runtime/tmp/start/instance.json` 仅记录 `{ profile, url, pid, startedAt }`，不记录也不比对 `devHome()`（`ASSISTANT_DSH_HOME`），且第 107–109 行硬编码检查 `join(repoRoot, 'runtime', 'harness-home', ...)`。
2. [start.sh:144, 177](../../tools/dev/start.sh#L144)：硬编码 `--profile dev` 而非 `--profile "$profile"`，且在存在额外 `dsh_args` 或自定义 `ASSISTANT_DSH_HOME` 时仍覆写默认账本。
3. [instance.mjs:76-85, 129-144](../../tools/dev/instance.mjs#L76-L85)：`pidAlive` 仅用 `process.kill(pid, 0)`（并将 `EPERM` 视为存活），发 `SIGTERM`/`SIGKILL` 前未校验进程命令归属。

## 复现

1. 在仓库根目录执行 `node runtime/tmp/explore/e5-dirty-home-ops/probe2-dev-launcher-instance.mjs`。
2. 观察 Test 2A.2：`ASSISTANT_DSH_HOME=<altHome>` 下 `--check` 返回默认 home URL；Test 2A.3：`--stop` 直接杀死无关进程。
3. 观察 Test 2B：`start.sh:144` 硬编码 `--profile dev` 且不读取 `ASSISTANT_DSH_HOME`。

## 修复方案（选定）

- **方案 A（推荐：按 `(dshHome, profile)` 作用域隔离账本 + 校验进程命令 + 带参启动不污染默认槽）**：在 `instance.mjs` 中通过 `devHome()` 解析真实 home，记录并校验 `{ dshHome, profile, argsHash, url, pid, startedAt }`，第 107–109 行改为检查当前 `dshHome` 下的 overlay/profile 文件；`start.sh:144` 改为 `--profile "$profile"`，带额外 `dsh_args` 时不覆盖默认账本；`pidAlive` 与 `--stop` 通过 `ps -p <pid> -o command=` 核实目标确为 `dsh` / `vendor/dsh/apps/cli` 进程再发信号（`EPERM` 判为不可复用/不可杀）。代价：需补齐 `tests/checks/` 隔离单测。
- **方案 B（轻量旁路）**：当 `ASSISTANT_DSH_HOME` 非空或 `${#dsh_args[@]} > 0` 时，`start.sh` 完全旁路 `instance.json`（不复用、不杀旧实例、不写全局账本），仅修 `start.sh:144` 的 `"$profile"` 与 `instance.mjs` 进程身份校验。优点：改动极简、彻底杜绝跨 home 串台；缺点：自定义 `ASSISTANT_DSH_HOME` 无法热复用。

## 修好定义

1. 实例账本按 `(profile, home)` 分文件存放；复用前比对账本里的 `home` 与当前 `ASSISTANT_DSH_HOME`/默认 home，不一致就新起。
2. 账本里的 pid 必须真的是 dsh CLI 进程（`ps` 命令行核对），回收后的无关 pid 不会被当作实例交接或杀掉。
3. `start.sh` 用 `--profile "$profile"` 启动，`--check/--record/--stop/--clear/--print-pid` 全部按 profile 定位账本。
4. 测试：不同 home/profile 得到不同账本路径；home/profile 不匹配时 `reusable=false`；把 vitest 自己的 pid 当实例 pid 时判定不可复用。

## 验收证据

- 代码：`tools/dev/instance.mjs` 账本改为 `instance-<profile>-<sha256(profile:home)[:10]>.json`，条目记录 `home` 并在复用前比对；`pidAlive` 用 `ps -p <pid> -o command=` 核对命令行确实是 dsh CLI；`start.sh` 用 `--profile "$profile"` 启动，全部账本子命令按 profile 定位。
- 单测：`tests/host/dev-instance-registry.spec.ts`（不同 home/profile 不同路径；home/profile 不匹配不可复用；无关活 pid 不被当作实例）。
