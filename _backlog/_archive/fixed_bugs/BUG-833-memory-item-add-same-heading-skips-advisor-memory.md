---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-833：`memory-item add` 同标题冲突保护只覆盖 USER.md / shared/MEMORY.md：advisor 席位 MEMORY.md 的同标题新条会静默替换既有条（200）

> 严重级别：P2（通过已允许的 advisors/<id>/MEMORY.md 目标，memory-item add 的同标题新条不会 409 same_heading_conflict，而是由 applyMemoryBullet 同标题原地替换静默覆盖既有常驻条；同一 API 对 USER.md 则 409）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/host/round4-r7-*.spec.ts 8/8 绿（修前 8 红） ｜ 去向：none

## 抓法

表示轴 / 双路径差分：`isEditableMemoryOnlyKey` 允许 advisors/<id>/MEMORY.md，但冲突检查条件只写 USER.md/shared/MEMORY.md；直调路由。

```
cd runtime/tmp/scratch/round4/routes && pnpm exec tsx probe-advisor-sameheading.ts
```

## 现象与现场证据

```
add1 advisor -> 200 changed true
add2 advisor same heading -> 200 errorCode  changed true
advisor memory now: "... - **沟通偏好**：完全相反\n"
USER.md same heading -> 409 errorCode same_heading_conflict
```

- `host/routes/brain-routes.ts:450`：`if (itemAction === 'add' && replaces === undefined && (canonicalKey === 'USER.md' || canonicalKey === 'shared/MEMORY.md'))`。
- `:421` 的 isEditableMemoryOnlyKey 允许 `advisors/<id>/MEMORY.md`；`core/brain/proposals.ts:94-150` 的 applyMemoryBullet 同标题 replaceIdx 原地替换。
- 相反证据：`dream-coordinator-and-facade.spec.ts:765-775` 只测 USER.md 同标题 409；`cabinet-routes.spec.ts` 未覆盖 advisor MEMORY.md 的 memory-item 路径。

## 根因（读码确认）

- 可编辑 memory 文件集合（USER.md / shared/MEMORY.md / advisors/*/MEMORY.md）与冲突保护集合不一致，少了一个分支。

## 复现

1. `POST /api/cabinet.memory-item {action:'add', targetFile:'advisors/secretary/MEMORY.md', bullet:'**沟通偏好**：先给结论'}` → 200。
2. 再 add 同 target 同标题、bullet 不同 → 200（不是 409），文件里只剩新条。
3. 对照 targetFile:'USER.md' 同标题 → 409 same_heading_conflict。

## 修复方案（候选，未选定）

- 方案 A：把冲突检查的 key 条件扩为 isEditableMemoryOnlyKey(canonicalKey)（代价：advisor memory 的 UI 尚无冲突确认条）。
- 方案 B：明确 advisor memory 同标题替换是设计并文档写清，响应回传 replacedLine 供 UI 提示（代价：只是明确预期）。
- 方案 C：给 advisor memory 也接 same_heading_conflict 流程 + 前端确认（代价：前端改动）。

## 修好定义

- **值域**：`tests/host/round4-r7-inbox-memory-routes.spec.ts` → `BUG-833: memory-item add rejects a same-heading conflict for advisor MEMORY.md`。`advisors/secretary/MEMORY.md` 同标题新条 → 409 `same_heading_conflict`，文件保留第一条、不含新条；`USER.md` 同标题对照仍 409；显式 `replaces` 仍绕过冲突检查（旧行为）；`edit` / `delete` 不受影响（旧行为）。
- **表示**：不适用——目标键先经 `resolveEditableBrainKey` 规范（trim）后判定，同标题比较沿用 `findConflictingLine` 既有规范化；本修只把已允许的 advisor MEMORY.md 键纳入同一保护集合，无新增别名语义。
- **时序**：同一 `it()`：首次 add 200 → 第二次同标题不同内容 409，磁盘文件仍只有首次条（无静默覆盖）；随后对 `USER.md` 的对照仍按既有 409 行为。
- **相反证据**：`tests/host/dream-coordinator-and-facade.spec.ts > serves /api/cabinet.dream, /api/cabinet.memory-item (with 409/undo/manual_edit provenance), and /api/cabinet.state metrics`（USER.md 同标题 409）；`tests/host/cabinet-routes.spec.ts > S3 routes: /api/cabinet.state extensions, memory-proposal confirm/revert/dismiss, seat-direct lazy wake, and live inbox-watcher + relocate + teardown`。

## 修复落地（2026-12-21）

变更：
- `packages/dsh-smart-assistant/src/host/routes/brain-routes.ts`：`handleMemoryItem` 的 add 同标题冲突检查条件由 `canonicalKey === 'USER.md' || canonicalKey === 'shared/MEMORY.md'` 扩为 `isEditableMemoryOnlyKey(canonicalKey)`（覆盖 `advisors/<id>/MEMORY.md`）。

回归：
- `tests/host/round4-r7-inbox-memory-routes.spec.ts > BUG-833: memory-item add rejects a same-heading conflict for advisor MEMORY.md`：修前红（`expected 200 to be 409`）→ 修后绿。
- 相邻 suite：同 BUG-827 的 12 文件 93 passed。
