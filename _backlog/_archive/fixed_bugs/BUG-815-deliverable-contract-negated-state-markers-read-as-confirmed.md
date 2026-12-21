---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-815：交付契约终态标记不识别否定/待定措辞：`状态：待确认是否作废` → confirmed，待拍板项全丢

> 严重级别：P2（明确写「待主人拍板 / 待确认是否作废 / 待定稿」的交付物被判 confirmed → Matter 落 delivered，`extractPendingItems` 直接跳过全文，主理人看不到待拍板项）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r6-*.spec.ts 31/31 绿（修前 24 红） ｜ 去向：none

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

## 修好定义

- **值域**：`状态：未作废（待主人拍板）` / `状态：待确认是否作废` / `状态：待定稿` / `状态：非定稿` / `状态：未关档` 均 `isDeliverableClosedOrVoid === false` 且 `classifyDeliverableText === 'review'`（不再 confirmed）；`状态：待确认是否作废` 的待拍板项重新被 `extractPendingItems` 抽出。→ `tests/core/round4-r6-roster-matters.spec.ts` 的 `BUG-815 值域: negated / pending state markers are not confirmed and are not closed` 与 `BUG-815 值域: pending items of a negated-state deliverable are extracted again`。
- **表示**：英文否定/待定（`Status: not final` / `to be confirmed` / `unconfirmed` / `pending confirmation`）、全角冒号、markdown 粗体状态行得到同一非终态判定。→ 同文件 `BUG-815 表示: English negation, full-width punctuation and markdown wrappers share the verdict`。
- **时序**：状态行从 `已定稿`（confirmed）改为 `待定稿`（review）后分类翻转，重读文本能再次抽出待拍板项。→ 同文件 `BUG-815 时序: a state line moving from confirmed to pending flips back to review and re-extracts items`。
- **相反证据**：`已定稿` / `已作废` / `已关档` / `delivered`、`已定稿（非 draft 草稿，正式 confirmed）`、`已从 draft 阶段升级为定稿` 仍是 confirmed；正文提到「原方案已作废」仍不算 closed。→ 同文件 `BUG-815 相反证据: explicit confirmed and closed declarations stay terminal`；既有 `tests/core/brain-and-verify.spec.ts` 的交付契约用例继续绿。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/core/roster/deliverable-contract.ts` 新增 `NEGATED_TERMINAL_CN_RE` / `NEGATED_TERMINAL_EN_RE` 与 `stripNegatedTerminalMarkers`：`isDeliverableClosedOrVoid` 在剥离否定/待定终态词后再测 `CLOSED_STATE_RE`；`classifySnippet` 在剥离后的文本上测 `CONFIRMED_RE`，有否定/待定终态词但无正向终态时返回 `review`（不再 undefined → delivered）。
- 回归：`tests/core/round4-r6-roster-matters.spec.ts` 的 4 个 `BUG-815` it（修前全红 → 修后绿）+ 1 个相反证据（本来就绿）。修前 5 文件 24 红 / 7 绿，修后 31/31 绿；全量 core 57 files / 407 tests 绿，相邻 host 绿。
