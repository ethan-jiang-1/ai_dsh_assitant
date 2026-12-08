---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-553：disableNativeTools 对 preset 层工具静默无效，prompt 却删掉了工具描述

> 严重级别：P1（声明禁用的工具 schema 仍在；模型看到“没有这个工具”却仍可调用并失败）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- verify-tool.ts:105-108 先与全局工具名求交；preset 层工具不在全局，restrict 不会执行。
- :126-135 又从 system prompt 删除 tool:<name>；vendor tools restrict 对未知全局名会 throw，子代理循环吞错。
- 契约 docs/contracts/presets.md:31 声称通过 restrict 收窄。

## 根因（读码确认）

实现只支持全局 tool-fs 工具，未覆盖 preset 层工具；fallback 静默。

## 复现

1. 在席位 capabilities 声明 disableNativeTools:[glob]。
2. 打开新会话观察 prompt 无 glob 描述，但工具 schema 仍有 glob。
3. 调用 glob 被 hard guard 拒绝。

## 修复方案（选定）

对 preset 层工具使用 agent 级工具集裁剪（或显式拒绝该声明并提示）；prompt 与 schema 同源。

## 修好定义

声明禁用后模型既看不到也不能调用；不支持的工具声明被拒绝；测试覆盖。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
