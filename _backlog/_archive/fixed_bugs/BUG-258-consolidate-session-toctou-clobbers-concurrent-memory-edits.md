---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-258：`consolidateSessionNow` 在长耗时模型请求前读盘并在返回后盲目回写，存在 TOCTOU 丢更新风险

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. 会话收口归并函数 `consolidateSessionNow` 在发起异步大模型整理（默认超时 30 秒）**之前**先从磁盘读取 `advisors/<seat>/MEMORY.md` 与 `USER.md` 的内容，模型返回后再直接将基于旧快照拼接出的 `applied.nextMemory`、`conflicts` 队列与 `memory-proposals.json` 全量原子覆盖回磁盘，没有任何文件修订号检查、串行互斥锁或重新读取合并逻辑。
2. 当用户在等待沉淀的 5–30 秒窗口内通过「幕僚与工作台」编辑了 `MEMORY.md`/`USER.md`，或者两个专事几乎同时结束/归档触发并发 `consolidateSessionNow`，后完成的那次沉淀会静默抹掉前一次保存的内容、新冲突或新 `pin-memory` 提案。

## 复现线索

1. 源码位置：
   - [brain-hooks.ts](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts#L428-L552) `consolidateSessionNow`：第 447–448 行先 `readSafeUtf8(memoryPath)` / `readSafeUtf8(userPath)`，经异步模型调用后于第 501 行直接 `await atomicWriteFile(memoryPath, applied.nextMemory)`，并在第 519 行与第 552 行回写 `saveConflicts` 与 `saveMemoryProposals`。

## 修复方案（候选，未选定）

- 在写入前基于磁盘当前最新内容重跑增量追加/去重（而非复用 `await` 前的快照），或按目标文件路径加串行队列锁，在写入前后校验文件 mtime/sha256 是否发生并发变更。

## 修好定义

- 按 Slice 3 根因收紧安全围栏、IFC 污点血缘、记忆防投毒、文件脑并发及内置技能/人设边界，补齐对抗测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 3）
- 关联验证套件：[ifc-and-calc.spec.ts](../../../tests/core/ifc-and-calc.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)
- 验证结果：`pnpm test:spec` + `pnpm eval -- --mode replay --metamorphic` (25/25 `pass^3=1.000`)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
