---
status: 已修
severity: P2
opened: 2026-12-22
source: toolchain
---

# BUG-872：`pnpm sweep` 静默忽略未知 flag 与 `--flag=value`：`--min-age-minutes=0` 不生效仍 exit 0

> 严重级别：P2（CLI 自述 exit 2 = 参数错，但未知 flag/等号写法都被忽略：窗口仍是 60 分钟、keep 白名单静默不生效）｜发现：2026-12-22（Round-5 工具链自测）｜状态：已修 ｜ 审查：agent — tests/checks/round5-s6-toolchain.test.ts 19/19 绿（审计探针红），fresh-context 对抗复核 PASS ｜ 去向：none

## 抓法

Round-5 工具链自测（空 fixture root，dry-run）：分别带 `--bogus-flag` 与 `--min-age-minutes=0 --keep=whatever --bogus-flag` 跑 `tools/maintenance/sweep.ts`。

```
node tools/maintenance/sweep.ts --root runtime/tmp/scratch/round5/toolchain/fixture-sweep-empty --bogus-flag
node tools/maintenance/sweep.ts --root … --min-age-minutes=0 --keep=whatever --bogus-flag
```

## 现象与现场证据

```
sweep: …（dry-run——不带 --apply 只列不删）｜窗口 60 分钟｜条目 0 …
（根不存在或为空——没有可清扫的条目）
exit=0
```

两种写法都是 exit 0、窗口仍是 60；`--applyy` 也只是变成 dry-run。

- 源码：`tools/maintenance/sweep.ts:411-415` 只用 `argv.includes('--apply'|'--scratch'|'--all-tmp'|'--reports')`；`:443` `argv.indexOf('--min-age-minutes')`；`:454` `argv[i] === '--keep'`；没有未知参数分支。
- 合同：`tools/maintenance/sweep.ts:25`「退出码：0 = 正常；1 = --apply 因 lsof 不可用拒跑；2 = 参数错。」

## 根因（读码确认）

ad-hoc 的 includes/indexOf 解析只认精确 token，不消费未知 token、也不支持 `--flag=value`；没有参数错路径。

## 复现

1. `node tools/maintenance/sweep.ts --root <fixture> --bogus-flag`。
2. 观察 exit 0 与正常 plan，而不是 exit 2；`--min-age-minutes=0` 打印窗口仍 60。
3. 期望按 header：未知/不支持的参数 → exit 2，等号写法被解析。

## 修复方案（候选，未选定）

- 方案 A：改成逐个消费 token 的严格 parser，支持 `--flag=value`，未知/缺值 exit 2。代价：中等解析代码。
- 方案 B：最小 gate——任何以 `-` 开头且不在已知 flag 集合（也不是 value flag 的值）的 token → exit 2；仍不支持等号。代价：等号写法需文档明确拒绝。
- 方案 C：`node:util parseArgs({strict:true})`。代价：要保留现有 `--` 语义并检查布尔选项行为。

## 修好定义

- 值域：未知 flag 返回错误；`--min-age-minutes=0` / `--keep=x` 等号写法被接受。`it('BUG-872 值域: 未知 flag 与等号写法')`
- 表示：`--min-age-minutes=0` 与 `--min-age-minutes 0` 归一为同一 argv。`it('BUG-872 表示: 等号与空格写法同判')`
- 时序：main 见到未知 flag → 退出码 2，且不进入清扫（不删任何条目）。`it('BUG-872 时序: 未知 flag 退出 2 不执行清扫')`
- 相反证据：`tools/maintenance/sweep.ts:25`「退出码 2 = 参数错」；既有 sweep 核心测试保留。
