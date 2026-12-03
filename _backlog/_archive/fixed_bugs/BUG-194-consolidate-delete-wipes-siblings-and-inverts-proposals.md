---
status: 已修
severity: P1
opened: 2026-12-03
---

# BUG-194：`consolidate` 删除操作仍用 `includes()` 误删全部兄弟记忆行，且不可信会话的 `delete`/专席私密草稿被 `brain-hooks` 反转为 `shared/MEMORY.md` 新增提案

> 严重级别：P1（记忆数据静默大面积丢失与删除语义反转成新增）｜发现：2026-12-03（Charter c3 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`consolidate.ts`](../../../packages/cabinet-core/src/brain/consolidate.ts#L240-L246) 在 `BUG-167` 后虽在注释中声明改用精确行删除，但第 `244` 行仍保留了 `&& !line.includes(targetText)`，导致删除一条含某短语的规则时会把整份 `MEMORY.md` 里所有提及该短语的无关条目一并删空；同时 [`brain-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts#L533-L547) 处理不可信会话巩固产出的 `pendingDrafts` 时忽略 `d.op`（包括 `'delete'`）与 `d.targetFile`（`advisors/<seat>/MEMORY.md`），一律硬编码写成对 `shared/MEMORY.md` 的新增待审提案。

## 现象与现场证据

2026-12-03 实跑 `runtime/tmp/explore-c3/repro-brain.ts` 与 `runtime/tmp/explore-c3/repro-host-tools.ts`：

```sh
npx tsx runtime/tmp/explore-c3/repro-brain.ts
npx tsx runtime/tmp/explore-c3/repro-host-tools.ts
```

实际输出：

```text
=== 2. parseAndApplyConsolidation delete wipes sibling lines ===
nextMemory after deleting "只做平台": ""

=== 4. consolidateSessionNow untrusted delete -> shared/MEMORY.md proposal ===
proposals changed? true
new proposals: [
  {
    "id": "mp-bc6cf131-8",
    "targetFile": "shared/MEMORY.md",
    "bullet": "**专长**：仅负责财报核对",
    "origin": "reflection",
    "untrustedContext": true,
    "status": "pending",
    "sessionId": "sess-fin-c3"
  }
]
```

## 根因（读码确认）

1. [`consolidate.ts`](../../../packages/cabinet-core/src/brain/consolidate.ts#L242-L245)：
   ```ts
   candidate = working
     .split(/\r?\n/)
     .filter(line => line.trim() !== targetText.trim() && !line.includes(targetText))
     .join('\n')
   ```
   `!line.includes(targetText)` 与预期恰好相反，任何包含 `targetText` 子串的兄弟行全部被过滤掉。
2. [`brain-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts#L533-L547)：`applied.pendingDrafts` 循环中未过滤 `d.op === 'delete'` 也未检查 `d.targetFile`，全部按 `targetFile: 'shared/MEMORY.md'` 推入 `addProposal`，把本来针对 `advisors/finance/MEMORY.md` 的删除指令反转成往 `shared/MEMORY.md` 追加一条规则的提案。

## 复现

1. 准备包含多行均提及 `"只做平台"` 的 `MEMORY.md`，调用 `parseAndApplyConsolidation` 执行 `{ op: 'delete', targetText: '只做平台' }` → 全部 3 行被清空为 `""`。
2. 标记 `finance` 会话为不可信并调用 `consolidateSessionNow`，让模型返回 `{ op: 'delete', targetText: '- **专长**：仅负责财报核对', importance: 4 }` → 观察 `shared/memory-proposals.json` 多出一条向 `shared/MEMORY.md` 新增 `**专长**：仅负责财报核对` 的 `pending` 提案。

## 修复方案（候选，未选定）

- **方案 A（`consolidate` 改为仅删单条精确匹配行 + `brain-hooks` 过滤非全局 `append` 草稿）**：
  - 在 `consolidate.ts` 中删除第一条精确匹配（`line.trim() === targetText.trim()` 或核心 bullet 正文归一化相等，绝不按子串整表删）；
  - 在 `brain-hooks.ts` 仅对 `d.op !== 'delete'` 且目标归属 `USER.md` / `shared/MEMORY.md` 的草稿生成 `memory-proposals.json` 提案，专席私密草稿或删除草稿保留在 `pending-drafts.md`。
  - **代价**：改动聚焦、不扩大 `MemoryProposalRecord` 模型；不可信专席自身的删除巩固仍需在面板或私密草稿中由人工处理。
- **方案 B（为 `MemoryProposalRecord` 扩充 `op: 'append' | 'delete'` 与 `advisors/<seat>/MEMORY.md` 目标）**：
  - **代价**：需同步改写 `cabinet-routes.ts` 与前端记忆面板渲染及交互，范围显著大于方案 A。

## 修好定义

1. `consolidate` `delete` 仅删除目标条目精确匹配行（`isTargetLine`），不误伤前缀/子串相同的兄弟行；
2. 不可信会话 `pendingDrafts` 中的 `delete` 动作与私有文件写入均被隔离跳过，绝不反转为新增 `pending` 记忆提案。

## 验收证据

- [consolidate.ts](../../../packages/cabinet-core/src/brain/consolidate.ts) · [brain-hooks.ts](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts): 修复精确删行判定并跳过 `d.op === 'delete'` 与私有文件 draft 提案生成。
- [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [real-loop-replay-and-chaos.spec.ts](../../../tests/host/real-loop-replay-and-chaos.spec.ts): 新增 BUG-194 兄弟行保护及不可信删除防反转实测。
