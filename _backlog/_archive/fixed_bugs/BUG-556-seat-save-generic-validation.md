---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-556：席位保存把 canConsult 未知席位等字段错误折叠成通用“请检查输入项”，用户无法定位

> 严重级别：P1（自由文本 canConsult 一个 typo 即永久通用错误；字段在表单里无法修正）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- cabinet-panel.tsx:58-67 fmtSeatErr 只映射 color/roleSummary/authorizedDirs，其余 invalid cabinet.yaml 统一“请检查输入项”。
- store.ts:357-360 的 canConsult 引用未知/自身席位错误被吞。
- canDispatch 在非 general 档位被 disabled，若旧值触发拒绝也无法清除。

## 根因（读码确认）

客户端没有解析 host 的字段级 reason，表单也没有 canConsult id 选择器。

## 复现

1. 编辑席位，在可咨询席位填 financee（typo）。
2. 保存。
3. 只看到通用错误，无法知道是 canConsult。

## 修复方案（选定）

把 host 的字段原因透传/本地化；canConsult 改为多选或校验 id；不可用字段提供清除路径。

## 修好定义

错误指向具体字段；用户可修正；测试覆盖。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
