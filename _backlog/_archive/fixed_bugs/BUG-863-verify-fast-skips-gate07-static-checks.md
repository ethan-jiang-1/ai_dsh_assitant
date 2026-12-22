---
status: 已修
severity: P2
opened: 2026-12-22
source: gate
---

# BUG-863：`pnpm verify --fast` 整条跳过 Gate 07，连便宜的 `clientScriptSafetyProblems` 静态门也一并丢

> 严重级别：P2（`--fast` / `check:quick` / `check:ui` 会静默不跑 CSS `!important=0`、平台模块白名单、`node:*` 导入、纯 ESM 入口等 Gate 7b 静态检查）｜发现：2026-12-22（Round-5 门禁元验证）｜状态：已修 ｜ 审查：agent — tests/checks/round5-s5-gate-meta.test.ts 20/20 绿（审计探针红），fresh-context 对抗复核 PASS ｜ 去向：none

## 抓法

Round-5 门禁元验证：在临时 fixture 造一条 Gate 7b 违规 CSS（`!important`），直接调 `clientScriptSafetyProblems` 确认它会报，再走 `--fast` 的 check 注册表看这条检查是否被 skip。

```
node --import tsx/esm runtime/tmp/scratch/round5/gates/probe-fast-gate07.ts
```

## 现象与现场证据

```
clientScriptSafetyProblems(bad.css !important) = ["client stylesheets contain 1 !important overrides, exceeding the ceiling of 0 — do not fight DSH host CSS"]
  skip gate 07: dual-end tsdown build freshness (Node + Browser) & classic-script safety (--fast)

verify: 0 checks passed (1 skipped in --fast)
exit=0
```

- 源码：`checks/verify/run.ts:332-342` 把 `packageBuildFreshnessProblems` 与 `clientScriptSafetyProblems` 放进**同一个** `{ slow: true }` check；`checks/verify/run-gates.ts:41-45` 在 `fast && slow` 时整条跳过。
- 合同：`checks/verify/README.md:5`「`--fast` 跳过双端 scratch 构建比对」（只说慢的重建）；`docs/reference/commands.md:27`「跳过慢速重建门禁的快速校验」；`docs/policy.md:15` 把 Gate 7b 的 CSS/结构纯度列在 Gate 07。

## 根因（读码确认）

「慢」的是 scratch rebuild 比对，但 `slow` 标记包在整条 gate 07 上，连带把同 check 内的静态安全检查也跳掉。

## 复现

1. 给某个 client CSS 加 `.x { color: red !important; }`（任何 Gate 7b 违规）。
2. `clientScriptSafetyProblems(...)` 返回 `!important` problem（上面输出）。
3. 跑 `pnpm verify --fast` / `pnpm check:quick` / `pnpm check:ui`：Gate 07 整条 skip，退出码 0。

## 修复方案（候选，未选定）

- 方案 A：去掉 gate 07 的 `slow: true`，内部按 fast 决定是否调 `packageBuildFreshnessProblems`，始终调 `clientScriptSafetyProblems`。代价：`skip gate 07` 行消失，需补负测。
- 方案 B：拆成两条 check（fast 静态 + slow rebuild），同步更新 `checks/verify/gates.baseline.json`、`docs/policy.md`、`tests/checks/protection-floor.test.ts`。代价：动冻结门禁基线。
- 方案 C：把 `clientScriptSafetyProblems` 挪进一个常开门（如 gate 12）。代价：语义错位 + 文档。
- 方案 D：给 GateCheckSpec 加独立 `slowRun` 子概念。代价：runner API 改动。

## 修好定义

- 值域：`--fast` 下 `clientScriptSafetyProblems` 仍执行（bad CSS `!important` 报红）；只跳过 `packageBuildFreshnessProblems`。`it('BUG-863 值域: --fast 仍跑 Gate 7b 静态检查')`
- 表示：fast 与全量对同一 client CSS 违规同判报红。`it('BUG-863 表示: fast 与全量对静态违规同判')`
- 时序：全量路径仍含 build freshness（slow 分支未被删）；fast 不调用 scratch rebuild。`it('BUG-863 时序: 全量路径仍含 build freshness')`
- 相反证据：`checks/verify/README.md:5` 只承诺 --fast 跳过双端 scratch 构建比对。
