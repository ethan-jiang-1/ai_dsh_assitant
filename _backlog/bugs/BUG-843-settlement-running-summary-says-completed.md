---
status: 排查中
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-843：审批通过后仍 running 的 dispatch：wakeup 的 summary 说「后台幕僚完成 1 项任务」，section 却说「继续执行中」

> 严重级别：P2（dispatch-settlement.ts:92-102 的 running + decisionOutcome → deliveredBatch.push + section「继续执行中」；:111-118 默认「后台幕僚完成 …」；两段文案自相矛盾）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

合同定向：用 fake dispatch 的审批通过后 running 场景，读 settlement 的 summary/section。

```
TSX_TSCONFIG_PATH=tsconfig.tsx.json pnpm exec tsx runtime/tmp/scratch/round4/coordinators/probe-settlement-running-summary.ts
```

## 现象与现场证据

```
summary= "后台幕僚完成 1 项任务: 审批后继续的派单"
section= "[dsp-run-1] 财务 的审批已有结果（审批通过），继续执行中，完成后自动回传，请勿重新派单。"
```

- `host/dispatch-settlement.ts:92-102`（running + decisionOutcome → deliveredBatch.push + section「继续执行中」）；`:111-118`（hasWaiting/hasError 都 false → 默认「完成」）。
- 相反证据：`tests/host/round1-s3-taint.spec.ts:196-224` 只测 error 分支；无 running-decision summary 断言。

## 根因（读码确认）

- summary 只按 hasWaiting/hasError 分类，未看 section 已写「继续执行中」的 running 状态。

## 复现

1. `probe-settlement-running-summary.ts` → 两段文案矛盾。
2. 真实场景：审批通过后派单继续跑，收到的 wakeup 文本先说完成又说继续执行中。

## 修复方案（候选，未选定）

- 方案 A：把 running/decisionOutcome 的项从「完成」计数剔除并单列「已恢复执行 N 项」（代价：小）。
- 方案 B：summary 与 section 共用一个分类器（代价：中，防再漂移）。
