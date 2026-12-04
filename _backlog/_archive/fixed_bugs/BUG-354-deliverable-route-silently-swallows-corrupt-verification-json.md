---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-354：`GET /api/cabinet.deliverable` 静默吞掉损坏的 `verification.json` 异常并返回无核验的 HTTP 200

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

当交付目录中存在损坏或被截断的 `verification.json`（如 `"{not valid json!!!"`）时，`parseDeliverableVerification` 与 `handleDeliverable` 仅以 `catch { return undefined }` 静默忽略解析异常，响应 HTTP `200` 且完全省略 `verification` 字段。无论是溯源阅读器还是外部检查都无法区分「没有生成过核验记录」与「核验账本已被损坏」。

## 复现线索

1. 源码位置：[cabinet-routes.ts](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L815-L917) `parseDeliverableVerification` / `handleDeliverable`。
2. 隔离探针（`explore_r4.mjs`）实测读取含 `"{not valid json!!!"` 的 `verification.json` 交付包：
   - `[R4] delivAndMatter.corDeliv: {"status":200}`（响应中 `verification` 为 `undefined`，未记录或提示损坏）。

## 修复方案（候选，未选定）

- 当 `verification.json` 文件物理存在但 JSON 解析或 Schema 校验失败时，在响应中显式标记 `verificationTrust: 'seat-declared'` 并附带明确的 `trustReason`（指出文件损坏），避免静默吞错。

## 修好定义

- 按 Slice 5 根因修复例行任务日程同步、收件箱监听/拆件、HTTP 路由读写锁与校验及诊断/名册边界，补齐核心与宿主回归测试并全部通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 5）
- 关联验证套件：[roster-and-rotation.spec.ts](../../../tests/core/roster-and-rotation.spec.ts) · [brain-and-verify.spec.ts](../../../tests/core/brain-and-verify.spec.ts) · [bug-157-inbox-watcher.spec.ts](../../../tests/host/bug-157-inbox-watcher.spec.ts) · [observability.spec.ts](../../../tests/host/observability.spec.ts) · [cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)
- 验证结果：`pnpm test:spec` (5/5 Slice 5 suites, 48/48)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
