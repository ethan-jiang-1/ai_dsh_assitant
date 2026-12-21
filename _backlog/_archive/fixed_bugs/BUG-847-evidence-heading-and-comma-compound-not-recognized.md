---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-847：证据标题拆分不认英文 `and`/逗号：`## Evidence and Sources` 下的引用整段不被收集

> 严重级别：P2（`isEvidenceHeading` 的分隔符集合只有 `&|＆|、|/|和|与|及`，与 BUG-802 的 memo 标题同类；`## Evidence and Sources` 不是证据节 → `citationsFromRecord` 返回 []，该节引用不参与 checkCitations）｜发现：2026-12-21（Round-4 修复 R4 邻格探针）｜状态：已修 ｜ 审查：agent — tests/core/round4-r4b-citations-heading.spec.ts 2/2 绿（修前 1 红） ｜ 去向：none

## 抓法

修 BUG-802（memo 复合标题 `and`）时的邻格：`core/verify/citations.ts:286-294` 的 `isEvidenceHeading` 用同构分隔符。探针 `runtime/tmp/scratch/round4/verify/probe6.ts` 末段。

```
pnpm exec tsx -e "import { citationsFromRecord } from './packages/dsh-smart-assistant/src/core/verify/citations.ts'; console.log(JSON.stringify(citationsFromRecord('## Evidence and Sources\n- data/q3.csv — Q3\n')))"
```

## 现象与现场证据

- 修前：`## Evidence and Sources` → `[]`；`## Evidence & Sources` → `[{"target":"data/q3.csv","claim":"Q3"}]`。
- `citations.ts:286-294` 的 `title.split(/\s*(?:&|＆|、|\/|和|与|及)\s*/u)` 无 `and`/逗号；`Evidence and Sources` 整串不命中 `EVIDENCE_HEADINGS_EXACT`（`evidence`）或中文前缀。
- 既有 `verify-gates` 的 citations 测试只用了 `## Evidence` / `## 证据` / `&` 写法。

## 根因（读码确认）

- 与 BUG-802 同一分隔符集合缺 `\band\b` 与逗号，导致复合证据标题不被识别、整节引用跳过检查。

## 复现

1. `citationsFromRecord('## Evidence and Sources\n- data/q3.csv — Q3\n')` → []（期望 1 条）。
2. 改成 `## Evidence & Sources` → 1 条。
3. 把同一标题放进交付物 `## Evidence and Sources` 的证据列表 → checkCitations 不检查其中引用。

## 修复方案（候选，未选定）

- 方案 A（已采）：`isEvidenceHeading` 的 split 补 `,|，|\band\b`（与 BUG-802 的 memo-gate 同口径）。

## 修好定义

- 值域：`Evidence and Sources` / `Evidence, Sources` / `证据 and 来源` / `Evidence & Sources` 都识别为证据节；`Options and Sources` 不识别。`tests/core/round4-r4b-citations-heading.spec.ts` 的两个 `it()`。
- 表示：`and`、逗号与 `&` 同判；`Evidence` 单独仍识别。
- 时序：纯同步扫描，无状态。
- 相反证据：既有 `verify-gates` 的 citations 测试（`## Evidence` / `## 证据` / `&`）继续绿。

## 修复落地（2026-12-21）

- 变更：`core/verify/citations.ts` 的 `isEvidenceHeading` split 正则补 `,|，|\band\b`。
- 回归：`tests/core/round4-r4b-citations-heading.spec.ts` 2 个 it（修前红 1 failed / 1 passed → 修后 2/2 绿）。
