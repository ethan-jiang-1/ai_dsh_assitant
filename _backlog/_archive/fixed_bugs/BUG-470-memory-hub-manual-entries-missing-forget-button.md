---
status: 修复就绪
severity: P1
opened: 2026-12-07
---

# BUG-470：「记忆与成果」手动/快速记住的条目缺失「别记」按钮，行内清空保存却反指用户去点不存在的「别记」

> 严重级别：P1（核心记忆管理死胡同：用户通过顶部主入口「快速记住」或手动编辑加入 `USER.md` / `shared/MEMORY.md` 的记忆行完全没有「别记」删除按钮；尝试点「改」清空内容删除时，系统拒绝并提示「如需删除请点『别记』」，构成自相矛盾的交互死胡同）｜发现：2026-12-07（DSH 0.2.2 实机 Chrome CDP `B7-1-MEM-NO-FORGET` 与 `task-166.log` 实证）｜状态：修复就绪

## 现象与现场证据

- 实机 Chrome CDP（`probe-b7.mjs` `B7-1-MEM-NO-FORGET`）：13 条记忆中 4 条（`来源未记录`）仅渲染 `[行内编辑, 改]`，`hasForget: false`。
- 实机 Chrome CDP（`probe-verify-final.mjs` `task-166.log:117`）：在无「别记」按钮的行点「改」→ 清空内容 → 点「保存」，弹出原生 Toast：`内容不能为空；如需删除请点「别记」或用「编辑原文」。`。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/memory-hub-panel.ts`](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts) 第 227–229 行仅当 `proposal?.status === 'applied'` 时才渲染「别记」按钮，未给无 `proposal` 记录的直写/手动/快速记住条目提供 `updateMemoryLine(files[key], item.lineIndex, '')` + `saveWithUndo` 删除动作。

## 复现

1. 打开「记忆与成果」，在顶部「快速记住」输入框键入一条新偏好并回车保存。
2. 在「我的画像与偏好」找到该新条目，观察行尾仅有「改」而无「别记」按钮。
3. 点「改」清空文字后点「保存」，观察 Toast 要求点「别记」但该行并不存在该按钮。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/memory-hub-panel.ts`](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts) 对所有 `cardReady` 的记忆行统一提供「别记」（`Forget`）按钮：
  - 若存在 `proposal?.status === 'applied'`，继续走 `store.resolveMemoryProposal(proposal.id, 'revert')`（同步回滚提案状态）；
  - 否则走 `saveWithUndo(key, updateMemoryLine(files[key] ?? '', item.lineIndex, ''), t('已剔除这条记忆', 'Forgotten'))`，带一键「撤销」Toast 与 `expectedSha256` 并发保护。

## 修好定义

1. 「快速记住」与手动编辑写入的记忆行均显示「别记」（`data-testid="${testId}-forget-${lineIndex}"`）按钮。
2. 点击「别记」可安全删除该条记忆并弹出带「撤销」的成功 Toast，点击「撤销」可恢复原条目。
3. 客户端单测（先红后绿）+ 实机 Chrome CDP 复测全绿。

## 验收证据

- [`tests/client/cabinet-ui-slots.spec.ts`](../../../tests/client/cabinet-ui-slots.spec.ts)：新增 `BUG-470` 回归，验证无提案来源的手动记忆条目渲染「别记」按钮，点击后经 `api/cabinet.file` 精准删除该行并保留其他条目（自带撤销 Toast）。
- 实机 Chrome CDP 复测：`BUG-470 -> { ok: true, totalRows: 13, manualRows: 4, missingForget: 0 }`。
- `pnpm check`（536/536 单测、17/17 门禁）与 `pnpm check:ui`（`walk: green`）全绿。
