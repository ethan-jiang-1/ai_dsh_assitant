---
status: 已修
severity: P1
opened: 2026-12-25
source: audit
classes: [M5]
---

# BUG-1041：`computeDeterministicLosslessClean` 不幂等——同一文件连续两次 DREAM 自动整理会再删一层

> 严重级别：P1（契约是「strictly narrow deterministic lossless clean」，连续跑两次结果不同：pass1 删重复 child、pass2 再删重复 parent；DREAM 每次运行都会对同一文件再算 autoClean，属静默多删）｜发现：2026-12-25（Round-8 对抗审计 · r8-brain-knowledge）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
对最小输入 `- z\n  - child\n- z\n  - child\n` 连续两次调 `computeDeterministicLosslessClean('shared/MEMORY.md', …)`，打印 `changed`/`nextText`；再跑随机 fuzz 看固定点是否成立。

## 现象与现场证据
`pnpm exec tsx runtime/tmp/scratch/round8/r8-brain-knowledge/probe-misc.ts` 前 3 行：

```
IDEMPOTENCE original= "- z\n  - child\n- z\n  - child\n"
pass1 changed= true "- z\n  - child\n- z\n"
pass2 changed= true "- z\n  - child\n"
```

（pass1 删掉第二个 `  - child`；pass2 再删掉第二个 `- z`。）`fuzz-clean-idem.ts` 在 seed 501/1016/1161/1566/1667 复现。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/core/dream/clean-and-patch.ts:155-172` 的去重 key 是 `(currentSection, parentPath(text), normalizedText)`；两条 `- z` 文字相同，两个 `  - child` 也同 key。pass1 因第二个 `- z` 仍 `ownsChildren` 而保留它，但它的 child 被当重复删掉；pass2 该 `- z` 不再 ownsChildren，于是作为重复被删。`ownsChildren` 的保留策略与「同 key 去重」在下一轮不收敛。DREAM 每次运行都会调它（`host/dream-coordinator.ts:1026`）。

## 复现
1. `pnpm exec tsx runtime/tmp/scratch/round8/r8-brain-knowledge/probe-misc.ts`（前 3 行）。
2. 或：`computeDeterministicLosslessClean('shared/MEMORY.md', '- z\n  - child\n- z\n  - child\n')` 连续两次 → 两次都 `changed: true`。
3. 随机 fuzz：`pnpm exec tsx runtime/tmp/scratch/round8/r8-brain-knowledge/fuzz-clean-idem.ts`。

## 修复方案（候选，未选定）
- 方案 A：把「同 key 重复 + ownsChildren」的两条 `- z` 当作一对一起保留/一起删（即发现重复父项时，连同它的重复 child 整组去重），使 pass1 一次收敛。代价：中，改 key/分组逻辑 + 重跑 BUG-931/972 矩阵。
- 方案 B：明确把 clean 定义为「单次运行后再次运行不再变化」：在返回前对 `nextText` 再跑一遍（固定点），并把它当 `nextText`。代价：小改，但会多删（同 A 的效果）且要保证 undo patch 覆盖两轮。
- 方案 C：把 `ownsChildren` 保留的重复项排除在 `seenBullets` 登记之外，下一轮再看。代价：只改变顺序，仍不幂等；不推荐。

## 修好定义
- 值域：`- z\n  - child\n- z\n  - child\n` 一次调用即收敛到 `- z\n  - child\n`，第二次 `changed:false`；undo 经 `applyInverseLinePatch` 可还原原文。`tests/core/dream-core.spec.ts` 的「auto-clean is a fixed point ...」覆盖。
- 表示：`runDeterministicCleanPass` 单遍 + 外层循环到固定点；`linePatch` 一次从原 text 到终 text 计算，覆盖全部 pass。
- 时序：连续两次自动整理不再二次删层（幂等）。
- 相反证据：旧 BUG-931/972 只锁去重与 undo，未断言幂等；无旧测试要求第二轮继续删。
- 升维：单遍 `ownsChildren` 保留策略与同 key 去重不收敛，必须按固定点求解。
- L1重构：`computeDeterministicLosslessClean` 统一循环到固定点并一次生成 linePatch。
