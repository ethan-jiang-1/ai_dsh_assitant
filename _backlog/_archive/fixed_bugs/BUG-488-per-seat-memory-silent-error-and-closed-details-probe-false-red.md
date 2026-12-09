---
status: 已修
severity: P1
opened: 2026-12-07
---

# BUG-488：「按席位查看专属记忆」静默吞错伪装为空状态且不随变更刷新，且几何探针误报闭合 `<details>` 隐藏控件

> 严重级别：P1（违背 fail-loud 导致静默失真 + 探索工具假红：`memory-hub-panel.ts` 读取席位 `MEMORY.md` 失败时直接 `setSeatMemText('')` 向用户谎称「该席位尚无专属记忆条目」且冲突裁决/记忆变更后不重新加载；同时 `geometry-invariants.mjs` `isVisible()` 在 Chromium 131+ 未排除闭合 `<details:not([open])>` 内的 `content-visibility: hidden` 子元素，导致 `auditCurrentPage` 在「流程规则 → 新建规则」稳定误报 `interactive-clipped-or-occluded`）｜发现：2026-12-07（第三轮实机 Chrome CDP `probe1` line 227、`probe2` TEST 1 与 `memory-hub-panel.ts` 源码审计）｜状态：已修 ｜ 审查：agent — 机械门禁与实机 CDP 复测全绿 ｜ 去向：none

## 现象与现场证据

- 读码 [`packages/dsh-smart-assistant/src/client/memory-hub-panel.ts`](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts) 第 79–83 行：
  - `store.readFile(\`advisors/${memSeatId}/MEMORY.md\`).then(..., () => { if (!off) setSeatMemText('') })`：任何网络/404/500/权限失败都被静默吞成空串，UI 渲染「该席位尚无专属记忆条目。」且没有重试入口；
  - `useEffect` 依赖数组仅为 `[memSeatId]`，未监听 `state.manifest.revision` / `conflictSig` / `propSig`，也不在点击顶栏「刷新」按钮时重拉席位记忆。
- 实机 Chrome CDP（`probe1-audit.mjs` line 227 + `probe2-interactions.mjs` TEST 1）：
  - 在「流程规则」点击「新建规则」后（`dsha-routine-form-advanced` 处于闭合态 `detailsOpen: false`），`auditCurrentPage()` 立即报 `interactive-clipped-or-occluded: [{"label":"dsha-routine-id","width":232,"height":30,"hitOk":false,"hitTag":"dsha-cab-row"}]`；
  - 原因是 Chromium 131+ 闭合 `<details>` 使用 `::details-content { content-visibility: hidden }`，子元素保留非零 `getBoundingClientRect()`，`geometry-invariants.mjs:487` `isVisible()` 误判其可见。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/memory-hub-panel.ts`](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts) 第 56、79–83、303–306 行缺少席位记忆加载状态（`loading`/`error`/`ok`）与重试/刷新联动。
- [`probes/cdp/geometry-invariants.mjs`](../../../probes/cdp/geometry-invariants.mjs) 第 487–493 行 `isVisible()` 未检查 `el.closest('details:not([open])')`（非 `<summary>` 子元素）。

## 复现

1. 打开「记忆与成果 → 偏好与共识 → 按席位查看专属记忆」，模拟 `GET /api/cabinet.file?key=advisors/finance/MEMORY.md` 失败 → 页面无错误提示，直接显示「该席位尚无专属记忆条目。」。
2. 打开「流程规则 → 新建规则」（保持「高级选项」折叠），执行 `auditCurrentPage(browser)` → 触发 `dsha-routine-id` `interactive-clipped-or-occluded` 误报。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/memory-hub-panel.ts`](../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts) 将「按席位查看专属记忆」升级为显式 `idle`/`loading`/`ready`/`error` 状态机，读取失败展示 `dsha-memhub-seat-mem-error` 与「重试加载」按钮，并随 `seatMemTick`/`manifest.revision`/冲突/提案变更自动刷新；在 [`probes/cdp/geometry-invariants.mjs`](../../../probes/cdp/geometry-invariants.mjs) 与 [`probes/cdp/explore-kit.mjs`](../../../probes/cdp/explore-kit.mjs) 的 `isVisible()` 排除闭合 `details:not([open])` 内部非 `<summary>` 子节点。

## 修好定义

1. 席位记忆读取失败显式报错并提供一键重试恢复，不再伪装为空状态。
2. 几何/焦点环探针对闭合 `<details>` 内部隐藏控件零误报。

## 验收证据

- [`tests/client/ux-invariants-contracts.spec.ts`](../../../tests/client/ux-invariants-contracts.spec.ts)、[`tests/checks/geometry-invariants.test.mjs`](../../../tests/checks/geometry-invariants.test.mjs) 与 [`tests/checks/cdp-explore-kit.test.mjs`](../../../tests/checks/cdp-explore-kit.test.mjs)：验证 Per-Seat Memory 报错与重试恢复，以及两处探针均含 `details:not([open])` 过滤。
- 实机 Chrome CDP 复测（新建规则页闭合 `<details>`）：`routineAuditOk: true`、`routineViolations: []`。
- `pnpm check`（544/544 单测、17/17 门禁）与 `pnpm check:ui`（`walk: green`）全绿。
