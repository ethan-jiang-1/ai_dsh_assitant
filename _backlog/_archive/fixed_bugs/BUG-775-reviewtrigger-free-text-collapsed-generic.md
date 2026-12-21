---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-775：reviewTrigger 是自由文本却被当枚举本地化：未知英文一律压成「按计划复审」，真实复审时机被抹掉

> 严重级别：P2（记忆复审时机是自由文本 `reviewTrigger?: string`（≤60 字），模型给的英文自由文本在 zh 界面被替换成泛化句，丢失「何时复审」的事实）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/client/round4-r9-*.spec.ts + tests/core/round4-r9-i18n.spec.ts 13/13 绿（修前 11 红） ｜ 去向：none

## 抓法

Round-3 中文化修复邻格（BUG-756 把 `reviewTrigger` 的英文枚举本地化、BUG-763 已确立「自由文本不得压成泛化枚举」）：对照 `core/types.ts:120`、`core/brain/proposals.ts:304` 与工具 schema `host/brain-hooks.ts:262` 的字段语义，实跑 `localizeReviewTrigger`。

实跑：

```
pnpm exec tsx -e "import {localizeReviewTrigger} from './packages/dsh-smart-assistant/src/client/contract/i18n-labels.ts'; console.log(localizeReviewTrigger('when Q4 budget is reviewed','zh')); console.log(localizeReviewTrigger('quarter','zh'))"
```

## 现象与现场证据

- 输出：`按计划复审` / `每季度`。
- `core/types.ts:120`：`readonly reviewTrigger?: string`（自由文本，不是闭集）。
- `core/brain/proposals.ts:304`：`trimTo(input.reviewTrigger, 60)` 直接收任意文本；`host/brain-hooks.ts:262` 的 `remember_preference` 工具参数 description 写的是「When this should be re-examined (e.g. 下季度预算复核时). Required for assumption-like memories.」→ 自由文本是正常输入。
- `src/client/contract/i18n-labels.ts:304-309` 的 `localizeReviewTrigger`：只认 12 个英文枚举键（quarter/monthly/…），其余英文一律 `return '按计划复审'`。
- 既有测试 `tests/core/round3-r6-localization.spec.ts:49` 反而把丢失行为写成了期望：`expect(localizeReviewTrigger('Q4 planning', 'zh')).toBe('按计划复审')`。同一轮的 BUG-763 对 `scope` 自由文本已改为原样保留（`localizeMemoryScope` 不再返回「通用」）。

## 根因（读码确认）

- 把自由文本字段当闭集枚举做映射：未命中映射时 fallback 成泛化句而不是保留原文。与 BUG-763 是同一根因的邻格（同一文件、同一轮修复，只修了 scope 没修 reviewTrigger）。

## 复现

1. 调 `localizeReviewTrigger('when Q4 budget is reviewed', 'zh')`（或 UI 里一条 `reviewTrigger` 为英文自由文本的记忆提案）。
2. 期望显示原文（或至少保留关键内容），实际得到「按计划复审」——「Q4 预算复核」的信息消失。
3. 对照 `localizeMemoryScope('Q4 planning','zh')` 已按 BUG-763 保留原文。

## 修复方案（候选，未选定）

- 方案 A：未命中枚举映射时原样返回 `raw`（与 BUG-763 的 `localizeMemoryScope` 对齐），并改掉 `round3-r6-localization.spec.ts:49` 的旧断言（写明依据：reviewTrigger 是自由文本）。
- 方案 B：区分「已知枚举值」与「自由文本」，只在确认整串是已知枚举时本地化，其余走原文（代价：小）。
- 方案 C：把 reviewTrigger 改成真正的闭集枚举（代价：改数据模型/工具 schema/存量数据，较大）。

## 修好定义

- 值域：已知英文枚举（大小写/首尾空白容错）→ 本地化；未知英文自由文本（含整句）→ 原样返回；中文原样；`lang === 'en'` 原样；空串原样。`it()`：`BUG-775 unknown reviewTrigger free text is preserved while known enum values stay localized`。
- 表示：只有命中 `REVIEW_TRIGGER_ZH` 的整串才视为枚举，其余不再映射成「按计划复审」；与 BUG-763 的 `localizeMemoryScope` 同一「未知即原文」语义。`it()`：同上（`quarter` / `quarterly` / `Quarter ` 命中，`when Q4 budget is reviewed` / `Q4 planning` 原文）。
- 时序：纯函数、无状态 — 不适用。
- 相反证据：`tests/core/round3-r6-localization.spec.ts` 的 `BUG-756 reviewTrigger enum is localized; free text is kept verbatim (BUG-775)`（旧断言 `Q4 planning → 按计划复审` 按合同改写成原文，依据：`core/types.ts` 的 `reviewTrigger?: string` 是自由文本，工具 schema 也收任意文本）；同文件 `BUG-763 unknown free-text memory scope is preserved, not collapsed to 通用` 继续绿。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/client/contract/i18n-labels.ts` — `localizeReviewTrigger` 未命中枚举映射时 `return raw`（不再回落「按计划复审」）。
- 回归：`tests/core/round4-r9-i18n.spec.ts` 的 `BUG-775 ...`。修前红：`expected '按计划复审' to be 'when Q4 budget is reviewed'`；修后绿（该文件 2/2）。
- 旧断言改写：`tests/core/round3-r6-localization.spec.ts` 的 BUG-756 it 改为自由文本保留原文，并写合同依据（reviewTrigger 是自由文本，见 `core/types.ts`、`host/brain-hooks.ts`）。
- 相邻：`round3-r6-localization` 8/8、`chinese-locale-purity` 4/4 绿。
