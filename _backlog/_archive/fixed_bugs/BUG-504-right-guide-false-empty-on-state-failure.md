---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-504：右栏「成果速览」在 state 加载失败时显示“暂无交付”假空态，唯一重试静默

> 严重级别：P1（用户会以为工作台没有交付物；实际是 `/api/cabinet.state` 失败，且重试没有错误反馈，无法区分空与坏）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 源码 `reader/reader-tab.tsx`：`useEffect(() => { const cur = latestState.current; if (!cur.ready && !cur.loading) void store.refresh(true) }, [latestState])`；`refresh(true)` 失败只清 loading，不写 error。
- 渲染分支只看 `!deliverables.length`，直接显示「当前范围暂无正式交付文档…」；没有 `state.ready`/`state.error` 分支。

## 根因（读码确认）

右栏 guide 把“未就绪”与“已就绪但空”混为一谈；静默刷新失败后 UI 无法得知失败。

## 复现

1. 让 `/api/cabinet.state` 返回 500（或断网后打开右栏）。
2. 打开右栏起始页的「成果速览」。
3. 看到“暂无正式交付文档”，但 state 从未 ready；没有错误/重试按钮。

## 修复方案（选定）

在 guide 中显式区分 `!state.ready`（loading/error）与 ready 后的空态；错误态渲染 `role="alert"` 卡片与 `重试` 按钮，点击 `store.refresh()`（非 silent）；成功后再回到空/列表。

## 修好定义

state 失败时不再显示假空态；出现带重试的错误卡；重试成功后正确显示交付物或真实空态；zh/en 完整。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
