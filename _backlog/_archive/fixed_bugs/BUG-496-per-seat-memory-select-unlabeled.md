---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-496：「按席位查看专属记忆」下拉无名称，唯一入口对读屏不可解释

> 严重级别：P1（这是查看单个席位私有记忆的唯一入口；无名称的组合框让读屏用户不知道选的是“幕僚”，只能盲选）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 实机 CDP（`runtime/tmp/explore/audit/audit.json`）：`[data-testid="dsha-memhub-seat-select"]` 的 `aria: null`、`labelledby: null`、`labels: 0`、`title: null`。
- 源码 `memory-hub-panel.tsx` 把它放在 `secHead` 的 `extra` 槽位；标题文本是兄弟节点，不是 `<label>`，也没有 `aria-labelledby` 指向标题。

## 根因（读码确认）

标题与控件是兄弟关系，`extra` 槽位没有建立 label 关联；select 自身没有名称。

## 复现

1. 进入「记忆与成果 → 偏好与共识」。
2. Tab 到「按席位查看专属记忆」右侧的下拉。
3. 读屏只报“组合框”，选项目前值；无法知道这是席位选择器。

## 修复方案（选定）

给 select 加 `aria-label={t('选择要查看专属记忆的幕僚', 'Advisor whose private memory to view')}`；或给标题加 id 并用 `aria-labelledby` 关联。

## 修好定义

`dsha-memhub-seat-select` 的可访问名称非空；中英文一致；不影响按席位加载逻辑。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
