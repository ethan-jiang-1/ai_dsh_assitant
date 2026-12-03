---
status: 已修
severity: P1
opened: 2026-12-03
---

# BUG-205：`tools/dev/dsh.mjs` 在 `plugin` 子命令前注入 `--patch dev-overlay-<profile>.yml`，导致 `pnpm dsh plugin --profile dev-task ...` 必败

> 严重级别：P1（开发态插件管理 CLI 不可用）｜发现：2026-12-03（Charter c5 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`dsh.mjs`](../../../tools/dev/dsh.mjs#L196-L216) 只要发现 `$DSH_HOME/dev-overlay-<profile>.yml`（`tools/dev/setup.sh` 默认为 `dev-task` 生成该文件），就会无条件把 `['--patch', overlayPath]` 拼在 `forwardedArgs` 最前面再传给 `dsh`；而 [`args.ts`](../../../vendor/dsh/apps/cli/src/args.ts#L147,L187) 严格要求 `argv[0] === 'plugin'` 才注册 `plugin` 子命令。于是 `pnpm dsh plugin --profile dev-task list` 被改写为 `dsh --patch .../dev-overlay-dev-task.yml plugin --profile dev-task list`，误入根启动模式并把 `plugin` 当位置参数，报错 `error: --profile <name> is required` 退出。

## 现象与现场证据

2026-12-03 实跑（隔离 `ASSISTANT_DSH_HOME`）：

```sh
mkdir -p runtime/tmp/explore-c5-verify/dsh-home && touch runtime/tmp/explore-c5-verify/dsh-home/dev-overlay-dev-task.yml
ASSISTANT_DSH_HOME=runtime/tmp/explore-c5-verify/dsh-home pnpm dsh plugin --profile dev-task list
```

实际输出：

```text
$ node tools/dev/dsh.mjs plugin --profile dev-task list
[dsh] DSH_HOME=/Users/bowhead/ai_dsh_assitant/runtime/tmp/explore-c5-verify/dsh-home (dev home; ~/.dsh untouched)
[dsh] launching from pinned source — vendor lib/ is older than the pin record — rebuild the vendor tree
error: --profile <name> is required
[ELIFECYCLE] Command failed with exit code 1.
exit=1
```

## 根因（读码确认）

1. [`vendor/dsh/apps/cli/src/args.ts`](../../../vendor/dsh/apps/cli/src/args.ts#L147,L187) 的 `parseDshArgs` 仅在 `argv[0] === 'plugin'` 时挂载 `plugin` 子命令（不可逆转的上游只读契约）。
2. [`tools/dev/dsh.mjs`](../../../tools/dev/dsh.mjs#L196-L216) 未判断 `forwardedArgs[0] === 'plugin'` 就将 `overlayArgs`（`['--patch', overlayPath]`）前置到 `forwardedArgs` 之前，使上游看到的 `argv[0]` 变成 `'--patch'`。

## 复现

1. 确保 `$DSH_HOME/dev-overlay-dev-task.yml` 存在（运行一次 `bash tools/dev/setup.sh` 即可生成）。
2. 执行 `pnpm dsh plugin --profile dev-task list`（或 `--help`）。
3. 观察命令直接报 `error: --profile <name> is required` 失败退出（退出码 1）。

## 修复方案（候选，未选定）

- **方案 A（当 `forwardedArgs[0] === 'plugin'` 时跳过注入 `overlayArgs`）**：
  - `dsh plugin` 只负责向目标 profile 目录转发 `pnpm` 包管理命令，本身不组合应用也不会消费 `--patch`，跳过注入仅需一行守卫。
  - **代价**：最小改动、零启动路径回归风险。
- **方案 B（在方案 A 基础上，顺带兼容无 `--profile` 简写调用时的 overlay 解析）**：
  - **代价**：扩大了 `dsh.mjs` 参数解析逻辑，需额外留意不误判应用透传参数。

## 修好定义

1. `pnpm dsh --profile dev-task plugin ...` 与 `pnpm dsh plugin ...` 不再前置插入 `--patch` 导致参数解析失败；
2. 启动 Web/chat/`--dump-config` 命令继续正常注入对应 profile dev overlay。

## 验收证据

- [launch-mode.mjs](../../../tools/dev/launch-mode.mjs) · [dsh.mjs](../../../tools/dev/dsh.mjs): 提取 `isPluginSubcommand` 纯函数识别第一个位置子命令。
- [bootstrap-and-release.test.mjs](../../../tests/checks/bootstrap-and-release.test.mjs): 新增 `isPluginSubcommand` 多参数组合矩阵单测。
