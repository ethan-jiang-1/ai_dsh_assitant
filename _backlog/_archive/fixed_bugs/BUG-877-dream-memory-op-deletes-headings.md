---
status: 已修
severity: P2
opened: 2026-12-22
source: audit
---

# BUG-877：DREAM 的 `applyMemoryOperation` 可按 targetLines 删除/改写 `#` 标题：bullet-only 守卫只加在 consolidate 一侧

> 严重级别：P2（DREAM 提案可把 `# 共享记忆` 标题删掉或改写成 bullet；consolidate 的 BUG-699 守卫没有覆盖同模块的 DREAM 路径）｜发现：2026-12-22（Round-5 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round5-s8-memory-boundaries.spec.ts 23/23 绿（修前 13 红），fresh-context 对抗复核 PASS ｜ 去向：none

## 抓法

Round-5 值域/边界探针：对 `applyMemoryOperation` 直接喂 `targetLines:['# 共享记忆']` 的 delete / rewrite，对照 `consolidate.ts` 已钉住的「只作用 bullet 行」不变量。

```
node_modules/.bin/tsx runtime/tmp/scratch/round5/leftovers/probe-core-boundaries.ts
```

## 现象与现场证据

```
C1-delete-heading {"ok":true,"changed":true,"nextText":"\n- 规则一\n"}
C1-rewrite-heading {"ok":true,"changed":true,"nextText":"- 新规则\n\n- 规则一\n"}
```

- 源码：`packages/dsh-smart-assistant/src/core/dream/clean-and-patch.ts:295-299` 的 `findTargetIndices` 先按 `line.trim() === trimmedTarget` 命中**任意**行（含 `#` 标题），再走 bullet 分支；`:342-350` 的 delete、`:353-382` 的 rewrite/merge 不再检查 `BULLET_RE`。对照 `core/brain/consolidate.ts:281-285` / `:309-314` 有 `!/^\s*[-*•]\s+/u.test(existingLine)` 守卫（BUG-699）。`core/dream/plan.ts:212-220` 的校验只查 `diskSet.has(l)`，标题也能过。
- 合同：`docs/contracts/security.md:22`「delete/rewrite 只作用 bullet 行不得删 `#` 标题」。

## 根因（读码确认）

`findTargetIndices` 的精确相等分支不要求 bullet；DREAM 侧少了 consolidate 的同一条守卫。

## 复现

1. 写 `shared/MEMORY.md` = `# 共享记忆\n\n- 规则一\n`。
2. `applyMemoryOperation(text, { operation:'delete', targetLines:['# 共享记忆'] }, 'shared/MEMORY.md')`（或 rewrite）。
3. 期望：非 bullet 行被拒（consolidate 如此）；实际 `{ok:true, changed:true, nextText:"\n- 规则一\n"}`，标题消失。

## 修复方案（候选，未选定）

- 方案 A：`findTargetIndices` 的精确相等分支也要求 `BULLET_RE.test(line)`（或加 `bulletOnly` 参数），与 consolidate 对齐。代价：DREAM 针对标题的 op 被降级为 degraded。
- 方案 B：在 `validateDreamModelOutput`（`plan.ts:212-220`）提前拒绝非 bullet targetLines。代价：其他 applyMemoryOperation 调用方仍需各自守。
- 方案 C：抽唯一 `isBulletTarget` 谓词两处共用。代价：小重构，长期最稳。

## 修好定义

- 值域：`applyMemoryOperation(current, {operation:'delete', targetLines:['# 标题']})` → `{ok:false}`，标题仍在。`it('BUG-877 值域: delete 标题不生效')`
- 表示：`findTargetIndices` 的 exact 命中也必须先满足 bullet 行（`BULLET_RE`），与 consolidate 的 bullet-only 守卫同义。`it('BUG-877 表示: rewrite 标题不生效')`
- 时序：合法 bullet 的 delete/rewrite 仍生效（控制项）。`it('BUG-877 时序: 合法 bullet 的 delete 仍生效')`
- 相反证据：`core/dream/consolidate.ts` 的 bullet-only 守卫；记忆操作只能动 bullet。
