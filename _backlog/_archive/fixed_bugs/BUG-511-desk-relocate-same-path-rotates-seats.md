---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-511：「切换并搬家」在路径未改（仍是当前工作台）时仍轮转全部席位并归档旧会话，然后报告成功

> 严重级别：P1（用户只是点了一下按钮，所有席位被换到新会话、旧会话被归档；界面只显示“已迁入 0 个文件”，没有任何确认或 same-path 短路）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 源码 cabinet-panel.tsx:168 以 state.deskDir 初始化 deskInput，按钮 :807 直接调 startRelocate；startRelocate :291-319 只检查 relocating，没有 same-path guard 或确认。
- host state-and-seat.ts:796-807 调用 executeDeskRelocation；seat-lifecycle.ts:548-565 为每个活跃席位创建新会话并 archiveSession(oldSessionId)；rotation.ts:445-460 同样。
- migrateDeskContents 在 oldDeskDir === newDeskDir 时返回 {0,0}，所以用户只看到“已迁入 0 个文件”的成功文案。

## 根因（读码确认）

破坏性 relocation 没有“路径未变”短路，也没有影响面确认；客户端把当前值预填后，按钮可直接提交。

## 复现

1. 我的幕僚 → 高级设置、原始档案与安全审计。
2. 不改路径，直接点「切换并搬家」。
3. 观察全部席位轮转、旧会话归档，界面报告 6 步成功、0 个文件。

## 修复方案（选定）

startRelocate 增加 canonical same-path 短路（提示“工作台已是该目录”）；不同路径先弹确认，显示旧/新路径、席位数量与会话轮转影响。

## 修好定义

路径未变时不发 relocate API、不轮转席位；不同路径必须确认后才执行；取消不产生副作用。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
