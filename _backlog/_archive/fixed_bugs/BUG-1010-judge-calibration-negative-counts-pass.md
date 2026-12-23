---
status: 已修
severity: P1
opened: 2026-12-23
source: gate
---

# BUG-1010：`evaluateJudgeCalibration` 接受负数混淆矩阵并返回 `ADVISORY_PASS`（`TPR=2, TNR=2, FPR=-1, Youden J=3`）

> 严重级别：P1（RE-51 Ch.05 统计门禁失守：非法负数或 `NaN` 计数可绕过校准拒收条件）｜发现：2026-12-23（Round-7 对抗审计 · Squad 6 · Eval Gate）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（46adcf3f）检出 8 项问题并已全部原地修绿（6 套测试 + oxlint 零警告 + v2-gates 60/60）｜去向：none

## 抓法
统计边界探针实跑（`checks/eval/lib/judge-calibration.ts:176-190,299-313`）。

## 现象与现场证据
- 传入 `{ tp: 10, fn: -5, tn: 10, fp: -5 }`：`{"verdict":"ADVISORY_PASS","candidateStats":{"valid":true,"tpr":2,"tnr":2,"fpr":-1,"youdenJ":3,"tprCi":{"lower":1.348,"upper":1}}}`。
- 传入 `{ tp: NaN, fn: 5, tn: 5, fp: 0 }` 时 `candidateStats.valid` 仍为 `true`。

## 根因（读码确认）
`computeCalibrationStats` 只检查 `pDecisive <= 0 || nDecisive <= 0`，未验证 `tp, fn, tn, fp, unknownCount` 为非负安全整数。

## 复现
1. 调用 `evaluateJudgeCalibration({ candidate: { tp: 10, fn: -5, tn: 10, fp: -5 } })`。
2. 观察返回 `ADVISORY_PASS` 且 `youdenJ === 3`、`tprCi.lower > tprCi.upper`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：要求五个计数全满足 `Number.isSafeInteger(v) && v >= 0`，否则 `valid: false, reason: 'INVALID_CONFUSION_COUNTS'`。（代价：零副作用。）
- 方案 B：同时在所有阈值比较处对非有限 `NaN` fail-closed。（代价：纵深防选项传错。）

## 修好定义
- 值域：负数计数、安全整数求和溢出、`-0` 及越界阈值均返回无效而非 `ADVISORY_PASS`（`tests/checks/metamorphic-and-judge.test.ts` BUG-1010）。
- 表示：提升 `normZero`/`invalidCalibrationStats` 至模块级，约束阈值范围（J 系 `[-1,1]`，比率系 `[0,1]`）。
- 时序：不适用（纯数学校验）。
- 相反证据：既有合法混淆矩阵校准测试全绿。
