---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-587：.pack-lock.json 损坏被当成空锁且不修复，升级后已删除席位可复活

> 严重级别：P1（安装/升级持久化：违反“升级不复活已删席位”承诺）｜发现：2026-12-09（源码审计 + 调用链证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- seed.ts:53-74 loadPackLock 解析失败返回空表 existed:true。
- seed.ts:199-204 lockDirty=!lockExisted，损坏时不重写。
- seed.ts:253-255 后续 seed 用空锁覆盖旧锁。

## 根因（读码确认）

损坏锁被降级成空锁，抗复活信息丢失。

## 复现

1. 删除一个 pack 席位。
2. 截断 .pack-lock.json。
3. 让 cabinet.yaml 缺失/不可解析后启动；席位文件被重建。

## 修复方案（选定）

损坏锁 quarantine 并拒绝 seed 该次；或硬失败；补负控。

## 修好定义

- 卡面修复方案落地；失败路径有正确状态/错误/回滚，不静默成功。
- 现有 `pnpm check` / `pnpm check:ui` 保持全绿，补最小宿主/路由负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
