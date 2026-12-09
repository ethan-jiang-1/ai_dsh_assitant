---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-490：交付文档卡片焦点环被 `overflow:hidden` 裁切，键盘用户看不见当前选中项

> 严重级别：P1（交付文档 / 成果速览 / 右栏 guide 的整卡点击层是唯一可聚焦元素，焦点环在四个方向都被父级裁切；键盘与低视力用户无法知道 Enter 会打开哪份文档）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 实机 Chrome CDP（1600×1000，`runtime/tmp/explore/audit/audit.json`）：打开「记忆与成果 → 交付文档」，聚焦 `[data-dsha-file-hit]` 后执行 `sweepFocusRingClips`，返回 `checked: 1`、`clipped: [{ selector: "[data-dsha-file-hit]", clippedBy: ["dWSDQq_scrollBody", "dWSDQq_root", "XUJaXq_centerCol", "XUJaXq_frame"] }]`，`ok: false`。
- 同一测量中 `.fileCard` 的 computed `overflow` 为 `hidden/hidden`，卡片高 `62px`，点击层 `inset: 0`（与卡片 padding box 完全重合），焦点环从点击层外侧绘制。
- 卡片的 `aria-label` 与 `title` 存在，读屏能报名称；问题只在焦点可见性。

## 根因（读码确认）

`shared.module.css` 的 `.fileCard { position: relative; height: 62px; padding: 8px 12px; border: .5px solid …; overflow: hidden; }` 与 `.fileHit { position: absolute; inset: 0; z-index: 1; border: 0; background: transparent; }` 组合，使唯一可聚焦的 `.fileHit` 盒子等于卡片 padding box；主题焦点环绘制在盒子外侧，先被 `.fileCard` 的 `overflow:hidden` 裁切，再被外层 host 滚动容器的圆角裁切。包内没有任何 `.fileHit:focus-visible` / `.fileCard:focus-within` 补偿规则。

## 复现

1. `pnpm start` 后打开实例，进入「记忆与成果 → 交付文档」。
2. 按 Tab 直到焦点落在任一交付卡片（`document.activeElement` 为 `[data-dsha-file-hit]`）。
3. 观察卡片周围没有可见焦点环；DevTools 中点击层 `outline` 有值，但父级 `overflow:hidden` 把它裁掉。

## 修复方案（选定）

在 `shared.module.css` 给 `.fileHit:focus-visible` 增加内嵌焦点环：`box-shadow: inset 0 0 0 2px var(--dsha-accent)`，并保留 `outline: none` 防止外环被裁；圆角继承卡片。必要时给 `.fileCard` 增加 `isolation: isolate`，避免内阴影被相邻卡片覆盖。

## 修好定义

`[data-dsha-file-hit]` 在键盘 Tab 聚焦时出现至少 2px 的可见内嵌焦点环；`sweepFocusRingClips` 对 `[data-dsha-file-hit]` 返回 `clipped: []` 或明确只裁外部无关层；中英文、深浅色一致。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
