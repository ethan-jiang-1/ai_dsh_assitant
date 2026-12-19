---
status: 排查中
severity: P1
opened: 2026-12-19
source: contract
---

# BUG-698：applyInverseLinePatch 撤销 auto_clean 重复行清理时静默变成 no-op 却返回 ok: true

> 严重级别：P1（用户点击撤销重复行清理毫无效果却收到成功提示）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：排查中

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
