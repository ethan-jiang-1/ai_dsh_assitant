---
status: 排查中
severity: P2
opened: 2026-12-13
---

# BUG-662：记忆面板对「已生效（`applied`）」的进修提案仍渲染「忽略」按钮，点击必得 409「is not pending」错误提示

> 严重级别：P2（交互噪音/错误文案：`BUG-651` 收紧服务端状态机后，客户端未同步隐藏按钮，正常路径上点一次就报错；不影响数据）｜发现：2026-12-13（真实 Harness `handleGrowth` HTTP 端到端 + 客户端读码，`probe-f-host3.ts` F7）｜状态：排查中

## 现象与现场证据

- 运行 `runtime/tmp/scratch/e2e-round3/probe-f-host3.ts` 的 `F7` 段：对一条 `status === 'applied'` 的技能提案发 `POST /api/cabinet.growth { action: 'resolve', id, decision: 'dismiss' }`：

  ```json
  "F7": {
    "status": 409,
    "body": { "ok": false, "error": "Growth proposal \"gp-0f0b94ff67\" is not pending (status: applied)." }
  }
  ```

  服务端行为（`BUG-651` 修复）是正确的；问题在客户端仍会渲染这个按钮。

- 读码：`selectActiveGrowthProposals`（[`proposals.ts`](../../packages/dsh-smart-assistant/src/core/growth/proposals.ts#L250-L262)）会保留 `status === 'applied'` 且在 10 分钟回执窗口内的记录，而记忆面板为列表里**每一条**记录渲染「忽略」按钮：

  ```tsx
  // memory-hub-panel.tsx：对每条 gp 都渲染 dismiss
  smBtn('ghost', tDismiss, () => { resolveGrowthProposal(gp, 'dismiss') }, ...)
  smBtn('primary', (gp.untrustedContext || gp.confidentialContext === true) ? t('核对并批准', ...) : ...)
  ```

  于是刚生效的提案在回执窗口内会出现一个「忽略」按钮，点下去就是上面的 409 toast。

## 根因（读码确认）

- 服务端 FSM 在 [`growth-coordinator.ts`](../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts#L726-L745) 收紧为「`confirm`/`dismiss` 仅允许 `pending`；`revert` 仅允许 `applied`」，HTTP 映射到 409。
- 客户端 [`memory-hub-panel.tsx`](../../packages/dsh-smart-assistant/src/client/panels/memory-hub-panel.tsx#L738-L760) 与 [`ambient-dock.tsx`](../../packages/dsh-smart-assistant/src/client/conversation/ambient-dock.tsx#L214-L226) 未按 `gp.status` 分支：`applied` 记录应只提供「撤回（revert）」，却被渲染成「忽略（dismiss）」+「批准/核对」。

## 复现

1. 在真实实例中批准一条技能/知识进修提案（进入 `applied`，10 分钟回执窗口内）。
2. 打开「记忆与成果」面板（或注意底部 Dock 的回执条目），对刚生效那条点「忽略」。
3. 观察到红色/警告 toast：`Growth proposal "gp-..." is not pending (status: applied).`；提案仍然生效。

## 修复方案（候选，未选定）

- **方案 A**：客户端按 `status` 分支渲染：`pending` 显示「批准 / 忽略」，`applied` 只显示「撤回（revert）」+ 生效时间，`dismissed`/`reverted` 不显示动作；Dock 同步。（代价：纯 UI 改动，需同步更新 `tests/client/*` 快照。）
- **方案 B**：把 `applied` 记录从 `selectActiveGrowthProposals` 的 UI 列表里剔除，只在「最近生效」回执区单独渲染（含撤回）。（代价：回执区与列表两套渲染，需要区分「操作入口」与「历史回执」。）

## 修好定义

<!-- 翻 `修复就绪` 时必填：客观验收判据，不是计划；`排查中` 阶段留空或暂不建此节 -->
