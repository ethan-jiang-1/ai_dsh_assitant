---
status: 排查中
severity: P1
opened: 2026-12-19
source: contract
---

# BUG-699：后台记忆巩固在省略 contradicts 时静默覆盖既有条文并可删除 # 标题，且 source.kind 缺失 fail-open

> 严重级别：P1（违反「永不静默覆盖记忆」合同并可能破坏记忆文档结构）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：排查中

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
