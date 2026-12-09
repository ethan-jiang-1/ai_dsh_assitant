---
status: 已修
severity: P1
opened: 2026-12-07
---

# BUG-453：DSH 0.2.2 窄屏抽屉（`< 768px`）关闭态残留 `role="dialog"` 致全部快捷键护栏失效且 `Alt+⌘K` 无法唤起搜索

> 严重级别：P1（`< 768px` 窄屏下保护主理人/专席/专事的快捷键护栏全线失效：`Alt+⌘A` 直接归档受保护的私人主理人导致界面坠入死锁空态，`Alt+⌘N` 泄漏孤儿空白会话，`Alt+⌘K` 静默无反应；同时 `geometry-invariants.mjs` 跳过 `720×450` 命中校验）｜发现：2026-12-07（DSH 0.2.2 实机 Chrome CDP 探索测试 + 读码确认）｜状态：已修 ｜ 审查：agent — 根因证据、分层回归测试、真实 Chrome `720×450` CDP 复测、`pnpm check` 与 `pnpm check:ui` 全绿 ｜ 去向：none

## 现象与现场证据

- 在隔离脏态实例中以 `720×450`（DSH 0.2.2 `SIDEBAR_DRAWER_BREAKPOINT = 768` 抽屉模式）关闭侧栏抽屉后实测：
  1. `document.querySelector('[role="dialog"], [aria-modal="true"], dialog[open]')` 命中处于收起态（`x = -280`、`aria-modal = null`、外层带 `inert`）的 `<div data-shortcut-modal="sidebar" role="dialog">`；
  2. 在主理人首屏按 `Alt+⌘N`：未触发幕僚台拦截与 Toast，DSH 原生新建了孤儿临时空白会话（盘上会话数 `2 → 3`，屏幕出现 `Temporary chat · does not update memory`）；
  3. 在主理人首屏按 `Alt+⌘A`：未触发受保护席位拦截，DSH 直接归档了「私人主理人」主会话并弹出 `会话已归档，可 撤销 或 筛选已归档会话`，主画布塌陷为不可输入的 `选择工作区 / 选择一个工作区开始` 死态（且左栏已被 ActionBoard 接管，无原生「筛选已归档会话」入口）；
  4. 按 `Alt+⌘K`：抽屉不展开、搜索框不聚焦，静默无响应；
  5. 同源排查发现 [`probes/cdp/geometry-invariants.mjs`](../../../probes/cdp/geometry-invariants.mjs) 第 467 行使用相同选择器判定 `hasBlockingOverlay`，在 `720×450` 下静默跳过所有 `elementFromPoint` 命中检查。

## 根因（读码确认）

1. DSH `0.2.2` 的 `vendor/dsh/packages/client/ui-sidebar/src/client/SidebarRoot.tsx` 第 311 行在 `drawer === true` 时恒定渲染 `role="dialog"` 与 `data-shortcut-modal="sidebar"`（关闭时仅移除 `aria-modal` 并由 `AppFrame.tsx` 在父节点挂 `inert=""`），第 189 行令 `wide = drawer || ...` 在抽屉关闭时仍为 `true`。
2. [`packages/dsh-smart-assistant/src/client/brand-and-home.ts`](../../../packages/dsh-smart-assistant/src/client/brand-and-home.ts) 第 103 行以 `document.querySelector('[role="dialog"], [aria-modal="true"], dialog[open]') !== null` 判定是否存在弹窗，误把收起态抽屉当成打开中的模态框，导致全部快捷键护栏提前 `return`。
3. [`packages/dsh-smart-assistant/src/client/action-board.ts`](../../../packages/dsh-smart-assistant/src/client/action-board.ts) 第 87 行仅在 `!wide` 时调用 `props?.expandSidebar?.()`；抽屉关闭态下 `wide === true` 但元素位于 `[inert]` / `[data-sidebar-collapsed]` 树内，既不展开抽屉，对 `inert` 输入框 `focus()` 亦无效。
4. [`probes/cdp/geometry-invariants.mjs`](../../../probes/cdp/geometry-invariants.mjs) 第 467 行同源误判关闭态抽屉为阻塞浮层。

## 复现

1. 启动 Web UI 并缩窄视口至 `720×450`（抽屉默认关闭）。
2. 在「私人主理人」会话按 `Alt+⌘N` → 产生孤儿临时空白会话。
3. 回到「私人主理人」按 `Alt+⌘A` → 主理人会话被直接归档，画布退化为「选择一个工作区开始」。
4. 按 `Alt+⌘K` → 侧栏抽屉不打开、搜索栏不可见。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/brand-and-home.ts`](../../../packages/dsh-smart-assistant/src/client/brand-and-home.ts) 将弹窗判定收窄为「仅命中活跃、非 `[inert]`/`[hidden]` 的弹窗，且对 `data-shortcut-modal="sidebar"` 要求 `aria-modal="true"`」。
- 在 [`packages/dsh-smart-assistant/src/client/action-board.ts`](../../../packages/dsh-smart-assistant/src/client/action-board.ts) 为看板根容器挂 `ref`，当 `dsha:board-search` 触发且 `!wide` 或根节点处于 `[inert]` / `[data-sidebar-collapsed]` 内时调用 `props?.expandSidebar?.()`，并在展开解除 `inert` 后聚焦搜索框。
- 同源修复 [`probes/cdp/geometry-invariants.mjs`](../../../probes/cdp/geometry-invariants.mjs) 的 `hasBlockingOverlay` 判定，使其不再把关闭态 `[inert]` 抽屉当成遮挡弹窗。

## 修好定义

1. `< 768px`（`720×450`）抽屉关闭态下：`Alt+⌘A` 阻断归档主理人并弹出受保护警告 Toast，`Alt+⌘N` 不新建孤儿会话，`Alt+⌘K` 展开抽屉并聚焦事项搜索框；真实模态框（含展开态抽屉 `aria-modal="true"`）打开时仍不拦截弹窗内按键。
2. `probes/cdp/geometry-invariants.mjs` 在 `720×450` 抽屉关闭态下真实执行控件 `elementFromPoint` 校验且无误报/漏报。
3. 补齐 `tests/client/` 单元回归并在真实 Chrome `720×450` 下复测通过。

## 验收证据

- [`tests/client/action-board-and-native-ux.spec.ts`](../../../tests/client/action-board-and-native-ux.spec.ts) 新增 `BUG-453` 窄屏关闭态 `[inert]` 抽屉回归测试（`Alt+⌘A` / `Alt+⌘N` / `Shift+⌘F` / `Alt+⌘K` + 打开态真弹窗放行，通过）。
- 实机 Chrome `720×450` CDP 复测通过：`Alt+⌘N` 零孤儿会话（`2 → 2`）、`Alt+⌘A` 阻断归档主理人并弹出受保护提示、`Alt+⌘K` 展开抽屉并聚焦事项搜索框。
- `pnpm check`（516/516 单测、17/17 门禁零警告）与 `pnpm check:ui`（`webui-frozen-journeys.mjs` + 5 视口 `walk:dirty` 含 `720×450` `hasBlockingOverlay` 修复）全绿。
