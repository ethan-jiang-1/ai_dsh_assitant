---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-246：`enqueueConflict` 对已解决过的相同矛盾重复入队并生成碰撞的重复 `id`

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. 在记忆冲突冻结队列（`shared/conflicts.json`）中，若用户先前曾对一条矛盾做出裁决（如选择「保留原样」`keep_existing`），后续后台巩固或 `remember_preference` 再次提出同一对旧/新断言时：
   - `enqueueConflict` 用确定性哈希计算 `id = cfl-${sha256(targetFile|existingNorm|proposedNorm)}`，但去重条件只检查 `c.status === 'pending'`；
   - 因此不会跳过，也不会生成唯一新 ID，而是直接往 `conflicts.json` 追加一条与历史已决记录 **`id` 完全相同**的新对象。
2. 后续调用 `resolveConflict(conflicts, conflictId, ...)` 会按 `entry.id === conflictId` 同时覆盖历史记录与新记录，前端列表也会产生重复 React `key`。

## 复现线索

1. 源码位置：[conflicts.ts](../../../packages/cabinet-core/src/brain/conflicts.ts#L102-L127)：
   - 第 102 行：`const id = \`cfl-\${createHash('sha256').update(\`\${input.targetFile}|\${existingNorm}|\${proposedNorm}\`).digest('hex').slice(0, 10)}\``；
   - 第 103 行：`if (conflicts.some(c => c.id === id && c.status === 'pending')) return conflicts`；
   - 第 124–126 行：`conflicts.map(entry => entry.id === conflictId ? ... : entry)`。

## 修复方案（候选，未选定）

- 在出现过相同确定性哈希时追加唯一后缀/版本号（或原地重开/生成唯一随机 ID 并以内容三元组判重 `pending` 条目），保证 `conflicts.json` 内 `id` 全局唯一。

## 修好定义

- 按 Slice 3 根因收紧安全围栏、IFC 污点血缘、记忆防投毒、文件脑并发及内置技能/人设边界，补齐对抗测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 3）
- 关联验证套件：[ifc-and-calc.spec.ts](../../../tests/core/ifc-and-calc.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)
- 验证结果：`pnpm test:spec` + `pnpm eval -- --mode replay --metamorphic` (25/25 `pass^3=1.000`)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
