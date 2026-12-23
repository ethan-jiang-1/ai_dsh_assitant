---
status: 已修
severity: P0
opened: 2026-12-23
source: contract
---

# BUG-956：`MemoryProposalRecord` 确认路径全端缺失 `confidentialContext` 二次确认门禁，可跨档泄漏至外联席

> 严重级别：P0（涉密记忆未经二次确认写入全局共享 `USER.md`/`shared/MEMORY.md` 并广播至联网 `cabinet-external` 席位）｜发现：2026-12-23（Round-7 对抗审计 · Squad 5+4 · Client/Host）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（dc9c0c95）检出 `brain-hooks.ts` 双污点丢 `confidentialContext` 等并已原地修复复跑全绿｜去向：none

## 抓法
对照 `GrowthProposalRecord` 与 `MemoryProposalRecord` 的风险门禁奇偶性（并核对 `brain-routes.ts`、`ambient-dock.tsx`、`memory-hub-panel.tsx`、`dream-tab.tsx`、`cards.tsx`、`api.ts`），同时在 `brain-routes.ts` 实跑 `confirm` 探针。

## 现象与现场证据
- `packages/dsh-smart-assistant/src/host/routes/brain-routes.ts:619-628`（BUG-903）在钉住 `cabinet-sealed` / `confidentialRead` 会话回复时写入 `confidentialContext: true`；`USER.md` 与 `shared/MEMORY.md` 会注入包括联网 `cabinet-external` 在内的全部席位（`memory-remembered-view.tsx:161`）。
- 实跑探针 `PROBE6_CONFIRM_CONFIDENTIAL`：`{"status":200,"ok":true}`——携带 `confidentialContext: true` 的待审 `USER.md` 提案未传 `confirmConfidential: true` 即被 `POST /api/cabinet.memory-proposal { id, action: 'confirm' }` 直接落盘。
- 客户端 `ambient-dock.tsx:202-211`、`memory-hub-panel.tsx:572-579`、`dream-tab.tsx:450-476`、`api.ts:331` 仅检查 `untrustedContext`；`cards.tsx:948-964`（`renderProposalsCard`）对 `untrustedContext` 与 `confidentialContext` 均不渲染警告徽标。

## 根因（读码确认）
`GrowthProposalRecord` 在 `growth-slots.tsx:100`、`memory-hub-panel.tsx:461`、`dream-tab.tsx:482` 与 `growth-coordinator.ts:880` 已补齐 `confirmConfidential` 门禁，但 `MemoryProposalRecord`（宿主 `brain-routes.ts:250-256` 及全端 UI）只实现了 `confirmUntrusted`。

## 复现
1. 从 `cabinet-sealed` 或 `confidentialRead` 会话调用 `POST /api/cabinet.pin-memory`（生成 `confidentialContext: true` 提案）。
2. 在 AmbientDock、Memory Hub 卡片或 Dream 恢复页点击「确认」（或直接调用 `POST /api/cabinet.memory-proposal { id, action: 'confirm' }`，不传 `confirmConfidential`）。
3. 观察返回 HTTP 200 且涉密内容无任何警告即写入全局共享 `USER.md` / `shared/MEMORY.md`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：与 `GrowthProposalRecord` 对齐——`api.ts` `resolveMemoryProposal` 增加 `confirmConfidential?: boolean`；`brain-routes.ts:254` 对 `target.confidentialContext === true && body.confirmConfidential !== true` 返回 `409 confirm_confidential_required`；`renderProposalsCard` 渲染涉密/外源警告徽标，各客户端表面统一走 `NRiskConfirm` / `MemoryHubRiskModal`。（代价：跨前后端小幅改动，须同步更新既有 UI/路由测试。）
- 方案 B：仅在客户端加确认弹窗。（代价：HTTP 路由仍可被直接绕过，不推荐。）

## 修好定义
- 值域：`confirmConfidential` 缺省、`false`、字符串 `'true'` 一律按未确认返回 `409 confirm_confidential_required` 且 `USER.md` 不变；仅 `=== true` 放行（`tests/host/route-invariants-matrix.spec.ts` BUG-956 用例）。
- 表示：双污点会话（`untrustedInput && confidentialRead`）同时保留两个布尔标记，`api.ts` 按布尔分别透传且不硬编码 `confirmUntrusted: true`；`AmbientDock`、`MemoryHubPanel`、`DreamRecoveryTab` 与 `renderProposalsCard` 统一展示警告并拦截一键直写（`tests/client/ui-risk-and-concurrency-invariants.spec.ts` BUG-956 用例）。
- 时序：409 拒写零落盘副作用；`MemoryHubRiskModal` 勾选后才发请求，取消或未勾选零 POST；`DreamRecoveryTab` 二次点击前零 POST。
- 相反证据：`rg` 核对 `resolveMemoryProposal` 与 `MemoryProposalRecord` 全部消费端，与 `GrowthProposalRecord` `confirmConfidential` 契约（`security.md` §1.5/1.6）完全对齐，无旧测试反对。
