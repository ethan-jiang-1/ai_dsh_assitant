---
status: 已修
severity: P1
opened: 2026-12-21
source: audit
---

# BUG-807：`analyzeCrossMatterEscalation` 丢弃 memory proposal 的 `confidentialContext`：机密记忆可升级成 `shared` 技能提案

> 严重级别：P1（同一条机密 `applied` 记忆提案经 sleep escalation 变成 `targetScope: 'shared'` 的技能提案，`skillBody`/`evidence` 明文带出机密原文）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r5-*.spec.ts + tests/host/round4-r5-*.spec.ts 27/27 绿（修前 25 红） ｜ 去向：none

## 抓法

读码 + 探针：`sleep.ts:104-116` 从 mp 构造 SleepCorrectionSample 时只拷 `untrustedContext`，未拷 `confidentialContext`；`clusterConfidential` 因此永远 false。直调 `analyzeCrossMatterEscalation` / `runSleepSynthesis`。

```
pnpm exec tsx runtime/tmp/scratch/round4/growth-dream-memory/probe-confidential.ts
```

## 现象与现场证据

```
=== A. analyzeCrossMatterEscalation with confidentialContext:true memory proposals ===
generated: 1
{ "origin": "sleep-escalation", "targetScope": "shared", "untrustedContext": false,
  "title": "以后所有财务复核必须标注暂估税率与现金流口径", ... }
runSleepSynthesis generated: 1 [ 'sleep-escalation:shared' ]
control extraCorrections generated (expected 0): 0
```

- `core/growth/sleep.ts:104-116` 只拷 `untrustedContext: mp.untrustedContext`；`:155-159` 的 clusterConfidential 只看样本的 confidentialContext；`:176-192` 产出 `targetScope: 'shared'` 且不带 confidentialContext。
- `host/dream-coordinator.ts:1031` 与 `host/growth-coordinator.ts:313` 两条路径都把全量 memory proposals 传进 sleep。
- 相反证据：`tests/core/v6-slice3-sleep-and-hub.spec.ts:313-320` 用 `extraCorrections` 的 confidentialContext:true 断言 0，但没有 memoryProposals 输入的用例。

## 根因（读码确认）

- BUG-644 只修了 `extraCorrections` 与 `seatMemories` 两条入口，漏了 `memoryProposals` 入口的字段传播。

## 复现

1. 构造两条 `status:'applied'`, `targetFile:'USER.md'`, `confidentialContext:true` 的 MemoryProposalRecord（不同 sessionId，≥10 字的程序性 bullet）。
2. 调 `analyzeCrossMatterEscalation({memoryProposals:[p1,p2], existingSkills:[], existingProposals:[], telemetry: EMPTY})`。
3. 返回 1 条 `origin:'sleep-escalation'`, `targetScope:'shared'` 的技能提案，skillBody 含原文；主机侧会存入 `shared/growth-proposals.json`。

## 修复方案（候选，未选定）

- 方案 A：`sleep.ts:108-115` 的 samples.push 补 `...(mp.confidentialContext === true ? { confidentialContext: true } : {})`，让 clusterConfidential 生效（代价：最小改动）。
- 方案 B：入口先过滤 confidential 提案 + core 补 propagation 做 defense-in-depth（代价：多一处过滤）。

## 修好定义

- **值域**：`confidentialContext: true` 的 `applied` 记忆提案（含 `sourceQuote`/`bullet`）不得成为 `sleep-escalation` 样本，更不得产出 `targetScope: 'shared'` 技能提案；`false`/缺省仍可升级。回归：`BUG-807 value: confidentialContext memory proposals cannot escalate into a shared sleep skill`。
- **表示**：同一机密文本经 `memoryProposals` 与 `extraCorrections` 两条入口必须得到同一抑制判定（不靠入口拼写）。回归：`BUG-807 representation: confidential memoryProposals and confidential extraCorrections get the same suppression`。
- **时序**：pending 被 `status==='applied'` 门槛挡住；applied 后仍因 confidential 抑制；干净对照仍能升级。宿主 `runSleepCycle` 与 DREAM 的 `buildScopedSleepProposals` 两条落盘路径都不得产出含机密原文的 growth 提案。回归：`BUG-807 timing: a confidential proposal stays suppressed before and after apply while a clean applied pair still escalates`、`BUG-807 timing: the host sleep cycle never turns applied confidential memory proposals into shared growth proposals`、`BUG-807 timing: a DREAM run does not persist a shared skill proposal from confidential applied memories`。
- **相反证据**：`tests/core/v6-slice3-sleep-and-hub.spec.ts` 的 `BUG-644: refuses pending untrusted proposals in escalation, propagates untrusted/confidential flags, and excludes sealed/confidential seats from alignment`（`extraCorrections` 的 confidential 抑制、untrusted 保留）与 `tests/host/v6-slice2-growth-coordinator.spec.ts` 的 `BUG-644 (host): excludes cabinet-sealed/confidential MEMORY.md from runSleepCycle and filters non-user injected session messages` 保持绿。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/core/growth/sleep.ts` —— `analyzeCrossMatterEscalation` 从 `mp` 构造 `SleepCorrectionSample` 时补传 `confidentialContext: true`（`...(mp.confidentialContext === true ? { confidentialContext: true } : {})`），让既有 `clusterConfidential && targetScope === 'shared'` 抑制生效；不改变 `extraCorrections` 与 seat-scope 既有语义。
- 回归：`tests/core/round4-r5-growth-dream-memory.spec.ts` 的 `BUG-807 value/representation/timing` 3 条 + `tests/host/round4-r5-dream-growth-host.spec.ts` 的 2 条 host timing。修前红：core 3 条全红（生成 1 条 shared `sleep-escalation`，含 `skillBody` 原文）、host 2 条红；修后绿（27/27）。
- 相邻 suite：同 BUG-806 全量复跑（core 23/23、host 22/22、routes/brain 81/81、R3 27/27）。
