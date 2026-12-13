---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-644：休眠综合（Sleep Synthesis）将 `cabinet-sealed` 保密记忆数字与未确认外源提案洗白进共享记忆/共享技能

> 严重级别：P1（跨密级泄露与污点洗白：`cabinet-sealed` 的 `MEMORY.md` 数值在共享提案中明文曝光，`pending + untrustedContext: true` 提案晋升后丢失外源污点标记）｜发现：2026-12-13（E2E 实测）｜状态：已修 ｜ 去向：[2026-12-06-conversational-capability-growth.md](../../../notes/implemented/feature/2026-12-06-conversational-capability-growth.md) ｜ 审查：agent — 已对照修好定义核验源码、87/87 套件（722/722 测试）、17/17 门禁、26/26 probe、check:ui 与 12/12 CDP E2E 通过

## 现象与现场证据

- 运行 `probe-host-coordinators-and-routes.ts` 实测 [`sleep.ts`](../../../packages/dsh-smart-assistant/src/core/growth/sleep.ts#L92-L179,L319-L363) 与 [`growth-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts#L286-L307)：
  1. **未确认外源提案污点洗白**：两条来自外源污染会话、尚未被主人确认的记忆提案（`status: 'pending'`, `untrustedContext: true`）经 `analyzeCrossMatterEscalation` 聚合后，输出一条指向 `shared/skills/` 的技能提案：
     `{ targetScope: "shared", untrustedContext: false }` —— 彻底抹除了 `untrustedContext: true` 标记与外源二次风险弹窗保护（此外 [`growth-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts#L233-L258) 的 `extractSessionCorrections` 也从外部/受污染会话采集样本却不传递 `untrustedContext`）；
  2. **保密席位 `MEMORY.md` 数值泄密进共享区**：向 `advisors/finance/MEMORY.md`（`cabinet-sealed` / `confidential`）写入 `- 2026年Q1毛利率：68%`，向 `advisors/research/MEMORY.md`（`cabinet-external` / `internal`）写入 `- 2026年Q1毛利率：52%`，触发 `growth.runSleepCycle()` 后产生：
     ```json
     {
       "kind": "rule",
       "origin": "sleep-align",
       "title": "跨席口径差异：毛利率",
       "targetFile": "shared/MEMORY.md",
       "summary": "调研与情报官=52% vs 财务与数据官=68%，建议在共享记忆统一口径",
       "lineText": "2026年Q1毛利率：52%（已对齐）"
     }
     ```
     不仅把高管保密席位的 `68%` 数值明文写进全员共享的 `growth-proposals.json` `summary`/`evidence`（若被默认或误采纳甚至进入 `shared/MEMORY.md` 对外联席可见），而且 `detectCrossSeatAlignmentIssues` 在构造 `lineText` 时还随机按首元素 `52%` 建议覆盖。

## 根因（读码确认）

- [`sleep.ts`](../../../packages/dsh-smart-assistant/src/core/growth/sleep.ts#L95-L176) 的 `analyzeCrossMatterEscalation` 未过滤 `mp.status !== 'applied'` 的未确认外源提案，且硬编码 `untrustedContext: false`。
- [`growth-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts#L286-L303) 收集全员 `seatMemories` 时未按 `clearance !== 'confidential'` / `preset !== 'cabinet-sealed'` 隔离，使 [`sleep.ts`](../../../packages/dsh-smart-assistant/src/core/growth/sleep.ts#L319-L363) 在跨席对齐检查中读取并向 `shared/MEMORY.md` 曝光保密席位指标。

## 复现

1. 在 `advisors/finance/MEMORY.md`（`cabinet-sealed`）与 `advisors/research/MEMORY.md`（`cabinet-external`）写入同口径不同数值的指标行（如 `2026年Q1毛利率：68%` vs `52%`），并在 `memory-proposals.json` 存入两条跨会话 `pending` + `untrustedContext: true` 规范类提案。
2. 触发 `growth.runSleepCycle()`（或经 `compaction/summary` / `closeAndArchiveMatter` 触发）及 `analyzeCrossMatterEscalation(...)`。
3. 检查生成的 `growth-proposals.json`，可复现 `untrustedContext: false` 的共享技能提案与含保密席 `68%` 数字的 `shared/MEMORY.md` 对齐提案。

## 修复方案（候选，未选定）

- **方案 A**：在 `analyzeCrossMatterEscalation` 中过滤未确认或外源未落盘提案（仅消费 `status === 'applied'` 且若任一样本带 `untrustedContext` 则保留 `untrustedContext: true`），并在 [`growth-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts#L286-L294) 为跨席 `shared/MEMORY.md` 对齐排除 `cabinet-sealed` / `clearance === 'confidential'` 席位（或对保密席与普通席冲突改生成仅主理人私密核对且脱敏数字的提示）。（代价：保密席内部私有记忆不再自动参与全员公开 `shared/MEMORY.md` 口径比对。）
- **方案 B**：跨席口径比对遇到涉密席位时，将提案标注 `confidentialContext: true` 并仅在 UI 脱敏展呈差异维度名，不把具体机密数值写入可被外联席访问的 `summary` / `lineText`。（代价：需要在 `GrowthProposalRecord` 与客户端消费端补齐机密隔离过滤，复杂度高于方案 A。）

## 修好定义
- `analyzeCrossMatterEscalation` 仅消费 `status === 'applied'` 记忆提案、保留 `untrustedContext`/`confidentialContext`、拒绝涉密晋升至 `'shared'`、并将 `untrustedContext` 透传给 `lintSkillProposal`；
- `detectCrossSeatAlignmentIssues` 与 `growth-coordinator.ts` `runSleepCycle` 双重排除 `cabinet-sealed`/`confidential` 席位；`extractSessionCorrections` 仅采集直接用户消息（`sourceKind === 'user'`）并附带 `untrustedContext` 与 `confidentialContext`；
- `tests/core/v6-slice3-sleep-and-hub.spec.ts` 与 `tests/host/v6-slice2-growth-coordinator.spec.ts` 覆盖纯核与宿主全链路回归与正例对照。

## 落地结果
- 已在 [`sleep.ts`](../../../packages/dsh-smart-assistant/src/core/growth/sleep.ts) 与 [`growth-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts) 落地方案 A；
- 验证：Node 24 下 `pnpm check`（87 文件 722/722 测试、17/17 门禁）、`pnpm probe:gates`（26/26）、`pnpm check:ui` 与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。
