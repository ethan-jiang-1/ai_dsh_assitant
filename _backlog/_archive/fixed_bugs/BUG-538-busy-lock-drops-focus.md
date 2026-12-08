---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-538：useBusyLock 在异步动作开始时禁用当前按钮，键盘焦点掉到 body

> 严重级别：P1（每次键盘触发保存/运行/导出后焦点丢失，下一次 Tab 从页面顶部开始）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- primitives.tsx:224-233 lock() 同步 setBusy(true)，按钮渲染 disabled。
- composer-controls.tsx:228/239、routines-panel.tsx:245-246、memory-hub-panel.tsx:568、cards.tsx:239 等均直接 disabled={busy}。
- 浏览器在 disabled 元素上移动焦点到 body。

## 根因（读码确认）

busy 锁只考虑防重入，没有考虑焦点保持。

## 复现

1. 键盘聚焦「日常快答/深度研判」或规则「立即试跑」。
2. 按 Enter。
3. 请求期间按钮 disabled，焦点回 body；请求结束后也不恢复。

## 修复方案（选定）

请求期间用 aria-disabled + ref 防重入而不是原生 disabled，或在 lock 清除后把焦点还给触发元素；删除/不可重复动作可保留 disabled。

## 修好定义

键盘动作后焦点保持在原控件或明确后继；防重入仍有效；测试覆盖。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
