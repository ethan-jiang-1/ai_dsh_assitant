---
status: 排查中
severity: P1
opened: 2026-12-23
source: gate
---

# BUG-1010：`evaluateJudgeCalibration` 接受负数混淆矩阵并返回 `ADVISORY_PASS`（`TPR=2, TNR=2, FPR=-1, Youden J=3`）

> 严重级别：P1（RE-51 Ch.05 统计门禁失守：非法负数或 `NaN` 计数可绕过校准拒收条件）｜发现：2026-12-23（Round-7 对抗审计 · Squad 6 · Eval Gate）｜状态：排查中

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
