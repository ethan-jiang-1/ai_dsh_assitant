---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-350：`POST /api/cabinet.file` 对 `USER.md` 漏检 200 行/25 KB 上限且允许任意文本覆盖损坏 `shared/commitments.md`

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. `handleFile`（第 712 行）写作 `if (canonicalKey.endsWith('MEMORY.md')) checkMemoryCap(...)`，完全遗漏了 `'USER.md'`，导致经 HTTP 接口保存的 `USER.md` 可无限膨胀，进而触发 [BUG-349](BUG-349-frozen-prompt-snapshot-tail-slice-drops-soul-and-commitments.md) 裁掉系统提示词里的关键上下文。
2. `POST /api/cabinet.file` 对 `shared/commitments.md`、`advisors/<id>/SOUL.md` 与 `USER.md` 既不校验结构格式也禁止空串，传入任意乱码（`"completely broken garbage"`）直接覆盖 `shared/commitments.md` 或传入 `""` 清空 `SOUL.md` 均返回 HTTP `200 ok: true`，破坏结构化 `<!-- session=... -->` 账本。

## 复现线索

1. 源码位置：[cabinet-routes.ts](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L693-L723)。
2. 隔离探针（`explore_r4.mjs`）实测输出：
   - `[R4] fileApi: {"emptySoul":{"status":200,"body":{"ok":true,"key":"advisors/finance/SOUL.md"}},"corruptCommit":{"status":200,"body":{"ok":true,"key":"shared/commitments.md"}},"emptyUser":{"status":200,"body":{"ok":true,"key":"USER.md"}}}`

## 修复方案（候选，未选定）

- 在第 712 行将 `checkMemoryCap` 同步覆盖 `USER.md`；
- 对 `shared/commitments.md` 写入校验至少保持合法账本行/结构或改为仅允许通过专用 `cabinet.commitments` / 规范化器更新，并对空内容做拦截保护。

## 修好定义

- 按 Slice 5 根因修复例行任务日程同步、收件箱监听/拆件、HTTP 路由读写锁与校验及诊断/名册边界，补齐核心与宿主回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 5）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [bug-157-inbox-watcher.spec.ts](../../../tests/host/bug-157-inbox-watcher.spec.ts) · [observability.spec.ts](../../../tests/host/observability.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (5/5 Slice 5 suites, 48/48)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
