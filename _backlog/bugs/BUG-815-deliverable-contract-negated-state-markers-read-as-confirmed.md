---
status: 排查中
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-815：交付契约终态标记不识别否定/待定措辞：`状态：待确认是否作废` → confirmed，待拍板项全丢

> 严重级别：P2（明确写「待主人拍板 / 待确认是否作废 / 待定稿」的交付物被判 confirmed → Matter 落 delivered，`extractPendingItems` 直接跳过全文，主理人看不到待拍板项）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

表示轴：`deliverable-contract.ts:16-33` 的 CLOSED_STATE_RE / CONFIRMED_RE 是无边界子串匹配，没有否定/将来时上下文；直调 classifyDeliverableText / extractPendingItems。

```
pnpm exec tsx runtime/tmp/scratch/round4/roster/probe-deliverable-negation.ts
```

## 现象与现场证据

```
"状态：未作废（待主人拍板）" closed= true classify= confirmed pending= []
"状态：待确认是否作废" closed= true classify= confirmed pending= []
"状态：待定稿" closed= false classify= confirmed pending= []
"状态：非定稿" closed= false classify= confirmed pending= []
"状态：未关档" closed= true classify= confirmed pending= []
```

- `deliverable-contract.ts:57-62` 的 `isDeliverableClosedOrVoid`；`:82-90` 的 `classifyDeliverableText`。`待确认是否作废` 里的「作废」、`待定稿` 里的「定稿」命中；closed 分支先于 review 判断。
- 相反证据：`tests/core/brain-and-verify.spec.ts:736-754` 只断言 `archived` 状态 + 关档 banner → closed，并要求「提到旧方案作废」不算 closed；没有否定状态行用例。合同 data-model 的措辞是「文件自述已定稿/已交付/已关档作废」——「已」是过去式。

## 根因（读码确认）

- closed 判定从子串存在即成立，没识别「未/非/待/是否/尚未」等否定与提问上下文。

## 复现

1. `classifyDeliverableText('状态：待确认是否作废\n\n## 待主人拍板\n- 预算档位：A/B')` → confirmed。
2. `extractPendingItems([同文本])` → []（isDeliverableClosedOrVoid 为 true 直接 continue）。
3. `classifyDeliverableText('状态：待定稿')` / `'状态：非定稿'` → confirmed。

## 修复方案（候选，未选定）

- 方案 A：给 CLOSED_STATE_RE/CONFIRMED_RE 增加中文否定前缀守卫（未|非|待|是否|尚未）（代价：正则更复杂，需全量补测）。
- 方案 B：显式状态行先规范化，closed 仅认「已/确认」前缀（代价：可能影响既有 452 用例）。
- 方案 C：closed 判定改为「状态行值的主词是 closed」（anchored enum），其余落 review（代价：英文自由文本兼容性）。
