---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-582：desk relocate 服务端没有同路径 no-op 守卫，API/重试/~/ 变体可让全部席位轮转并归档旧会话

> 严重级别：P1（破坏性：无搬家却轮转所有席位）｜发现：2026-12-09（源码审计 + 调用链证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- seat-lifecycle.ts:572-614 runRelocateDeskDir 不比较目标与 host.deskDir。
- rotation.ts:390/395-398/453-473/561 为每个活跃席位创建新会话并归档旧会话。
- 客户端只在 cabinet-panel.tsx:326-337 做 trim 字符串比较；~/desk 与 /Users/x/desk 可通过。

## 根因（读码确认）

同路径短路只在客户端；宿主把 no-op 当真实搬家。

## 复现

1. 当前 desk 为 /Users/x/desk。
2. POST relocate deskDir=~/desk（或直接 API 同路径）。
3. migratedFiles=0，但所有席位新会话、旧会话归档。

## 修复方案（选定）

runRelocateDeskDir 先 canonical 比较；相同则返回 noop，不轮转、不归档；补路由负控。

## 修好定义

- 卡面修复方案落地；失败路径有正确状态/错误/回滚，不静默成功。
- 现有 `pnpm check` / `pnpm check:ui` 保持全绿，补最小宿主/路由负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
