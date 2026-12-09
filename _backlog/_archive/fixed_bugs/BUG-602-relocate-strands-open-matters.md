---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-602：工作台搬家只轮转席位，所有在办事项仍绑定旧 desk，后续交付写到旧目录并从新索引消失

> 严重级别：P1（“无损搬家”后继续办事写错地方；成果不可见）｜发现：2026-12-09（源码审计 + 调用链证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- rotation.ts:390-421 executeDeskRelocation 只遍历 seats；无 matter/session。
- seat-lifecycle.ts:558-635 bindSeatSession 只对 seats；无 matter 重绑。
- matter-coordinator.ts:765-773 每个 matter 在 host.deskDir 创建独立 workspace/session，之后无更新。
- listDeliverableBundles 扫新 desk；matter.deliverableDirs 相对新 desk。

## 根因（读码确认）

搬家协议只认 manifest.seats，matter 根会话不在参与集合。

## 复现

1. 保持一个 active matter。
2. 工作台搬家到新目录。
3. 打开该 matter 继续产出；文件写到旧 desk，新成果列表不显示。

## 修复方案（选定）

搬家前收集活跃 matter 根会话并轮转/重绑/更新 matters.json；或诚实阻断搬家并列出在办事项，等归档/完成后重试。

## 修好定义

- 卡面修复落地；写操作有真实成功/失败/排队语义，读操作不假空。
- `pnpm check` / `pnpm check:ui` 全绿，补最小行为/负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
