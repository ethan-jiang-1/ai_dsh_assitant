---
status: 已修
severity: P1
opened: 2026-12-09
---

# BUG-603：头部「N 件等你拍板」在打开失败（会话已归档/不存在）时仍清掉事项未读

> 严重级别：P1（唯一新回复信号被一次失败点击销毁；刷新也不恢复）｜发现：2026-12-09（源码审计 + 调用链证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- sidebar-slots.tsx:581 onClick 调用 safeOpenSession 后无条件 store.markMatterSeen。
- navigation.ts:44-55 safeOpenSession 返回 true 即使 openSession 异步 reject，只 toast。

## 根因（读码确认）

打开结果没有参与 markSeen 的先后判断。

## 复现

1. 建一个头部待拍板事项，删除/归档其会话。
2. 点头部 pill。
3. toast 原会话不存在，但未读点消失。

## 修复方案（选定）

先确认会话存在/打开成功再 markSeen；失败保留未读并 warn；与 BUG-508 的顺序判据一致。

## 修好定义

- 卡面修复落地；写操作有真实成功/失败/排队语义，读操作不假空。
- `pnpm check` / `pnpm check:ui` 全绿，补最小行为/负控。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-09）。
- 定向实机/DOM：浅色状态文字、审计表头/滚动区、阅读器核验表、记忆 tab 过滤按钮、未可信/冲突提案反馈、字体 token/字号、承诺解析与 seat 对比度均复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；性能类以缓存/上限/去抖落地，未做架构级重写。
