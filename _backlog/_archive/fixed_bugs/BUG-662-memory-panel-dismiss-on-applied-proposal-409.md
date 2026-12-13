---
status: 已修
severity: P2
opened: 2026-12-13
---

# BUG-662：记忆面板对「已生效（`applied`）」的进修提案仍渲染「忽略」按钮，点击必得 409「is not pending」错误提示

> 严重级别：P2（交互噪音/错误文案：`BUG-651` 收紧服务端状态机后，客户端未同步隐藏按钮，正常路径上点一次就报错；不影响数据）｜发现：2026-12-13（真实 Harness `handleGrowth` HTTP 端到端 + 客户端读码，`probe-f-host3.ts` F7）｜状态：已修 ｜ 审查：agent — `pnpm lint` + `pnpm dup` + 59 spec 文件 542/542 + `pnpm verify` 17/17 ｜ 去向：none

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

## 修复方案（选定：客户端按 `status` 分支 + 把回执窗口补成可用入口）

复核后现场比卡面更细一层：

- `ambient-dock.tsx` 的进修 pills 走的是 `pendingOf(state.growthProposals)`，**本来就只含 `pending`**，因此拖拽不到「已生效却给忽略」——卡面这条判断对 dock 不成立（保留在此不擦掉）。
- 真正的问题是 `memory-hub-panel.tsx` 同样只用 `pendingOf`，于是服务端 `selectActiveGrowthProposals` 刻意保留的 **10 分钟 `applied` 回执窗口在客户端完全不可见**：生效后既没有「撤回」，也没有任何痕迹，回执账本成了死数据。而一旦有人把列表放宽到含 `applied`，按原代码就会渲染出「忽略 + 批准」，点下去正是 409。

修法：

1. 面板按 `status` 分支：`pending` → 「忽略 / 批准」；新增 **「已生效（可撤回）」回执区**，`applied` 只给「撤回」（两次点击确认），不再有任何 `dismiss`/`confirm` 入口。
2. **撤回能力按提案种类收敛**：`skill`/`prune`/`rule` 服务端支持 `revert`；`knowledge` 不支持（文件已入库），回执区对它显示「资料已入库，撤回请到资料库处理」而不是给一个必然 409 的按钮。
3. `resolveGrowthProposal` 的决策类型从 `confirm | dismiss` 扩到含 `revert`，与 `growthOp` 的 HTTP 契约对齐。

## 修好定义

- 状态数据里含 `status: 'applied'` 的进修提案时：面板不再渲染该条目的 `dsha-memhub-growth-dismiss-*` / `dsha-memhub-growth-approve-*`，只渲染 `dsha-memhub-growth-receipt-*`。
- `kind: 'skill'` 的已生效回执有 `dsha-memhub-growth-revert-*`：首次点击只进入待确认态（不发请求），二次点击发 `{ action: 'resolve', decision: 'revert' }`。
- `kind: 'knowledge'` 的已生效回执**没有**撤回按钮（服务端不支持，绝不产出必然 409 的入口）。
- `pending` 提案的「忽略 / 批准」行为不变。

## 修复落地

- 代码：[`memory-hub-panel.tsx`](../../../packages/dsh-smart-assistant/src/client/panels/memory-hub-panel.tsx) 新增 `appliedGrowth` / `filteredGrowthReceipts` / `canRevertGrowth` 与回执区、`revertArm` 状态，`resolveGrowthProposal` 支持 `revert`；[`ambient-dock.tsx`](../../../packages/dsh-smart-assistant/src/client/conversation/ambient-dock.tsx) 复核结论记录在卡面（无需改动）。
- 回归测试：[`tests/client/v6-growth-slots.spec.ts`](../../../tests/client/v6-growth-slots.spec.ts) 新增「已生效回执不得有 dismiss/approve、可撤回种类有 revert、knowledge 无 revert」。
- 证据（2026-12-14）：core+host+client 59 文件 **542/542**；`pnpm verify` 17/17；lint/dup 干净。
