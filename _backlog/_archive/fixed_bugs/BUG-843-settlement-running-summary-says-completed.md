---
status: 已修
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-843：审批通过后仍 running 的 dispatch：wakeup 的 summary 说「后台幕僚完成 1 项任务」，section 却说「继续执行中」

> 严重级别：P2（dispatch-settlement.ts:92-102 的 running + decisionOutcome → deliveredBatch.push + section「继续执行中」；:111-118 默认「后台幕僚完成 …」；两段文案自相矛盾）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/host/round4-r8-*.spec.ts 12/12 绿（修前 12 红） ｜ 去向：none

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

## 修好定义

> 回归落点：`tests/host/round4-r8-host-misc.spec.ts`

- **值域**：settlement batch 的 live status ∈ waiting_approval / error / running+decisionOutcome / done。`it('BUG-843 running-decision settlement summary says still running, not completed')` 覆盖 running+approved 与 done 对照。
- **表示**：summary 与 section 同判 running-decision：summary 用「已获审批/答复、继续执行中」，不再计入「完成 N 项任务」。同测试断言 summary 不含「完成」。
- **时序**：approval decided → running → 1.5s coalesce flush；flush 时仍 running 的项走继续执行中分支。同测试。
- **相反证据**：`tests/host/round1-s3-taint.spec.ts` 的 `BUG-707: error settlement replies from external/web-tainted dispatches carry the untrusted wrapper`（error 分支 untrusted 包裹不变）；`tests/host/cabinet-host-and-roster.spec.ts` 的 `BUG-245/268/269/270/272/275/277/278/280/285: serializes settlements, skips running/error misreport, tracks root fallback waits, preserves question:* & locks openMatter`（settlement 串行与 waiting/error 文案）。

## 修复落地（2026-12-21）

- **变更**：`packages/dsh-smart-assistant/src/host/dispatch-settlement.ts` — summary 增 running-decision 分类：`runningDecisionCount` 与 `completedCount` 分别计数；有 running-decision 时不再说「完成」，改用「已获审批/答复、继续执行中」；done 对照文案不变。
- **回归**：`tests/host/round4-r8-host-misc.spec.ts` → `BUG-843 running-decision settlement summary says still running, not completed`。修前红：`expected '后台幕僚完成 1 项任务: 审批后继续的派单' to contain '继续执行中'`（`pre-fix-red-clean.log`）；修后绿：`Tests 12 passed (12)`（`post-fix-green2.log`）。
- **相邻 suite**：同 BUG-834 的三组 host suite（55 + 22 + 13 全绿）与 host typecheck。
