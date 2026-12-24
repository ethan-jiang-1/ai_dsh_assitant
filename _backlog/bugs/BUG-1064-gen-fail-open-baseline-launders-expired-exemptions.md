---
status: 排查中
severity: P2
opened: 2026-12-25
source: gate
classes: [M1, M4]
---

# BUG-1064：`gen-fail-open-baseline.ts` 把已过期的 `fail-open-ok` 豁免当历史债务写进基线——续 `_meta` 后跑一次生成器即洗白

> 严重级别：P2（「过期豁免必须先续期/消除」的 fail-closed 语义被一次常规 baseline 重生成绕开；需 owner 先续 `_meta` TTL，正是常见动作）｜发现：2026-12-25（Round-8 对抗审计 · r8-toolchain-probes）｜状态：排查中

## 抓法
把 `today` 设为所有逐点 `fail-open-ok` 的到期日之后（`2027-07-01`；仓库里现存逐点豁免的 `expires` 均为 `2027-06-30`），按生成器循环重建 baseline，再把该 baseline 喂回 gate。

## 现象与现场证据
```
{"today":"2027-07-01","total":65,"validNow":0,"expired":16,"noDirective":49}
baseline entries generated from expired-exemption hits = 20 files
gate problems after that baseline (requireMeta=false) = []
gate problems after regen + renewed _meta (requireMeta=true) = []
control: gate problems with CURRENT baseline at 2027-07-01 (requireMeta=false) = 17
sample expired hit = {"file":".../core/brain/commitments.ts","line":182,"empty":"[]","fingerprint":"16c735...","exemptionProblem":"`fail-open-ok` expired on 2027-06-30 — renew it or collapse no longer"}
```
（`control` 行：不重生成时 gate 会报 17 条；重生成后 0 条。）

## 根因（读码确认）
`tools/maintenance/gen-fail-open-baseline.ts:16-18` 的 `if (hit.exemption !== undefined) continue` 只跳过**有效**豁免；`checks/gates/architecture-boundary.ts:1151` 在 `expires < today` 时只给 `exemptionProblem` 而不返回 `exemption`。生成器与 gate 都用 `hit.exemption !== undefined` 判「已豁免」，于是把「豁免已过期」的站点归入「unjustified historical collapses」写进 baseline，之后 gate 用 baseline allowance 覆盖它，`exemptionProblem` 再也不会被报告。

## 复现
`collectFailOpenCollapses(readPackageSources(), '2027-07-01')` 后按 `gen-fail-open-baseline.ts` 的循环重建 baseline，再 `failOpenCollapseRatchetProblems(...)`；或直接跑 `evidence-probe.ts` F5 段。

## 修复方案（候选，未选定）
- 方案 A（推荐，小）：生成器与 gate 对「过期」和「无指令」区别对待——过期站点永远不进入 baseline（生成器遇到 `exemptionProblem` 就报错并打印这些行，要求续期或删除折叠）；baseline 只允许覆盖 `exemption === undefined && exemptionProblem === undefined` 的历史点。代价：小。
- 方案 B：`failOpenCollapseRatchetProblems` 里，对 `hit.exemptionProblem !== undefined` 的站点直接报错，不消费 baseline allowance（`if (hit.exemption !== undefined) continue; if (hit.exemptionProblem !== undefined) { problems.push(...); continue }`）。代价：一行，但会改变现有 gate 语义。
- 方案 C：把 `_meta.expires` 与逐点 expires 的续期绑定（meta 续期时要求所有逐点 directives 都未过期，否则生成器拒绝写）。代价：中。
