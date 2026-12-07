---
status: 修复就绪
severity: P1
opened: 2026-12-07
---

# BUG-475：左栏行动看板搜索无匹配时呈现整片纯空白无反馈，缺少空态提示与一键清空入口

> 严重级别：P1（导航检索反馈缺失：在左栏「手头的事」搜索框输入无命中关键词后，整个列表区域骤变为一片空白，既无「无匹配事项」提示也无一键清空按钮，用户容易误判数据丢失或加载失败）｜发现：2026-12-07（DSH 0.2.2 实机 Chrome CDP `Z3-BOARD-DOCK-RISK` 实证）｜状态：修复就绪

## 现象与现场证据

- 实机 Chrome CDP（`probe-zone1-to-5.mjs` `Z3-BOARD-DOCK-RISK`）：点击 `dsha-board-search-btn` 输入 `zzz_no_match_999` 后：
  - `emptySearch.text`: `"手头的事"`；
  - `emptySearch.visibleChildren`: 仅剩标题栏与输入框两行，下方整片空白，零空态文案、零重置按钮。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/action-board.ts`](../../../packages/dsh-smart-assistant/src/client/action-board.ts) 第 191–215 行在 `q !== ''` 且 `waiting/active/done/archived/topics` 全部为空时均返回 `null`，未渲染空搜索状态。

## 复现

1. 打开 Web UI，按 `Alt+⌘K` 或点击左栏「手头的事」旁放大镜图标。
2. 输入任意不匹配关键词（如 `不存在的事项`）。
3. 观察整个左栏事项区域变成空白，没有任何「无匹配结果」反馈或清除按钮。

## 修复方案（选定）

- 在 [`packages/dsh-smart-assistant/src/client/action-board.ts`](../../../packages/dsh-smart-assistant/src/client/action-board.ts) 中当 `q !== ''` 且 `waiting.length + active.length + done.length + archived.length + topics.length === 0` 时，渲染简洁的空搜索反馈块（`data-testid="dsha-board-search-empty"`），提示「未找到匹配的事项或话题」并附一键「清空搜索」按钮。

## 修好定义

1. 左栏搜索输入无命中关键词时，显示 `dsha-board-search-empty` 空态提示与「清空搜索」按钮（中英双语）。
2. 点击「清空搜索」立即清空输入并恢复完整事项列表。
3. 客户端单测（先红后绿）+ 实机 Chrome CDP 复测全绿。

## 验收证据

- [`tests/client/action-board-and-native-ux.spec.ts`](../../../tests/client/action-board-and-native-ux.spec.ts)：新增 `BUG-475` 回归，验证左栏行动看板零匹配搜索呈现 `dsha-board-search-empty` 空态提示，点击 `dsha-board-search-clear` 一键清空并恢复事项列表。
- 实机 Chrome CDP 复测：`BUG-475 -> { ok: true, cleared: true }`。
- `pnpm check`（536/536 单测、17/17 门禁）与 `pnpm check:ui`（`walk: green`）全绿。
