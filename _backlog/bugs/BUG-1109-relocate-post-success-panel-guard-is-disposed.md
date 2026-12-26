---
status: 排查中
severity: P2
opened: 2026-12-27
source: audit
classes: [M9, M11]
---

# BUG-1109：工作台搬家成功后的 600ms 面板守卫是已 dispose 的订阅，无法再保护布局重置

> 严重级别：P2｜发现：2026-12-27（audit）｜状态：排查中

## 抓法
- 静态审计（2026-12-27）：读 `cabinet-panel.tsx:420-457` 的 `startRelocate`（`stopGuard` 订阅与 .then 后的重挂）；对照 React external-store 订阅返回的 disposer 只能调用一次。

## 最早可拦截层
- 层：client happy-dom：模拟 panelInfo 订阅/退订（unsubscribe 后 listener 不再被调用），触发 relocate 成功后把 activePanelId 改 null（600ms 内）→ 断言面板被重新选回。现有 `ui-risk-and-concurrency-invariants` 一类测试只覆盖 in-flight 的路径。

## 现象与现场证据
- `cabinet-panel.tsx:441-455`：`.then` 成功分支先 `stopGuard?.()`（**退订**）→ `keepPanel()`（同步一次）→ 若 `stopGuard != null` 又把**同一个已退订的** `stopGuard` 写回 `relocStopRef`，并 `setTimeout(() => { stopGuard(); ... }, 600)`。
- 订阅已经在 `.then` 开头被 dispose，600ms 的「守卫」没有任何 listener 会执行；`keepPanel` 只在成功回调的瞬间调用一次。
- 后果：relocate 成功后只要布局再发出 `activePanelId = null`（工作台切换后的 layout reset），用户就被弹出「我的幕僚」，也看不到「6 步无损搬家」的完成提示；in-flight 期间的守卫却正常——所以现有测试看不出来。

## 根因（读码确认 / 假设）
`startRelocate` 的 `.then` 成功分支里 `stopGuard?.()` 提前退了订阅；之后同一 `stopGuard` 被当成还能用的「守卫」重新挂回（并 setTimeout 调它）。

## 复现
1. 我的幕僚 → 高级设置 → 输入一个不同的工作台路径 → 切换并搬家 → 确认搬家。
2. 等 PROMISE 成功：此刻 keepPanel() 立即 selectPanel 一次，看上去正常。
3. 600ms 内 layout 由于切换 reset 把 activePanelId 置 null（正是它原本要防的场景）；因为订阅已退，不会再 select 回来 → 面板退出。
4. 期望：成功后的 600ms 仍能守住面板（或直接去掉这个守卫，别写死代码）。

## 修复方案（候选，未选定）
- 方案 A：成功分支里先不要 stopGuard；保持订阅到 600ms 的 timer 里再 `relocStopRef.current?.()` + 置空并清 timer。
- 方案 B：成功后再 `layout.panelInfo.subscribe(keepPanel)` 返回新 disposer 存进 relocStopRef，timer 里 dispose。
