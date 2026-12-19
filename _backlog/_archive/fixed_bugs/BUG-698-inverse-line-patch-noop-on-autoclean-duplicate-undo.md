---
status: 已修
severity: P1
opened: 2026-12-19
source: contract
---

# BUG-698：applyInverseLinePatch 撤销 auto_clean 重复行清理时静默变成 no-op 却返回 ok: true

> 严重级别：P1（用户点击撤销重复行清理毫无效果却收到成功提示）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S5 回归 core 5 绿 + dream 4 绿 + client 7 绿 · 相关 host/核心 suite 53 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

## 抓法

合同定向探索：用 tsx 临时脚本调用 `applyInverseLinePatch('- keep me\n', { insertedLines: [], removedLines: ['- keep me'] }, 'USER.md')`，实跑返回 `{ ok: true, nextText: '- keep me\n' }`（静默 no-op）。

## 现象与现场证据
- 读码检查 [clean-and-patch.ts](../../packages/dsh-smart-assistant/src/core/dream/clean-and-patch.ts#L242-L255)。
- 实跑 PoC（`P15_inverse_dup`）：`applyInverseLinePatch("- keep me\n", { insertedLines: [], removedLines: ["- keep me"] }, "USER.md")` 返回 `{ ok: true, nextText: "- keep me\n" }`。

## 根因（读码确认）
- `auto_clean` 删除的是重复行（磁盘必然保留另一条相同行），而 `applyInverseLinePatch` 纯删除分支用 `existingSet` 过滤掉了磁盘上已存在的行，导致撤销被过滤成空数组并返回伪成功。

## 复现
1. 对含两行相同 `- keep me` 的 `USER.md` 执行 `auto_clean`。
2. 调用 `applyInverseLinePatch` 撤销该 patch，观察返回 `ok: true` 但文件仍只有一行。

## 修复方案（候选，未选定）
- 方案 A：在 `MemoryLinePatch` 记录重复行频次或 `allowDuplicates: true`，纯删除撤销不再用 `existingSet` 去重（代价：需靠 `op.status` 幂等锁防止重复撤销插入）。
- 方案 B：对 `auto_clean` 撤销优先使用 `beforeSnapshot` 行级合并，并在 `nextText === currentText` 时返回 `{ ok: false, reason: "noop" }`（代价：略增合并逻辑）。

## 修好定义

1. 纯删除 inverse patch 重新插入 removedLines（不再用 existingSet 去重），duplicate auto_clean 撤销真的恢复重复行；nextText===current 时返回 noop 而不是 ok。
2. 回归覆盖。

## 修复落地（2026-12-20）

- 变更：`src/core/dream/clean-and-patch.ts` `applyInverseLinePatch` 纯删除分支不再用 `existingSet` 过滤，总能补回 removedLines；`nextText === currentText` 时返回 `reason: 'noop'`。
- 回归：`tests/core/round1-s5-memory.spec.ts` BUG-698：auto_clean 重复行撤销后两条 `- keep me` 恢复、其它行仍在。
