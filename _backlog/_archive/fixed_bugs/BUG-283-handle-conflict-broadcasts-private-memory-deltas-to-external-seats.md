---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-283：`handleConflict` 经全局 `memoryDeltas` 向 `cabinet-external` 广播私有顾问记忆，且 `consumeMemoryDeltaForSession` 超 395 字符即永久丢消息

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（采纳私密席位 `MEMORY.md` 冲突后会把内容注入所有活跃会话（含外联席）；同时游标在预算截断前就步进导致未送达增量丢失）｜发现：2026-12-04（源码深度审计（`cabinet-routes.ts`、`service.ts`、`brain-hooks.ts`））｜状态：排查中

## 现象与现场证据

1. [cabinet-routes.ts](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L766) 无条件调用 `host.recordMemoryChange("" + canonicalKey + ": " + applied.normalizedClaim)`，含 `advisors/finance/MEMORY.md` 等隔离文件。
2. [brain-hooks.ts](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts#L131-L156) 为含 `cabinet-external` 在内的非子代理根会话注入 `consumeMemoryDeltaForSession`。
3. [service.ts](../../../packages/dsh-smart-assistant/src/host/service.ts#L518-L533) 先将 `sessionMemoryRev` 推进到 `this.memoryRev`，再在超过 `395` 字符时 `break`，剩余条目永不再送达。

## 根因（读码确认）

- 记忆变更广播队列无文件可见域/密级过滤；游标未按实际发送成功的最后 `rev` 更新。

## 复现

1. 采纳一条针对 `advisors/finance/MEMORY.md` 的冲突，随后在 `research`（`cabinet-external`）发轮次：`agent/pre-step` 注入机密财务记忆片段。
2. 连续写入 4 条各 120 字更新后调 `consumeMemoryDeltaForSession`，第 3–4 条被永久跳过。

## 修复方案（候选，未选定）

- **方案 A**：`recordMemoryChange` 仅广播 `USER.md` 与 `shared/MEMORY.md`（或携带 `scope` 按席位可读权限过滤）；`consumeMemoryDeltaForSession` 仅把 `sessionMemoryRev` 推进到实际纳入注入列表最后一条的 `rev`。
- **方案 B**：当超长时对剩余条目合并紧凑摘要并推进游标（代价：仍需解决私密文件跨席泄漏，建议与 A 结合）。

## 修好定义

- 按 Slice 3 根因收紧安全围栏、IFC 污点血缘、记忆防投毒、文件脑并发及内置技能/人设边界，补齐对抗测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 3）
- 关联验证套件：[ifc-and-calc.spec.ts](../../../tests/core/ifc-and-calc.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)
- 验证结果：`pnpm test:spec` + `pnpm eval -- --mode replay --metamorphic` (25/25 `pass^3=1.000`)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
