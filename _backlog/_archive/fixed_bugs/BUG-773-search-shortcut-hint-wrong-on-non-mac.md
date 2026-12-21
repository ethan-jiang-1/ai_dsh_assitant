---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-773：看板搜索的按钮 title 说 `Alt+Ctrl+K`（Mac 说 `Alt+⌘K`），实际快捷键是 `Alt+K`（裸 K 也接受）

> 严重级别：P2（`action-board.tsx:577-580` 的 searchBtnTitle 与 `searchShortcutHint`（:576）不一致；brand-and-home 的 handler 只认 altKey||metaKey+KeyK（无 ctrl））｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/client/round3-r6-zh-render.spec.ts` 4/4 绿（修前红） ｜ 去向：none

## 抓法

合同定向探索：读 `action-board.tsx:576-580` 的 title 构造与 `board/brand-and-home.tsx:226-231` 的全局按键 handler。

## 现象与现场证据

- 读码 `client/board/action-board.tsx:576`：`const searchShortcutHint = isMacPlatform() ? '⌥⌘K' : 'Alt+K'`；:577-580 的 `searchBtnTitle` 非 Mac 拼的是 `Alt+Ctrl+K`、Mac 是 `⌥⌘K`。
- handler `client/board/brand-and-home.tsx:226-231`：`if ((isAlt || isBare) && e.code === 'KeyK')`；`isAlt = e.altKey && !e.shiftKey`（:226）→ 只按 Alt+K（或裸 K），不认 Ctrl。
- 即：非 Mac 的 title 提示要求用户按一个不会触发的组合（Alt+Ctrl+K），Mac 的 title 则多了 ⌘（实际 Alt+K 也行）。

## 根因（读码确认）

- f566459 引入的 `searchBtnTitle` 把「搜索」文案从旧 header 按钮搬过来时凭印象写了组合键；和同屏的 `searchShortcutHint` 以及真实 handler 都对不上。

## 复现

1. 读 `action-board.tsx:576-580` 的 title 与 `brand-and-home.tsx:226-231` 的 handler。
2. 在非 Mac 浏览器悬停搜索按钮 → 显示 Alt+Ctrl+K；按 Alt+Ctrl+K 无反应，按 Alt+K 才触发。

## 修复方案（候选，未选定）

- 方案 A：title 与 hint 共用同一个 `searchShortcutHint` 变量（代价：小）。
- 方案 B：把 handler 也接受 Ctrl+K（代价：改键盘语义）。
- 方案 C：Mac 的 ⌘ 也纳入 handler（代价：与原生快捷键冲突要查）。

## 修好定义

- 值域：搜索按钮 title 与 hint 都显示真实快捷键 `Alt+K`，不再出现 `Alt+Ctrl+K` / `⌥⌘K`。`tests/client/round3-r6-zh-render.spec.ts` 的 `it('BUG-773 the search button hint is Alt+K (not Alt+Ctrl+K)')`。
- 表示：title 复用 `searchShortcutHint` 单一变量。
- 时序：渲染时生效。
- 相反证据：`tests/client/action-board-and-native-ux.spec.ts` 既有 board 测试绿。

## 修复落地（2026-12-21）

- 变更：`client/board/action-board.tsx` 去掉错误的 `Alt+Ctrl+K`/`⌥⌘K` 拼写与 `isMacPlatform` helper，`searchShortcutHint = Alt+K`，title 复用该变量。
- 回归：新增 BUG-773 it（修前红 → 修后绿）。
