---
status: 已修
severity: P1
opened: 2026-12-19
source: contract
---

# BUG-703：applyRuleProposalOnDisk 命中 alreadyPresent === true 后，revertRuleProposalOnDisk 仍删行误删既有常驻规则

> 严重级别：P1（撤回重复规则提案会静默删除用户原有的常驻记忆）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S5 回归 core 5 绿 + dream 4 绿 + client 7 绿 · 相关 host/核心 suite 53 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

## 抓法

合同定向探索：用 tsx 临时脚本预置 `shared/MEMORY.md` 含既有常驻规则，对同内容 `rule` 提案依次调 `applyRuleProposalOnDisk` 与 `revertRuleProposalOnDisk`，实跑回滚后原规则被清空。

## 现象与现场证据
- 读码检查 [proposals.ts](../../packages/dsh-smart-assistant/src/core/growth/proposals.ts#L547-L612)。
- 实跑 PoC（`P20_rule_delete`）：预置 `shared/MEMORY.md` 为 `- Always double-check totals\n`，对同内容 `rule` 提案依次调用 `applyRuleProposalOnDisk` 与 `revertRuleProposalOnDisk`，结果 `{ afterRevert: "", revOk: true }`。

## 根因（读码确认）
- `applyRuleProposalOnDisk` 在 `applied.alreadyPresent === true` 时未修改磁盘，却仍写入 `appliedBullet` 且未标记 `noopAlreadyPresent`；随后 `revertRuleProposalOnDisk` 无条件删行。

## 复现
1. 在 `shared/MEMORY.md` 写入 `- Always double-check totals\n`。
2. 对同内容 `rule` 提案依次执行 `applyRuleProposalOnDisk` 与 `revertRuleProposalOnDisk`，观察原文件被清空。

## 修复方案（候选，未选定）
- 方案 A：在 `GrowthProposalRecord` 记录 `appliedNoop?: boolean`（当 `alreadyPresent === true` 时置位），`revertRuleProposalOnDisk` 检测到为真时仅更新状态为 `reverted` 不删原行（代价：略增记录字段）。
- 方案 B：`alreadyPresent === true` 时直接拒绝重复应用或置为不可撤回终态（代价：改变现有重复规则可确认交互）。

## 修好定义

1. GrowthProposalRecord 增 appliedNoop：alreadyPresent === true 时置位；revertRuleProposalOnDisk 检测到 appliedNoop 时不删原行、仅置 reverted。
2. 回归覆盖。

## 修复落地（2026-12-20）

- 变更：`src/core/types.ts` `GrowthProposalRecord` 增 `appliedNoop?`；`src/core/growth/proposals.ts` `applyRuleProposalOnDisk` 在 alreadyPresent 时置位；`revertRuleProposalOnDisk` 检测到 appliedNoop 只置 reverted 不删原行。
- 回归：`tests/core/round1-s5-memory.spec.ts` BUG-703：apply 后 appliedNoop、原常驻规则仍在；revert 后文件仍含该行且状态 reverted。
