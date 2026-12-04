---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-347：异步 `atomicWriteFile` 未创建父目录，新目录首次落盘直接抛 `ENOENT`

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

`atomicWriteFileSync`（第 51 行）在写临时文件前先执行 `mkdirSync(dirname(path), { recursive: true })`，而异步版 `atomicWriteFile`（第 20–34 行）未执行 `mkdir(dirname(path), { recursive: true })`。当任何异步路径首次向尚未建立父目录的位置原子写入（例如 `consolidateSessionNow` 在 `brain-hooks.ts:501` 向新建或懒初始化席位的 `advisors/<seatId>/MEMORY.md` 写入沉淀记忆）时，会直接抛出 `ENOENT` 失败。

## 复现线索

1. 源码位置：[atomic-write.ts](../../../packages/cabinet-core/src/safety/atomic-write.ts#L20-L52) 与调用点 [brain-hooks.ts](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts#L501)。
2. `tsx` 直接实测 `atomicWriteFile(join(dir, 'new-advisor', 'MEMORY.md'), '# mem\n')`：
   - `[CORE4] atomicWriteAsyncNewDir: ENOENT`

## 修复方案（候选，未选定）

- 在 `atomicWriteFile` 打开临时文件前补上 `await mkdir(dirname(path), { recursive: true })`，与 `atomicWriteFileSync` 保持一致。

## 修好定义

- 按 Slice 3 根因收紧安全围栏、IFC 污点血缘、记忆防投毒、文件脑并发及内置技能/人设边界，补齐对抗测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 3）
- 关联验证套件：[ifc-and-calc.spec.ts](../../../tests/core/ifc-and-calc.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts) · [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts)
- 验证结果：`pnpm test:spec` + `pnpm eval -- --mode replay --metamorphic` (25/25 `pass^3=1.000`)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
