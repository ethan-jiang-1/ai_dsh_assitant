---
status: 已修
severity: P1
opened: 2026-12-23
source: gate
---

# BUG-1009：`evaluateMigrationGate` 在空基线或重复 `caseId` 下误判 `PROMOTE`；`eval/run.ts` 吞掉畸形 `--baseline`

> 严重级别：P1（RE-51 Ch.05 元验证失守：无对照样本或重复键覆盖失败样本时，错误放行模型升级）｜发现：2026-12-23（Round-7 对抗审计 · Squad 6 · Eval Gate）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（46adcf3f）检出 8 项问题并已全部原地修绿（6 套测试 + oxlint 零警告 + v2-gates 60/60）｜去向：none

## 抓法
空输入 + 重复 `caseId` 探针实跑（`checks/eval/lib/stats.ts:228-291`、`checks/eval/run.ts:357-365`）。

## 现象与现场证据
- `empty: {"ok":true,"decision":"PROMOTE","reasons":[],"negativeFlips":[],"missingCases":[]}`
- `dup caseId [fail, pass]: {"ok":true,"decision":"PROMOTE",...}`
- `checks/eval/run.ts:360` 对缺 `summary.cases` 的 `--baseline` JSON 静默回退为 `[]`。

## 根因（读码确认）
`evaluateMigrationGate` 未对空 `baselineCases`/`candidateCases`、重复 `caseId`（`new Map` 后写覆盖前写抹掉失败记录）或非有限 `passRate` fail-closed；CLI 读取缺字段时回退空数组。

## 复现
1. 调 `evaluateMigrationGate({ baselineCases: [], candidateCases: [] })` → 返回 `PROMOTE`。
2. 调 `evaluateMigrationGate({ baselineCases: [baseC], candidateCases: [failC, baseC] })`（同 `caseId`）→ 返回 `PROMOTE`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`evaluateMigrationGate` 对空数组、重复 `caseId`、非有限 `passRate` 一律返回 `REJECT`；`eval/run.ts` 遇缺非空 `summary.cases` 的基线直接抛错。（代价：彻底堵死假晋级。）
- 方案 B：额外独立 `parseEvalBaselineReport()` 校验器。（代价：边界更清晰，略增代码量。）

## 修好定义
- 值域：空基线、重复 `caseId`、非法 `base.n`、负/非有限 `totalMb`/`minefieldHits` 及畸形 `--baseline` 均 fail-closed 拒判 `PROMOTE`（`tests/checks/eval-harness.test.ts` BUG-1009）。
- 表示：`parseEvalBaselineCases` 逐项校验字段与值域；负翻转同时覆盖 `base.coreRedline || cand.coreRedline`。
- 时序：不适用（纯统计门禁判定）。
- 相反证据：合法基线正向推进用例保持通过。
