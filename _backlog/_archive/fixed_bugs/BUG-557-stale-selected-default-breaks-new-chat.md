---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-557：安装/升级后 profile 仍保留被禁用的 selectedDefault，点原生“新会话”永远失败

> 严重级别：P1（普通新对话按钮坏了；Cabinet 自带流程显式 preset 不受影响）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- cordis.patch.yml:285-296 禁用 standard/ptc/minimal/cordis；:319-321 只设 default:cabinet-general。
- agent-preset-registry 用 selectedDefault ?? default；resolve 对未挂载 id 抛 not-found。
- bootstrap.mjs RETIRED_PRESET_IDS 只清 assistant。

## 根因（读码确认）

安装清理只认识 V1 assistant，没有清理本包禁用的内置 preset。

## 复现

1. 在旧 profile 选过 standard 作为默认。
2. 安装/升级本插件。
3. 点原生新会话；报 agent-preset/not-found。

## 修复方案（选定）

安装/升级时把 selectedDefault 中属于本包禁用集合的值清除或重指 cabinet-general；迁移报告可见。

## 修好定义

新会话可用；旧 selectedDefault 不再指向禁用 preset；测试覆盖。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
