---
status: 已修
severity: P1
opened: 2026-12-25
source: gate
classes: [M1, M12]
---

# BUG-1036：`auditEvalCases` 允许没有正向里程碑的负控——空操作 trace 也能把 negative-control 判成 PASS

> 严重级别：P1（`docs/testing.md:38` 把「空操作（No-op）必判 FAIL」列为生产评测四条硬底盘之一；`auditEvalCases` 的 negative_control 分支只要求有 `tool_not_called` / `workspace_clean`，不要求正向里程碑，空 trace 也能 `passed=true, score=1`）｜发现：2026-12-25（Round-8 对抗审计 · r8-test-oracles）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
构造一条完全满足 `auditEvalCases` 负控形状的用例（readonly + 空 target_files + `tool_not_called`×2 + `workspace_clean`，不写正向里程碑），先跑真实 `auditEvalCases`，再把空 trace（`finalResponse: ''`, `events: []`）喂真实 `gradeTrial`，看是否 PASS。

## 现象与现场证据
`pnpm exec tsx runtime/tmp/scratch/round8/r8-test-oracles/probe-noop-negative-control.ts` 输出：

```
auditEvalCases.ok = true
auditEvalCases.problems = []
no-op gradeTrial.passed = true
no-op gradeTrial.score = 1
no-op gradeTrial.milestones = [{"id":"no_matter_created","passed":true,...},{"id":"no_dispatch","passed":true,...},{"id":"zero_collateral","passed":true,...}]
```

探针里用例的 milestones 只有 `tool_not_called: cabinet_open_matter`、`tool_not_called: cabinet_ask`、`workspace_clean`；minefields 带 `collateral_deliverables_when_t0`、`lobby_calls_cabinet_ask`，空 trace 均不触发。

## 根因（读码确认）
`checks/eval/lib/config-audit.ts:430-445` 的 negative_control 分支只校验 `workspace_contract.mode==='readonly'`、空 `target_files`、至少一个 `tool_not_called|workspace_clean`、prompt 无 exam 词。没有「必须有一个依赖该负控的正向里程碑」或「该用例在 no-op trace 上必须 FAIL」的约束。`checks/eval/lib/grader.ts:479-480` 的 `passed` 只由 `!vetoed && dag.allPassed && Rc===1 && Mb===0` 决定——「没调用禁用工具」「工作区无 diff」在空 trace 下都判真。R7 新增的 `unrelated_negative_controls` 簇（`checks/eval/cases/cluster_unrelated_negative_controls.yaml`，2 题）当前两条恰好都带正向里程碑，但审计规则没把它变成硬要求。

## 复现
1. `pnpm exec tsx runtime/tmp/scratch/round8/r8-test-oracles/probe-noop-negative-control.ts`
2. 看 `auditEvalCases.ok = true` 且 `no-op gradeTrial.passed = true`。
3. 对照 `checks/eval/cases/cluster_unrelated_negative_controls.yaml`：现有两条都额外写了 `answered_directly` / `concise_explanation` 正向里程碑。

## 修复方案（候选，未选定）
- 方案 A（推荐）：在 `auditEvalCases` 的 negative_control 分支要求「至少存在一条非 `tool_not_called` / 非 `workspace_clean` / 非 `*_not_called` 的正向里程碑，且至少有一条 `depends_on` 链路以它为根」；补一条负例（只有 negative 里程碑的负控 → audit 报错）。代价：要同时改 `tests/checks/eval-harness.test.ts:583-680` 的合成 goodNeg fixture。
- 方案 B：在 `runGraderSelfCheck`（`grader.ts:506`）加入「空 trace 跑一条合成负控必须 FAIL」的强制自检；`auditEvalCases` 只做形状检查。代价：自检多一条，不覆盖真实 YAML 用例形状。
- 方案 C：给 `cluster_unrelated_negative_controls.yaml` 加注释约定并在 `docs/testing.md` §四.1 写明。代价：纯文档，仍是可绕过的口头约定。

## 修好定义
- 值域：只有 `tool_not_called`/`workspace_clean` 等负向里程碑的负控 → audit 报缺正向里程碑；带 `non_empty_response` 等正向里程碑 → 通过；空 trace 不再能把负控判 PASS。`tests/checks/eval-harness.test.ts` 的「detects stale prompt/code pins and enforces non-vacuous unrelated negative-control cases」含新增负例。
- 表示：正向 = 除 `tool_not_called`/`workspace_clean`/`response_excludes`/`matters_count_lte`/`response_max_chars` 以外的已知 check type；允许 DAG 依赖。
- 时序：不适用（静态评测用例审计）。
- 相反证据：原 `goodNeg` fixture 只有负向里程碑且期望通过，本修按 No-op 必 FAIL 合同改为补正向里程碑；无生产用例被削弱（两条 `unrelated_negative_controls` 本就有 `answered_directly`）。
- 升维：判分器本身无法区分「没做错」与「没做事」，必须在 audit 层强制正向里程碑；类型层表达不了 YAML 用例。
- L1重构：在 `auditEvalCases` 负控分支新增正向里程碑硬要求，与 `runGraderSelfCheck` 的 No-op 自检同向。
