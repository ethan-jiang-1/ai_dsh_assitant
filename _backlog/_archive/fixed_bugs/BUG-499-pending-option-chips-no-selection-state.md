---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-499：「等你拍板」选项 chip 没有 `aria-pressed`/radio 语义，预选推荐项对读屏不可见

> 严重级别：P1（默认预选推荐项后“确认决定”已可用；读屏用户不知道哪项被选中，可能直接提交助手的推荐而以为自己没有选择）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 源码 `conversation/matter-cards.tsx`：chip 只写 `data-dsha-uq-selected={isSel}` 与 `className={styles.selected}`；没有 `aria-pressed`，也没有 `role="radio"`/`aria-checked` 或 `role="radiogroup"`。
- `pickSelected()` 会预选推荐/首个选项；`canConfirmUq` 因此为 true。视觉上只有底色变化。

## 根因（读码确认）

选择状态只存在于 data 属性与 CSS class；没有把状态映射到 ARIA，也没有把问题文本与选项组关联。

## 复现

1. 进入含原生待拍板问题的专事（或渲染含 `questions` 的 matter 数据）。
2. Tab 到任一选项 chip。
3. `getAttribute('aria-pressed') === null`；按 Space 切换后读屏不播报选中/取消。

## 修复方案（选定）

给单选组加 `role="radiogroup"` + `aria-labelledby` 指向问题文本；每个 chip 使用 `role="radio"` + `aria-checked={isSel}`（或多选保留 button 并加 `aria-pressed={isSel}`）；推荐项加可访问说明。

## 修好定义

选项状态可被读屏读出；预选推荐项在进入时即报“已选中”；单选/多选语义与现有 `pickSelected` 行为一致。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
