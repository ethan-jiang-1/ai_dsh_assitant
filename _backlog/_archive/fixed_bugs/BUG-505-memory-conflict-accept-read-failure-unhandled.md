---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-505：采纳记忆冲突后的 `readFile` 失败无 catch，冲突已落盘但无提示、卡片不消失且产生未处理拒绝

> 严重级别：P1（第一段 resolve 已成功写盘，第二段读回失败会让 UI 停在旧状态；用户重复采纳得到 409，且控制台出现未处理 Promise）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 源码 `cabinet-panel.tsx` 的 `doAcceptConflict`：`runConflict(() => store.resolveConflict(...).then(async (res) => { ... applyFile(k, await store.readFile(k), true) ... }))`；`store.readFile` 的 rejection 没有被 async 回调捕获，`lockConflict` 也没有 rejection handler。
- 失败时不会 `setErr`，也不会重新加载冲突列表；卡片仍显示，第二次点击会得到 already resolved/409。

## 根因（读码确认）

同一个 Promise 链里先做写操作、再做读回，但只给写操作挂了 `setErr`；读回失败成为未处理拒绝，且没有刷新列表。

## 复现

1. 在「记忆与成果」对一个非不可信冲突点「采纳新规矩」。
2. 在 resolve 成功后、readFile 完成前断网/让 `/api/cabinet.file` 失败。
3. 观察没有错误提示、卡片不消失；控制台出现未处理 rejection；再次点击冲突报 409。

## 修复方案（选定）

把 `.then(async ...)` 的回调整体包进 `try/catch`；catch 中 `setErr(e)` 并 `void loadAll().catch(() => {})`（刷新冲突与文件）；无论成功失败都释放 busy 锁；必要时把成功写盘与读回分成两个可重试步骤。

## 修好定义

readFile 失败时有可见错误、冲突列表刷新、busy 释放；无未处理 rejection；成功路径行为不变。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
