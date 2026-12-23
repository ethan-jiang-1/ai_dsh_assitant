---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-977：`analyzeCrossMatterEscalation` 未排除 `dream`/`reflection` 来源，模型自产记忆可跨轮自我放大为 `SKILL.md`

> 严重级别：P1（违反休眠升级“仅晋升重复人类纠偏/偏好”原则，造成模型自我巩固回环污染指令层）｜发现：2026-12-23（Round-7 对抗审计 · Squad 2 · Growth/Sleep）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（42c9d3c4）检出 6 项问题并已全部原地修绿（76/76 + 10/10）｜去向：none

## 抓法
未触及文件 `packages/dsh-smart-assistant/src/core/growth/sleep.ts:101-120` 审计 + `pnpm exec tsx -e` 实跑验证。

## 现象与现场证据
- 传入两条分属不同 `sessionId`、`status: 'applied'`、`origin: 'model-synthesis'/'reflection'`、`sourceKind: 'dream'/'reflection'` 的记忆提案，输出：`sleep escalated dream+reflection proposals?: 1 [ { origin: 'sleep-escalation', title: '每次财务汇报必须先标注统计口径与税前税后' } ]`。

## 根因（读码确认）
`sleep.ts:101-120` 仅过滤 `mp.status !== 'applied'`，未检查 `mp.sourceKind` 或 `mp.origin`；两处宿主调用点（`dream-coordinator.ts:1066`、`growth-coordinator.ts:316`）把全量 `memoryProposals` 原样传入。

## 复现
1. 构造两条 `status: 'applied'` 且 `sourceKind` 分别为 `'dream'` 与 `'reflection'` 的含规则关键词提案。
2. 调用 `analyzeCrossMatterEscalation` 或 `runSleepSynthesis`。
3. 观察产出 `sleep-escalation` 技能提案。

## 修复方案（候选，未选定）
- 方案 A（推荐）：要求 `mp.origin === 'user-explicit'` 或限定 `sourceKind` 仅 `'user_chat' | 'pin' | 'manual_edit'`（显式排除 `dream`/`reflection`/`dreamRunId`）。（代价：阻断自放大环，不影响人类重复指令升级。）
- 方案 B：仅排除 `sourceKind === 'dream'`，允许带非空 `sourceQuote` 的 `reflection`。（代价：仍部分依赖模型摘录质量。）
## 修好定义
- 值域：仅 `origin === 'user-explicit'` 且显式 `sourceKind` 属 `'user_chat' | 'pin' | 'manual_edit'` 的提案参与升级；`sourceKind === undefined`、`dream`、`reflection`、`dreamRunId` 一律排除（`tests/core/v6-slice3-sleep-and-hub.spec.ts` BUG-977）。
- 表示：独立断言 `origin: 'model-synthesis'` + `sourceKind: 'user_chat'` 仍被拒绝。
- 时序：跨轮休眠不再产生模型自产记忆的自我放大技能提案。
- 相反证据：同步更新 `tests/core/round4-r5-growth-dream-memory.spec.ts` `escalationProposal()` 补 `sourceKind: 'user_chat'`（对齐 `security.md` §1.6 缺失来源视为非人类，10/10 全绿）。
