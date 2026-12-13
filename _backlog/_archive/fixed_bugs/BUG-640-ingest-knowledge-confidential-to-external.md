---
status: 已修
severity: P0
opened: 2026-12-13
---

# BUG-640：`ingest_knowledge` 对 `confidentialRead` 污点会话仅防 `scope='shared'` 而放行直写 `cabinet-external` 专席知识库

> 严重级别：P0（Lite-IFC 机密性越界：含 `confidentialRead` 污点的会话可通过 `targetSeatId` + `confirm: true` 无确认直写入外联席专属知识库）｜发现：2026-12-13（E2E 实测）｜状态：已修 ｜ 去向：[2026-12-06-conversational-capability-growth.md](../../../notes/implemented/feature/2026-12-06-conversational-capability-growth.md) ｜ 审查：agent — 已对照修好定义核验源码、87/87 套件（722/722 测试）、17/17 门禁、26/26 probe、check:ui 与 12/12 CDP E2E 通过

## 现象与现场证据

- [`growth-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts#L574-L593) 中：
  ```ts
  const requestedClass: KnowledgeClassification = input.classification
    ?? (targetScope !== 'shared' && targetSeat.clearance === 'confidential' ? 'confidential' : 'internal')
  if (targetSeat.preset === 'cabinet-external' && requestedClass === 'confidential') {
    return { ok: false, error: 'External-tier seats cannot ingest or own confidential knowledge collections.' }
  }
  const confidentialLeakRisk = taint.confidentialRead && targetScope === 'shared' && requestedClass !== 'confidential'
  const shouldApplyNow = input.confirm === true && !taint.untrustedInput && !confidentialLeakRisk
  ```
- 运行 `probe-host-coordinators-and-routes.ts` 实测：主理人会话（`chief`）已持 `confidentialRead: true` 污点，调用 `growth.ingestKnowledgeFile` 指定 `scope: 'seat'`, `targetSeatId: 'research'`（`cabinet-external` / `internal`）, `classification: 'internal'`, `confirm: true` 导入一份包含高管薪酬的交付草稿：
  - 返回 `{ status: "applied", targetScope: "research", classification: "internal" }`；
  - `<cabinetHome>/advisors/research/knowledge/summary.md` **立即被免确认写入**，内容为 `# Executive Payroll\nCEO salary=9,876,543 RMB`，随后外联档 `research` 可直接 `kb_search` / `read_document` 读取并通过 `web_search` / `web_fetch` 外传。

## 根因（读码确认）

- [`growth-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts#L585-L592) 的 `confidentialLeakRisk` 只检查了 `targetScope === 'shared'`，遗漏了 **从 `primary`（持 `confidentialRead`）向非 `confidential` 专席（尤其是 `cabinet-external` 或 `clearance === 'internal'` 的他席）写入 `targetSeatId` 专属知识库** 的同等泄密通道；且未限制 `confirm: true` 在涉密降级场景必须强制走 `pending` 人工复核甚至硬拒 `cabinet-external`。

## 复现

1. 对主理人会话标记 `host.taint.markConfidential(chiefSid, 'read:shared/confidential/payroll.txt')`（或读取机密库触发污点）。
2. 在该会话调用 `ingest_knowledge`（参数 `sourcePath: 'deliverables/.../summary.md'`, `scope: 'seat'`, `targetSeatId: 'research'`, `classification: 'internal'`, `confirm: true`）。
3. 观察返回 `status: 'applied'` 且 `advisors/research/knowledge/summary.md` 直接落盘，未触发确认挂起或拒绝。

## 修复方案（候选，未选定）

- **方案 A**：在 [`growth-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts#L585-L593) 将条件收紧：只要 `taint.confidentialRead` 且目标可被 `internal` / `cabinet-external` 读到（`requestedClass !== 'confidential'` 或目标席位不是本席 `confidential` 专席），直接拒绝自动 `applied`（强制 `shouldApplyNow = false` 挂起待主人明确核对，且对 `targetSeat.preset === 'cabinet-external'` 或跨席降级标注醒目 `confidentialContext: true` 警告甚至在模型工具面硬拒）。（代价：模型从涉密主理人向内部/外联席知识库归档时需人类点一次核准。）
- **方案 B**：当 `taint.confidentialRead` 为真且来源未经过明确脱敏确认时，直接禁止模型工具 `ingest_knowledge` 以 `targetSeatId` 向任意 `cabinet-external` / `internal` 席位入库（仅允许 HTTP 控制面由人类手动执行）。（代价：削弱了 `ingest_knowledge` 替专席收资料的自动化体验，但机密性边界最硬。）

## 修好定义
- `confidentialRead` 会话调用模型工具 `ingest_knowledge` 指向 `cabinet-external` 席位同步硬拒（statusCode 403，零磁盘写入）；
- `confidentialRead`（或 `cabinet-sealed` 交付物）写入非机密共享库、`internal` 席位或跨席专库时强制 `pending` 并置 `confidentialContext: true`，`ambient-dock.tsx` 与 `memory-hub-panel.tsx` 强制要求在记忆中心通过勾选确认弹窗核对后方可执行；
- `tests/host/v6-slice2-growth-coordinator.spec.ts` 与 `tests/client/v6-growth-slots.spec.ts` 覆盖后端与前端阻断流。

## 落地结果
- 已在 [`growth-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts)、[`types.ts`](../../../packages/dsh-smart-assistant/src/core/types.ts)、[`ambient-dock.tsx`](../../../packages/dsh-smart-assistant/src/client/conversation/ambient-dock.tsx) 与 [`memory-hub-panel.tsx`](../../../packages/dsh-smart-assistant/src/client/panels/memory-hub-panel.tsx) 合并落地硬拒与 `confidentialContext` 二次确认流；
- 验证：Node 24 下 `pnpm check`（87 文件 722/722 测试、17/17 门禁）、`pnpm probe:gates`（26/26）、`pnpm check:ui`（10 文件 125/125 + `walk:dirty`）与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
