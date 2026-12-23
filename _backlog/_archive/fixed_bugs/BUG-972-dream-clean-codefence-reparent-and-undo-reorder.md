---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-972：`computeDeterministicLosslessClean` 篡改代码围栏并重挂嵌套子项；`applyInverseLinePatch` 破坏合并/占位行撤销往返

> 严重级别：P1（确定性“无损”清理实际会删改代码块与破坏嵌套归属；30 天行级撤销产生错序）｜发现：2026-12-23（Round-7 对抗审计 · Squad 2 · Dream）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（42c9d3c4）检出 6 项问题并已全部原地修绿（76/76 + 10/10）｜去向：none

## 抓法
RE-31 代数往返 PBT（`undo(clean(doc)) === doc`、`undo(merge(doc)) === doc`）+ 代码围栏/嵌套探针。

## 现象与现场证据
- `codeFence changed: true removed: [ '- item' ]`（围栏内重复 `- item` 被删）。
- `nestedReparent changed: true nextText: "- Note A\n- Note B\n  - child B\n  - child of second A\n"`（第二个 `- Note A` 被删后其子项被挂到 `- Note B` 下）。
- `placeholder roundtrip exact? false`（3 条占位行被移到文末）。
- `merge roundtrip exact? false undone: "- A\n- C\n- B\n"`（非相邻合并 `['- A', '- C']` 撤销后顺序乱掉）。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/core/dream/clean-and-patch.ts:53-135` 未跟踪 `` ``` ``/`~~~` 围栏且删除重复父项时不检查是否有缩进子项；`applyInverseLinePatch`（229-290 行）将非相邻 `removedLines` 全部插在 `Math.min(...matchedIndices)` 处，且在删除分支剥离全部 `（当前无记录）` 后追加至文件尾。

## 复现
1. 传含 `\`\`\`md\n- item\n- item\n# heading\n- item\n\`\`\`` 的文档给 `computeDeterministicLosslessClean` → 删围栏内行。
2. 传非相邻重复父项带不同子项 → 子项被错误挂到前一个兄弟下。
3. 合并 `['- A', '- C']` 后调用 `applyInverseLinePatch` 撤销 → 返回 `'- A\n- C\n- B\n'`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：清理器跟踪代码围栏且拒绝去重带子项的父行；`MemoryLinePatch` 向后兼容增加 `hunks` 分块索引（或非相邻合并改用快照回退）。（代价：需小幅扩展 patch schema。）
- 方案 B：不改 schema，禁止 `merge` 合并非相邻目标，并加围栏/子项保护。（代价：零 schema 变动，但限制跨行合并。）
## 修好定义
- 值域：CommonMark `^[ ]{0,3}` 代码围栏内行与带缩进子项的父行严禁删除/重挂（`tests/core/dream-guard-matrix.spec.ts` BUG-972）。
- 表示：`MemoryLinePatchWithHunks` 向后兼容保存位置 `hunks`；`resolveHunkStart` 优先上下文 `(prevLine, nextLine)` 与临近 `expectedPos`，避免误回滚顶部重复行。
- 时序：占位行清理与非相邻 `merge` 经 JSON 往返后 `applyInverseLinePatch` 精确还原原文。
- 相反证据：既有 `dream-core.spec.ts` 与 `host/memory-write-facade.ts` 兼容通过。
