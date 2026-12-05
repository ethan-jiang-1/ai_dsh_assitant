---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-421：确认待定记忆提案（`POST /api/cabinet.memory-proposal`）绕过冲突检测与不可信双确认，直接静默覆盖既有长期规矩

> 严重级别：P1（直接击穿核心记忆安全护栏：带外联污点的记忆提案或「记住这条」只需在输入栏点一下「确认」，即可跳过 `conflicts.json` 差异对比与不可信二次确认，静默篡改 `USER.md` / `shared/MEMORY.md` 既有规则）｜发现：2026-12-05（读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm cdp:journeys`（8/8） + `pnpm walk:dirty`（全绿） + live CDP 实机探针全绿｜去向：none
> 可关闭：是

## 现象与现场证据
- 正常干净会话中，若模型调用 `remember_preference` 写入与 `USER.md` / `shared/MEMORY.md` 同标题但内容不同的规矩，`brain-hooks.ts` 会通过 `findConflictingLine` 拦截并冻结成一条 `MemoryConflict` 差异卡，要求管理者看清「原规矩 vs 新规矩」后再裁决（外部污点源还必须走勾选双确认弹窗 `NRiskConfirm`）。
- 但在**受外部网页污染（web-tainted）的会话**中，系统反而跳过了冲突检测：提案以仅展示 32 字截断预览的 `记住「…？」` 单行胶囊浮在输入栏上方，用户点一次「确认」后，后端直接就地覆盖掉 `USER.md` 中同标题的既有长期规矩——**零 Diff 展示、零冲突队列、零外部不可信双确认**。

## 根因（读码确认）
- [`packages/dsh-smart-assistant/src/host/brain-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts) 第 299–356 行：`if (taint.untrustedInput)` 分支在第 299–323 行提前 `return` 将提案入队 `memory-proposals.json`，**抢在第 330 行 `findConflictingLine(currentText, norm.bullet)` 之前退出**。
- [`packages/dsh-smart-assistant/src/host/cabinet-routes.ts`](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts) 第 1127–1151 行：`handleMemoryProposal` 处理 `action === 'confirm'` 时没有调用 `findConflictingLine`，直接把 `target.bullet` 交给 `applyMemoryBullet`。
- [`packages/cabinet-core/src/brain/proposals.ts`](../../../packages/cabinet-core/src/brain/proposals.ts) 第 126–147 行：`applyMemoryBullet` 即使在 `replaces` 未指定时，只要发现 `extractBulletHeading(norm.bullet)` 与文件中某行标题相同，就直接 `updatedLines[replaceIdx] = line` 静默覆盖原行。
- [`packages/dsh-smart-assistant/src/client/ambient-dock.ts`](../../../packages/dsh-smart-assistant/src/client/ambient-dock.ts) 第 50–51、74 行仅展示 32 字截断文本与单个「确认」按钮，用户根本不知道将会覆盖哪条既有规矩。

## 复现
1. 在 `USER.md` 中保留一条既有规矩，如 `- **汇报偏好**：每天早上发 3 点简报`。
2. 在接收过外部调研委派（带 `web-tainted` 污点）的主理人会话中，触发 `remember_preference(bullet="**汇报偏好**：每周五发长报告")`（或点「记住这条」摘录同标题句子）。
3. 观察输入栏上方浮出 32 字截断提案，未进入冲突队列；点击「确认」。
4. 查看 `USER.md`：原有的「每天早上发 3 点简报」已被静默替换为「每周五发长报告」，全程未出现 Diff 对比卡与 `confirmUntrusted` 风险确认弹窗。

## 修复方案（候选，未选定）
- 方案 A（在 `handleMemoryProposal` 确认落盘前补 `findConflictingLine` 并转入冲突队列）：在 `withBrainWriteLock` 保护下，当 `action === 'confirm'` 且 `target.replaces === undefined` 时先跑 `findConflictingLine(current, target.bullet)`；一旦命中冲突，自动生成带 `untrusted: target.untrustedContext` 的 `MemoryConflict` 并通知前端展开差异裁决卡（外部来源强制走 `NRiskConfirm`）。代价：命中同标题覆盖时多一步差异确认，严格守住安全契约。
- 方案 B（提案入队前即先检冲突 + 确认落盘时二次复核）：把 `brain-hooks.ts` 的 `findConflictingLine` 提到 `if (taint.untrustedInput)` 之前（并对 `handlePinMemory` 同样检查），冲突直接进 `conflicts.json`，同时保留方案 A 在锁内的二次复核防并发漂移。代价：避免冲突条目先出现在 1-click 提案胶囊里误导用户，体验与安全性双最优。

## 修好定义

- remember_preference 入队与 POST /api/cabinet.memory-proposal 确认前统一调用 findConflictingLine 检测同名规矩，命中冲突即冻结进入 conflicts 队列并在不可信来源强制双确认（返回 conflictQueued: true）。

## 验收证据

- 收口归档卡片：[261205-bugs-395-424-systemic-remediation.md](../settled_issues/261205-bugs-395-424-systemic-remediation.md)（Slice 3 · Wave 3）
- 关联验证套件：[cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)、[cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)、[bug-158-proposals.spec.ts](../../../tests/core/bug-158-proposals.spec.ts)
- 验证结果：全仓 `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm cdp:journeys`（8/8）、`pnpm walk:dirty`（4 视口全绿）与 fresh dev 实例实机 CDP 复测全部通过；`pnpm verify-notes-archive` 封条校验通过。
