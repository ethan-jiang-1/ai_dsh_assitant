---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-539：窄屏/视图被收进 More 菜单时，头部「N 项待拍板」按钮静默无效

> 严重级别：P1（按钮承诺带用户去答复，实际无导航、无提示）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- sidebar-slots.tsx:596-609 用中文/英文文本查找 role=tab；宿主 ConversationSession.tsx:120-143 在 row 宽度 <288 时把非首个视图收进 ViewsMoreMenu，tab 不在 DOM。
- 找不到 el 时无 toast/回退；80ms 后 pending 区块也未挂载。
- 同一选择器还会误匹配 reader file tab。

## 根因（读码确认）

跳转依赖本地化文本匹配且假设视图 tab 一定渲染。

## 复现

1. 390×844 或 200% zoom 打开有待拍板项的专事。
2. 点头部「N 项待拍板」。
3. 无任何变化。

## 修复方案（选定）

用视图注册表/稳定 testid 切换视图，并在目标视图位于 More 菜单时打开菜单或直接 navigate；找不到时 toast。

## 修好定义

宽屏按稳定视图切换；窄屏经 More 菜单仍可到达；确实无法切换时给出可见提示，不再静默无效。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
