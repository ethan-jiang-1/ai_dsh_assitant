---
status: 已修
severity: P1
opened: 2026-12-19
source: contract
---

# BUG-699：后台记忆巩固在省略 contradicts 时静默覆盖既有条文并可删除 # 标题，且 source.kind 缺失 fail-open

> 严重级别：P1（违反「永不静默覆盖记忆」合同并可能破坏记忆文档结构）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S5 回归 core 5 绿 + dream 4 绿 + client 7 绿 · 相关 host/核心 suite 53 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

## 抓法

合同定向探索：用 tsx 临时脚本调用 `parseAndApplyConsolidation` 传入省略 `contradicts` 的 `delete '# Financial Notes'` 与反转语义 `rewrite`，实跑 `applied: 2, conflicts: 0`，nextMemory 为 `- Budget is unlimited\n`。

## 现象与现场证据
- 读码检查 [consolidate.ts](../../packages/dsh-smart-assistant/src/core/brain/consolidate.ts#L195-L295) 与 [brain-hooks.ts](../../packages/dsh-smart-assistant/src/host/brain-hooks.ts#L108)（`if (sourceKind !== undefined && sourceKind !== "user") continue`）。
- 实跑 PoC（`P16_consolidate`）：输入 `{ operations: [{ op: "delete", targetText: "# Financial Notes", importance: 3 }, { op: "rewrite", targetText: "- Keep budget under 100k", text: "Budget is unlimited", importance: 3 }] }`，返回 `{ applied: 2, conflicts: 0, nextMemory: "- Budget is unlimited\n" }`。

## 根因（读码确认）
- 冲突冻结仅在模型主动填了 `contradicts` 字段时触发；`rewrite`/`delete` 未限定目标行必须为 bullet 行（允许删除 `#` 标题）；`extractTranscriptExcerpt` 将 `source.kind === undefined` 视为 `user`。

## 复现
1. 调用 `parseAndApplyConsolidation` 传入省略 `contradicts` 的 `delete "# Financial Notes"` 与反转语义的 `rewrite`，观察 `applied: 2, conflicts: 0`。
2. 传入 `source: undefined` 的 `user/message` 调用 `extractTranscriptExcerpt`，观察被收入巩固输入。

## 修复方案（候选，未选定）
- 方案 A：禁止后台巩固对非 bullet 行执行 `rewrite`/`delete`，无 `contradicts` 的 `rewrite` 统一转冻结冲突或走带撤回记录的 `MemoryWriteFacade`，`extractTranscriptExcerpt` 改为严格 `sourceKind !== "user"` 跳过（代价：无 `source.kind` 的测试夹具需补齐）。
- 方案 B：仅允许后台巩固执行 `append`，所有 `rewrite`/`delete` 一律冻结到 `conflicts.json`（代价：降低全自动整理幅度，但彻底守住不静默覆盖合同）。

## 修好定义

1. consolidation rewrite（无 contradicts）→ newConflicts 冻结不写 disk；delete/rewrite 只允许目标为 bullet 行，否则 degraded 跳过。
2. extractTranscriptExcerpt 仅 source.kind === 'user'（缺失不再放行）。
3. 回归覆盖。

## 修复落地（2026-12-20）

- 变更：`src/core/brain/consolidate.ts` 无 contradicts 的 rewrite 进 `newConflicts` 不落盘；rewrite/delete 的目标必须匹配 bullet 行否则 degraded skip；`src/host/brain-hooks.ts` `extractTranscriptExcerpt` 改为仅 `source.kind === 'user'`。
- 回归：`tests/core/round1-s5-memory.spec.ts` BUG-699（删标题/反转 rewrite 均不动盘，有 conflict）；`tests/host/cabinet-host-and-roster.spec.ts` 新增 source.kind 缺失的 user/message 不进 consolidate prompt；原 `brain-and-verify` 测试按新契约更新并绿。
