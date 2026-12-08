---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-492：「原始档案编辑」主 `<textarea>` 无无障碍名且 `:focus{outline:none}`，键盘与读屏无法识别

> 严重级别：P1（这是唯一编辑 USER.md / MEMORY.md / commitments 等原始档案的入口；无标签让读屏只报“多行编辑”，无焦点样式让低视力用户不知道已进入编辑器）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 实机 CDP（`runtime/tmp/explore/audit/audit.json`）：`[data-testid="dsha-file-editor"]` 的 `aria: null`、`labelledby: null`、`labels: 0`、`placeholder: null`、`title: null`；聚焦后 computed `outline: "none 3px"`。
- 源码 `cabinet-panel.tsx` 的 `<textarea data-testid="dsha-file-editor" className={sharedStyles.cabTa} ... />` 没有 `id`/`aria-label`/`aria-labelledby`；`shared.module.css` 的 `.cabTa:focus { outline: none; border-color: var(--dsha-accent); }` 仅把 0.5px 边框换色。

## 根因（读码确认）

原始档案编辑器在 TSX 迁移时保留了视觉结构，但没有补可访问名称；`.cabTa` 的 focus 规则主动移除 outline，导致键盘焦点只剩 0.5px 边框变色。

## 复现

1. 进入「我的幕僚 → 高级设置、原始档案与安全审计 → 原始档案编辑」。
2. 用 Tab 从「保存文件」进入 textarea。
3. 读屏只报“edit text, multi-line”；视觉上几乎看不到焦点。

## 修复方案（选定）

给 textarea 增加 `aria-label`（例如 `原始档案正文：${fileKey}` / `Raw file content: ${fileKey}`），并在 `.cabTa:focus-visible` 恢复可见焦点环（`outline: 2px solid var(--dsha-accent); outline-offset: -2px;`）；保存/切换文件时保留 `aria-busy`。

## 修好定义

`[data-testid="dsha-file-editor"]` 的 `aria-label` 非空且随文件名变化；`:focus-visible` 有至少 2px 可见焦点环；中英文文案齐全。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
