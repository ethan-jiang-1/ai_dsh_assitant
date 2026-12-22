---
status: 已修
severity: P2
opened: 2026-12-22
source: toolchain
---

# BUG-870：`e2e-world` 隔离检查只看词法路径：`runtime/e2e/runs` 是指向 harness-home 的符号链也通过，run home 写进 dev home

> 严重级别：P2（预置符号链即可让 e2e 的 run home 落进用户 dev home，违反「任何测试数据不得写 runtime/harness-home」）｜发现：2026-12-22（Round-5 工具链自测）｜状态：已修 ｜ 审查：agent — tests/checks/round5-s6-toolchain.test.ts 19/19 绿（审计探针红），fresh-context 对抗复核 PASS ｜ 去向：none

## 抓法

Round-5 工具链自测（fixture runtime base）：`harness-home/` 与 `e2e/` 就绪后 `ln -s ../harness-home e2e/runs`，调 `createE2eRunHome('symlink-probe', fixtureBase)`，比对 lexical 与 realpath。

```
node --import tsx/esm runtime/tmp/scratch/round5/toolchain/probe-e2e-symlink.ts
```

## 现象与现场证据

```
assertIsolatedE2ePath accepted symlinked runs -> harness-home? true
realpath(e2e/runs)= …/harness-home
created runHome (real)= …/harness-home/symlink-probe-…
run dir landed in harness-home? true
harness-home entries now= ["USER_SENTINEL.txt","symlink-probe-…"]
```

- 源码：`tools/dev/e2e-world.ts:84-99`（`assertIsolatedE2ePath`）只用 `resolve()`；`createE2eRunHome` `:124-132` 先 `mkdirSync/mkdtempSync` 再 `assertIsolatedE2ePath(runHome, runtimeBase)`，仍按词法判通过。
- 合同：`docs/testing.md`「`runtime/harness-home` 是用户通过 `pnpm start` 打开的持久 dev home，**任何测试 / 探针数据都不得写入它**」；`tools/dev/e2e-world.ts:20-22`「目标等于 runtime/harness-home 或越界立刻 fail-closed」。

## 根因（读码确认）

隔离判定只用 `resolve` 的字符串前缀比较，不 `realpath`、不 lstat 每一段；符号链目标实际落在 harness-home 也能过。

## 复现

1. fixture runtime base 里建 `harness-home/` 与 `e2e/`，`ln -s ../harness-home e2e/runs`。
2. `createE2eRunHome('symlink-probe', fixtureBase)`。
3. `realpathSync(runHome)` 在 `harness-home/` 下，`harness-home/symlink-probe-…/.e2e-run` 存在。

## 修复方案（候选，未选定）

- 方案 A：对 runtime/e2e 根与目标做 `realpathSync`（不存在的目标取最近已存在祖先）再 containment。代价：要处理目标尚未创建。
- 方案 B：从 runtimeBase 逐段 lstat，拒绝任何符号链组件。代价：对符号链 workspace 根更严。
- 方案 C：mkdir/mkdtemp 之前预检 e2e、e2e/home、e2e/runs 是真实目录；创建后再 realpath 复核。代价：post-check 失败可能留目录。

## 修好定义

- 值域：`runtime/e2e/runs` 是指向 `runtime/harness-home` 的符号链时 `createE2eRunHome` 抛错（不再写入 harness-home）。`it('BUG-870 值域: 符号链 runs 指向 harness-home 时拒绝')`
- 表示：符号链（任意目标）被拒，真实目录仍通过；realpath containment。`it('BUG-870 表示: 符号链与真实目录不同判')`
- 时序：拒绝后 harness-home 没有新增任何文件/目录。`it('BUG-870 时序: 拒绝后 harness-home 不被写入')`
- 相反证据：`docs/testing.md`「不得写 runtime/harness-home」；既有 e2e-world 隔离测试保留。
