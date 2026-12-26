---
status: 已修
severity: P1
opened: 2026-12-26
source: audit
classes: [M4, M6]
---

# BUG-1093：`loadReceiptsMap` 与 `readIfcAuditEntries` 磁盘边界缺少字段级校验（盲 cast / 撒谎守卫）

> 严重级别：P1（核验收据与 Lite-IFC 审计边界缺少完整形状校验，畸形落盘可触发运行期 `TypeError` 或透传脏对象）｜发现：2026-12-26（读码审计）｜状态：已修 ｜ 审查：agent — 新鲜上下文 4 枪对抗复核捕获 `audit.ts` 软链/EISDIR 与 `recordHostVerificationReceipt` 原型键自锁并已就地修复，8 套测试 109/109 + lint + dup + verify 全绿 ｜ 去向：none

## 抓法
对照 `ReadResult<T>` 边界一次性解析契约，静态审计 [`packages/dsh-smart-assistant/src/host/host-fs-gateway.ts`](../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts) 与 [`packages/dsh-smart-assistant/src/core/ifc/audit.ts`](../../packages/dsh-smart-assistant/src/core/ifc/audit.ts)（关联调研 [M1](../research/261226-shape-data-and-evals/261226-01-left-end-schema-and-state.md)）。

## 最早可拦截层
- 层：—

## 现象与现场证据
- [`packages/dsh-smart-assistant/src/host/host-fs-gateway.ts`](../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts) `:288-292` 的 `loadReceiptsMap` 仅检查 `raw !== null && typeof raw === 'object' && !Array.isArray(raw)`，随即盲转 `return { kind: 'ok', map: raw as Record<string, HostVerificationReceipt> }`，完全未校验每条记录的 `dir`、`contentSha256`、`verifiedAt`、`seatId`、`rows`、`header`。
  - 下游 `recordHostVerificationReceipt` 在 `:339` 直接执行 `b[1].verifiedAt.localeCompare(a[1].verifiedAt)`，若磁盘上任一历史条目的 `verifiedAt` 缺失或非字符串，会抛出未预期的 `TypeError`。
- [`packages/dsh-smart-assistant/src/core/ifc/audit.ts`](../../packages/dsh-smart-assistant/src/core/ifc/audit.ts) `:44-48` 的 `readIfcAuditEntries` 仅检查 `obj != null && typeof obj === 'object' && typeof obj.kind === 'string'` 即按 `IfcAuditEntry` 推入返回数组，忽略 `timestamp`、`seatId`、`sessionId`、`toolName`、`outcome`、`detail` 以及 `kind`/`outcome` 枚举闭集。

## 根因（读码确认）
两处磁盘反序列化边界仅做了顶层对象或单字段检查后即使用 TypeScript `as` 断言放行，未在边界一次性验证每条记录的完整领域形状与枚举值域。

## 复现
1. 向 `<cabinetHome>/shared/verification-receipts.json` 写入合法 JSON 对象但含缺字段条目（如 `{"deliverables/a/report.md": {"contentSha256": 123}}`），随后调用 `recordHostVerificationReceipt` 写入新收据：排序比较 `verifiedAt.localeCompare` 时抛出 `TypeError`。
2. 向 `<cabinetHome>/audit/ifc-approvals.jsonl` 追加 `{"kind":"not-a-real-kind"}` 后调用 `readIfcAuditEntries`：该非法记录被当作合法 `IfcAuditEntry` 原样返回给宿主/客户端。

## 修复方案（已选定方案 A）
- 方案 A（已选）：在 `host-fs-gateway.ts` 为 `HostVerificationRow` / `HostVerificationReceipt` 补全 `isHostVerificationReceipt` 并拒绝原型污染键与任意缺字段/错类型条目（返回 `{ kind: 'corrupt', reason }`）；在 `src/core/ifc/audit.ts` 为 `IfcAuditEntry` 补全 `isIfcAuditEntry`（校核全部 7 个必填字段与 `kind`/`outcome` 闭集及可选 `payloadHash` 类型），畸形 JSONL 行直接丢弃不透传。
- 方案 B（未选）：将 `audit.ts` 256 KB 尾部读一并改写为 `SafeBoundaryFs` 全量读（会破坏大审计日志有界尾读性能，且 `host-fs-gateway.ts` 已有独立软链检查）。

## 修好定义
- 值域：`verification-receipts.json` 中任一条目缺 `verifiedAt` / `contentSha256` / `dir` / `seatId` / `header` / `rows`、字段类型错、`rows` 非数组或元素缺 `ok: true`、`fileName` 非字符串时，`recordHostVerificationReceipt` 抛出 `corrupt` 错误（不再抛 `TypeError`）且 `readMatchingHostVerificationReceipt` 返回 `undefined`；`ifc-approvals.jsonl` 中未知 `kind` / 未知 `outcome` / 缺必填字段 / 非字符串 `payloadHash` 的行被 `readIfcAuditEntries` 过滤（见 `tests/host/brain-boundary-and-receipts.spec.ts`：`rejects malformed verification-receipts.json entries as corrupt instead of throwing TypeError` 与 `tests/core/ledger-and-boundary-invariants.spec.ts`：`filters malformed IfcAuditEntry lines while preserving valid audit entries`）。
- 表示：含 `__proto__` / `constructor` / `prototype` 键的收据对象及带可选 `fileName` / 不带 `fileName`（pre-BUG-909 历史格式）均按契约区分——前者判 `corrupt`，后者合法保留；`audit.ts` 校验全部 7 种合法 `kind` 与 6 种合法 `outcome`（同上两例覆盖）。
- 时序：写收据遇到 `corrupt` 账本时原文件字节保持原样、不推进 `verificationReceiptsEpoch`、不覆写历史收据；合法 JSONL 行混在畸形行前后仍完整按序返回（同上两例覆盖）。
- 相反证据：`rg` 核对 `tests/core/ifc-s2-guards.spec.ts:670-686`、`tests/host/cabinet-routes.spec.ts:242` 与 `tests/host/verify-receipt*.spec.ts`，既有软链 `symbolic link` 报错与正常收据/审计读写测试全部保持全绿。
- 升维：已直接升维至 L1 边界一次性全字段解析与 `SafeBoundaryFs` 围栏；核心零新依赖下不引入外部 Schema 库（硬规则 8），纯 TS `ShapeGuard` + 闭集枚举即最高有效强制层。
- L1重构：在 `loadReceiptsMap` 与 `readIfcAuditEntries`/`appendIfcAuditEntry` 唯一磁盘反序列化边界替换为严格 `ShapeGuard` + 原型键双向防自锁 + `SafeBoundaryFs` 软链/目录 fail-closed 边界，消灭所有盲 `as` 转换并同步摘除 `host-fs-gateway.ts` 1 处 `fail-open-collapses` 棘轮。

## 修复关联
- 改动：`packages/dsh-smart-assistant/src/host/host-fs-gateway.ts`（`isHostVerificationRow`/`isHostVerificationReceipt`、`FORBIDDEN_RECEIPT_KEYS` 双向防自锁与 `Object.create(null)` 账本，同时摘除 `checks/gates/fail-open-collapses.baseline.json` 1 处旧条目）、`packages/dsh-smart-assistant/src/core/ifc/audit.ts`（`isIfcAuditEntry` 全字段与闭集枚举校验 + `SafeBoundaryFs` 软链/目录/IO fail-closed 边界）。
- 回归：`tests/host/brain-boundary-and-receipts.spec.ts` 与 `tests/core/ledger-and-boundary-invariants.spec.ts`（逐字段畸形、原型键防自锁、软链与 EISDIR 覆盖）。
