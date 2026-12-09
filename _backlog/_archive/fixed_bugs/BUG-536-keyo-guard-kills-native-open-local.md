---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-536：桌面上 ⌘⌥O / Ctrl+Alt+O 被插件拦截并提示“去我的幕僚管理工作台”，宿主原生“用本机应用打开”失效

> 严重级别：P1（全局快捷键被劫持；用户无法使用宿主原生 open local）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- brand-and-home.tsx:237 对 KeyO + (alt 或 desktop bare) 直接 blockEvent + warnKeyToast。
- 宿主 ui-open-in-app 的 workspace.openLocal 绑定为 primary+alt+KeyO；shortcuts 监听在 window，stopImmediatePropagation 会阻止它。
- 提示文案与真实动作无关。

## 根因（读码确认）

插件为了拦截某个旧快捷键，无条件捕获了宿主仍然使用的 KeyO 组合。

## 复现

1. 桌面 Web/Desktop 打开任意会话。
2. 按 ⌘⌥O（或 Ctrl+Alt+O）。
3. 没有打开本机应用，只出现“请在我的幕僚 → 高级设置管理工作台目录”。

## 修复方案（选定）

删除对 KeyO 的全局拦截，或只在确有 Cabinet 专属动作且不冲突时拦截；提示改为真实动作。

## 修好定义

原生 open local 恢复；Cabinet 不劫持无主快捷键；zh/en 提示真实。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
