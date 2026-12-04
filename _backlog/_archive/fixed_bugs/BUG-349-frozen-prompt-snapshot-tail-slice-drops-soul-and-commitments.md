---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-349：`buildFrozenPromptSnapshot` 整串尾部硬截断，合法 `USER.md` 可将席位 `SOUL.md` 与 `commitments.md` 全部裁光

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

`buildFrozenPromptSnapshot` 把 `USER.md`、`shared/MEMORY.md`、`shared/commitments.md`、席位 `SOUL.md` 和 `advisors/<seatId>/MEMORY.md` 顺序拼接成一整段字符串，只在最后统一做 `.slice(0, maxChars)`（默认 `14_000` 字符）。由于 `USER.md` 与 `shared/MEMORY.md` 各自的容量上限是 25 KB（约 `25,600` 字符），一个完全合法、未超容量的 `USER.md` 就会把后续所有 `shared/MEMORY.md`、`commitments.md` 承诺账本以及幕僚自身的 `SOUL.md` 人格定义和私有 `MEMORY.md` 彻底截掉。

## 复现线索

1. 源码位置：[snapshot.ts](../../../packages/cabinet-core/src/brain/snapshot.ts#L47-L144)。
2. `tsx` 实测向合法预算内注入较大 `USER.md`（未触及 200 行/25 KB 限制的等比场景，设 `maxChars: 2000`）：
   - `[CORE6] snapshotBigUser: {"len":2000,"hasSharedMem":false,"hasCommitments":false,"hasSeatMem":false,"tail":"... [truncated to budget]"}`

## 修复方案（候选，未选定）

- 改为按区段配额预算拼接：始终优先保证席位 `SOUL.md`、`commitments.md`（未完成项）与席位私有摘要配额，对长文档做分块上限裁剪，而非全局尾部一刀切。

## 修好定义

- 按 Slice 3 根因收紧安全围栏、IFC 污点血缘、记忆防投毒、文件脑并发及内置技能/人设边界，补齐对抗测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 3）
- 关联验证套件：[ifc-and-calc.spec.ts](../../../tests/core/ifc-and-calc.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)
- 验证结果：`pnpm test:spec` + `pnpm eval -- --mode replay --metamorphic` (25/25 `pass^3=1.000`)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
