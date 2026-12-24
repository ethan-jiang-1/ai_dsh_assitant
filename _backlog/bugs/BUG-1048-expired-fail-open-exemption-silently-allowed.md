---
status: 排查中
severity: P1
opened: 2026-12-25
source: gate
classes: [M1, M4]
---

# BUG-1048：基线里已有额度的站点上，过期 `fail-open-ok` 被静默放行——TTL 失效

> 严重级别：P1（`docs/testing.md` 与 note 明说「`expires` 一过，棘轮就红」；`failOpenCollapseRatchetProblems` 里 `if (hit.exemption !== undefined) continue` 之后立刻消费基线 allowance，`hit.exemptionProblem` 只在额度耗尽后才拼进报错；探针显示 `exemptionProblem` 已算出但整轮 `[]`）｜发现：2026-12-25（Round-8 对抗审计 · r8-gate-meta）｜状态：排查中

## 抓法
`probe-failopen-expired.ts`：一条 `// fail-open-ok: ... expires: 2026-01-01` 的折叠（today 2026-12-25），把 `collectFailOpenCollapses` 算出的 fingerprint 填进 baseline → 调用 `failOpenCollapseRatchetProblems`。

## 现象与现场证据
```
$ node --import tsx/esm runtime/tmp/scratch/round8/r8-gate-meta/probe-failopen-expired.ts
hits [ { ..., "exemptionProblem": "`fail-open-ok` expired on 2026-01-01 — renew it or collapse no longer" } ]
gate problems: []
```

（`hits[0].exemptionProblem` 非空，但 `failOpenCollapseRatchetProblems` 返回 `[]`；同一文本不带 baseline 时返回 1 条含 `expired on 2026-01-01` 的问题——`tests/checks/v2-gates.test.ts:445` 的现有负例。）

## 根因（读码确认）
`checks/gates/architecture-boundary.ts:1286-1302` 在 `hit.exemption === undefined` 之后先看基线 allowance 是否 >0；>0 就 `continue`，`hit.exemptionProblem` 从未进入 `why`。`readFailOpenExemption`（1141-1159）已正确给出 `exemptionProblem`。生成器 `gen-fail-open-baseline.ts` 也会把 `exemption === undefined`（含过期）的站点写进基线，所以「过期 → 重新生成基线 → 继续绿」闭环存在。

## 复现
跑 `probe-failopen-expired.ts`；或手工把 `tests/checks/v2-gates.test.ts:445` 的 expired 文本算出的 fingerprint 填进 baseline，再调 gate → `[]`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`if (hit.exemptionProblem !== undefined) { problems.push(...); continue }` 放在消费 allowance 之前；过期/畸形 directive 永不消耗额度。代价：3 行 + 1 个负例。
- 方案 B：把 directive 的 TTL 校验拆成独立 pass（遍历所有 directive，不看 baseline），与棘轮额度解耦。代价：多一次扫描，逻辑更清楚。
- 方案 C：让 `gen-fail-open-baseline.ts` 跳过所有带 `fail-open-ok` 的站点（含过期/畸形）并在生成时直接报错；只治生成器，不治手写基线。
