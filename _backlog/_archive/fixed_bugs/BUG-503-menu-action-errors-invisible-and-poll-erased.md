---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-503：会话菜单动作失败只写 `store.setError`，非「我的幕僚」页不可见且被下一轮 poll 抹掉

> 严重级别：P1（归档/开新篇章等动作失败时，菜单直接关闭，用户看不到任何错误，容易以为已成功；全局 poll 2–6 秒内会把错误字段覆盖掉）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 源码 `conversation/sidebar-slots.tsx` 的 `menuActionBtn`：`runAction().catch(err => store.setError(...))`，没有 toast；`store.setError` 只 publish 到 snapshot。
- 唯一消费 `state.error` 的是 `cabinet-panel.tsx` 的 banner；在其他页面（对话、专事、右栏）不可见。
- `api.ts` 的 `refresh()` 成功时 `publish({ ready, loading, ...data, ... })`，`data` 不含 `error`，所以上一轮 `setError` 会被清掉；`silent` 刷新甚至不会显示。

## 根因（读码确认）

错误被塞进一个“面板级”快照字段，而不是用户可见的全局 toast；轮询成功路径不保留该字段，导致错误最多存活一个 poll 周期。

## 复现

1. 在对话页打开某会话的 ⋯ 菜单，触发一个会失败的菜单动作（如已归档会话的“开新篇章”）。
2. 菜单关闭；当前页面没有任何提示。
3. 等 2–6 秒 poll 后，即使切到「我的幕僚」也看不到错误。

## 修复方案（选定）

`menuActionBtn` 的 catch 里同时调用 `toastWarn(fmtErr(err, lang))`（使用当前产品语言），并保留 `store.setError` 供面板显示；或在 `store.refresh` 成功时保留未消费的 error，直到用户 dismiss。优先 toast，因为它跨页可见。

## 修好定义

菜单动作失败时当前页面出现可见 toast；错误文案 zh/en 正确；不再依赖下一个 poll 保留错误；成功路径无多余提示。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
