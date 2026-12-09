---
status: 修复就绪
severity: P1
opened: 2026-12-07
---

# BUG-464：「自动化任务」页点击「已开启」状态筛选标签被 `brand-and-home.ts` 误拦截，用户被踢回主理人对话

> 严重级别：P1（核心页面导航破坏：用户在「自动化任务」切换「已暂停 / 已结束 / 全部」后点击第一个筛选标签「已开启」，被强行弹回私人主理人对话并弹出新建提示，彻底无法切回「已开启」筛选视图）｜发现：2026-12-07（DSH 0.2.2 升级 QA 工具后实机 Chrome CDP 探索测试）｜状态：修复就绪

## 现象与现场证据

- 实机 Chrome CDP（`probe-deep-ux.mjs` `TEST-B`）在「规矩 → 去『自动化任务』」页面：
  - 点击「已暂停」：`afterPausedStillOnPage: true`（正常切换筛选）；
  - 点击「已开启」：`afterActiveStillOnPage: false`，立即被踢出 `task-manager-page` 跳回私人主理人对话，并弹出 Toast：`请直接向主理人交代定时要求，或在「自动化任务」下拉选「手动创建」`。

## 根因（读码确认）

- `vendor/dsh/packages/client/ui-schedule/src/client/TaskManagerPage.tsx:203` 与 `:223` 在页面内存在两个 `role="group"` 容器：
  - 右上角新建分裂按钮组 `<span role="group">`（包含 `+ 新建` 与 `button[aria-haspopup="menu"]`）；
  - 下方状态筛选栏 `<div role="group">`（首个子按钮为「已开启」，同样无 `aria-haspopup` 属性）。
- [`packages/dsh-smart-assistant/src/client/brand-and-home.ts`](../../../packages/dsh-smart-assistant/src/client/brand-and-home.ts) 第 113 行（`BUG-461` 修复）使用 `btn.closest('[data-testid="task-manager-page"] [role="group"]') !== null && btn.matches(':first-child') && !btn.hasAttribute('aria-haspopup')`，无差别命中了筛选栏首个按钮「已开启」。

## 复现

1. 打开 Web UI，从左栏点击「规矩」→「去『自动化任务』」。
2. 点击筛选标签「已暂停」，再点击筛选标签「已开启」。
3. 观察页面被误拦并跳转回私人主理人对话，无法回到「已开启」筛选列表。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/brand-and-home.ts`](../../../packages/dsh-smart-assistant/src/client/brand-and-home.ts) 将 `isNewBtn` 收窄为：所在 `[role="group"]` 内部必须存在 `button[aria-haspopup="menu"]`（新建分裂按钮组独有特征），且被点按钮为该组内首个 `<button>` 且自身不带 `aria-haspopup`。

## 修好定义

1. 在「自动化任务」点击「已暂停」再点击「已开启」，页面停留在 `task-manager-page` 并正常切回「已开启」筛选视图，不触发任何回主页跳转或 Toast。
2. 点击右上角 `+ 新建` 主按钮与下拉首项「通过对话创建」仍继续拦截并回到私人主理人，下拉「手动创建」正常展开。
3. 新增单测（先红后绿）+ 实机 Chrome CDP 复测全绿。

## 验收证据

- [`tests/client/action-board-and-native-ux.spec.ts`](../../../tests/client/action-board-and-native-ux.spec.ts)：新增 `BUG-464` 回归，验证不含 `button[aria-haspopup="menu"]` 的状态筛选组首项（「已开启」）点击不被拦截，而新建分裂按钮组首项与下拉「通过对话创建」仍正确路由回主理人。
- 实机 Chrome CDP 复测：`BUG-464 -> { ok: true, stillOnPage: true, pausedPressed: "true", activePressed: "true", label: "已开启" }`。
- `pnpm check`（536/536 单测、17/17 门禁）与 `pnpm check:ui`（`walk: green`）全绿。
