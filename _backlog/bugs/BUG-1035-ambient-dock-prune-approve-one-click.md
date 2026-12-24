---
status: 排查中
severity: P1
opened: 2026-12-25
source: audit
classes: [M5, M8, M11]
---

# BUG-1035：AmbientDock「批准」对 prune 成长提案一键删技能，绕过 Memory Hub 的二次确认

> 严重级别：P1（同一 prune 提案在 Memory Hub 首次点击只 arm 并提示再次确认；在对话输入区 dock 的「批准」却一次点击就 `resolve confirm` → host `pruneLearnedSkillOnDisk` 删 `SKILL.md`）｜发现：2026-12-25（Round-8 对抗审计 · r8-client-projection）｜状态：排查中

## 抓法
对照两个入口的 `onApproveGrowth`/`topGrowth` 分支；再用组件探针把一条 `attention` 缺省（=decision）的 prune 提案放进 state，渲染 AmbientDock，点一次 `dsha-dock-growth-confirm` 记录请求。

## 现象与现场证据
```
PROBE-D button text: 批准
PROBE-D posts after ONE click: [{"action":"resolve","id":"gp-prune-1","decision":"confirm"}]
 ✓ ... PROBE-D: ambient dock approve of a decision prune proposal deletes on ONE click (no second confirmation)
```

探针：state `growthProposals=[{kind:'prune', status:'pending', title:'瘦身建议：周报模板', …}]`（`attention` 缺省，故 `isDecisionProposal` 为真、dock 会显示）→ 渲染 `createAmbientDock` → 按钮文案是「批准」→ 一次 `fireEvent.click` 即发出 `resolve confirm`。

## 根因（读码确认）
`client/conversation/ambient-dock.tsx:234-241` 的 `topGrowth` 批准路径只看 `untrustedContext||confidentialContext`，没有 `kind==='prune'` 分支；对照 `client/panels/memory-hub-panel.tsx:486-503` 有 `pruneArm` 二次确认。`core/growth/sleep.ts:267` 产生的 prune 提案没有 `attention` 字段 → 默认 `decision`，会出现在 AmbientDock 的 `pendingGrowth`（`ambient-dock.tsx:46-48` `isDecisionProposal` 过滤）。host `growth-coordinator.ts:1008-1014` 的 confirm 即执行 `pruneLearnedSkillOnDisk`（`core/growth/proposals.ts:692-716` 删文件）。

## 复现
1. 准备一条 `kind:'prune'`、`status:'pending'` 的 GrowthProposal（DREAM 的 sleep-prune 默认 `attention` 缺省 = decision）。
2. 在任意主理人/事项会话打开对话输入区：AmbientDock 显示「能力建议「…」」+「批准」。
3. 点一次「批准」→ 立刻发 `POST /api/cabinet.growth {action:'resolve', id, decision:'confirm'}` → 技能文件被删（可在「记忆→已生效（可撤回）」看到）。
4. 对照：同一提案在「记忆」面板首次点「退役并删除」只弹「再次点击确认删除」，不发请求。

## 修复方案（候选，未选定）
- 方案 A：抽一个 `requiresSecondConfirm(gp)` / `approveGrowthFromSurface` 共享判定（`kind==='prune'` 需 arm），AmbientDock 加 `pruneArm` 状态与「再次点击确认删除」文案。代价：小。
- 方案 B：AmbientDock 对 prune 只提供「前往核对」，跳到 Memory Hub 走原确认流。代价：小。
- 方案 C：host 侧对 prune 的 confirm 强制要求 `confirmDestructive:true`（纵深防御）。代价：中（host + 客户端 payload + 测试）。
