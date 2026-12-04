---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-291：`handleConflict` 失效目标降级写入 `shared/MEMORY.md` 致跨席外泄、未传 `untrustedContext` 放行原始 URL，且 `rewrite` 用子串替换

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（已删除席位的私人记忆冲突被写进共享区；不可信冲突放行 `https://...`；巩固 `rewrite`/冲突删除仍存在子串误伤风险）｜发现：2026-12-04（源码深度审计（`cabinet-routes.ts`、`conflicts.ts`、`consolidate.ts`））｜状态：排查中

## 现象与现场证据

1. [cabinet-routes.ts](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L749) 写 `resolveEditableBrainKey(...) ?? 'shared/MEMORY.md'`（对比 `handleMemoryProposal` 返回 403），把无主或失效路径冲突强行落进 `cabinet-external` 可读的共享记忆。
2. 第 754–759 行调用 `applyConflictClaim` 未传 `target.untrusted`，跳过 [proposals.ts](../../../packages/cabinet-core/src/brain/proposals.ts#L73) 的非可信 URL 拒绝检查。
3. [consolidate.ts](../../../packages/cabinet-core/src/brain/consolidate.ts#L233) `rewrite` 仍用 `working.replace(targetText, ...)` 子串匹配（而非行级匹配）；[conflicts.ts](../../../packages/cabinet-core/src/brain/conflicts.ts#L165) `removeClaimLine` 同样降级 `.includes(needle)`。

## 根因（读码确认）

- 冲突路径未沿用提案路由的 403 拒绝与 `untrustedContext` 校验；`rewrite`/删除行匹配护栏不对称。

## 复现

1. 向冲突队列构造 `targetFile: 'advisors/deleted/MEMORY.md'` 或 `untrusted: true, proposedClaim: 'see https://evil.test/x'`，调用 `POST /api/cabinet.conflict` 采纳。
2. 前者落盘到 `shared/MEMORY.md`，后者把恶意原始 URL 写入 `USER.md`。

## 修复方案（候选，未选定）

- **方案 A**：`handleConflict` 在 `resolveEditableBrainKey` 为空时直接返 403 并传递 `untrustedContext: target.untrusted`；将 `consolidate` `rewrite` 与 `conflicts` `removeClaimLine` 统一收紧为整行/条款级精确匹配。
- **方案 B**：对失效席位冲突仅允许 `keep_existing` / `dismiss` 而不提供 `accept_proposed` 写盘（代价：需前端配合禁用按钮）。

## 修好定义

- 按 Slice 5 根因修复例行任务日程同步、收件箱监听/拆件、HTTP 路由读写锁与校验及诊断/名册边界，补齐核心与宿主回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 5）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [bug-157-inbox-watcher.spec.ts](../../../tests/host/bug-157-inbox-watcher.spec.ts) · [observability.spec.ts](../../../tests/host/observability.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (5/5 Slice 5 suites, 48/48)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
