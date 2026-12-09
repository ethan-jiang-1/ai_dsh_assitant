---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-537：Cabinet 全部表面硬编码字体栈，宿主设置的自定义正文/代码字体不生效

> 严重级别：P1（用户改了字体，聊天区生效、幕僚台不生效；跨平台 CJK 回退也丢失）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- theme-surface.css:16-17 定义 --dsha-font/--dsha-mono 为固定列表；5 个 CSS 模块 20 处使用。
- 宿主 base.css:26-31 用 --dsw-font-family: var(--dsh-font-family-text/code, …)，由 theme-presenter 写入 body。
- 插件根设置 font-family:var(--dsha-font) 覆盖继承。

## 根因（读码确认）

插件自建字体 token 而不是消费宿主语义 token。

## 复现

1. 设置里把正文字体改成 Arial/自定义。
2. 对话流变化；打开记忆/幕僚/流程规则/阅读器，字体不变。

## 修复方案（选定）

--dsha-font/--dsha-mono 改为 var(--dsw-font-family, …) 或直接消费 --dsh-font-family-text/code；保留等宽回退。

## 修好定义

插件表面跟随宿主自定义字体；代码块仍等宽；跨平台回退不丢。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
