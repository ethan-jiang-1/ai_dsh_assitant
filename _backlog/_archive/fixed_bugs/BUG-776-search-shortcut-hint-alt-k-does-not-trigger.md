---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-776：BUG-773 把搜索提示改成 Alt+K，但全局 handler 仍要求 Ctrl/Cmd：按提示按不出来

> 严重级别：P2（左栏搜索按钮 title 写「搜索事项、分话题与角色（Alt+K）」，但按 Alt+K 无反应；网页端唯一可用是 Ctrl+Alt+K，桌面是 ⌘K）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/client/round4-r9-*.spec.ts + tests/core/round4-r9-i18n.spec.ts 13/13 绿（修前 11 红） ｜ 去向：none

## 抓法

Round-3 修复邻格（BUG-773 把 `searchShortcutHint` 从 `Alt+Ctrl+K`/`Alt+⌘K` 改成 `Alt+K`）：读 `brand-and-home.tsx` 的 `onKeyDown` 早退条件，用 happy-dom 派发三种组合键盘事件实测。

```
pnpm exec vitest run --config runtime/tmp/scratch/round4/client/vitest.scratch.config.ts runtime/tmp/scratch/round4/client/shortcut.spec.tsx
```

## 现象与现场证据

```
NO_PLATFORM {"altOnly":0,"ctrlAlt":1,"metaOnly":1}
DESKTOP {"altOnly":0,"ctrlAlt":1,"metaOnly":2}
```

- `brand-and-home.tsx:224`：`if (e.repeat || hasOpenModal() || (!e.metaKey && !e.ctrlKey)) return` —— 没有任何 Ctrl/Cmd 的按键直接 return，后面才有 `isAlt = e.altKey && !e.shiftKey` / `isBare = isDesktop && !e.altKey && !e.shiftKey`。
- 所以网页端唯一可用是 **Ctrl+Alt+K**，桌面（`dataset.platform` 存在）是 **⌘K**；`action-board.tsx:574` 的 `const searchShortcutHint = 'Alt+K'` 在任何平台都不成立。
- `tests/client/round3-r6-zh-render.spec.ts:61-77`（BUG-773）把 `Alt+K` 写成了期望，并把 `Alt+Ctrl+K` 断言为「不得出现」。
- Round-3 卡面称 handler「只认 altKey||metaKey+KeyK（无 ctrl）」，与该早退条件不符。

## 根因（读码确认）

- 修 BUG-773 时只改了提示字符串，没有对照 `brand-and-home.tsx:224` 的前置守卫。旧的 `Alt+Ctrl+K`（桌面 `Alt+⌘K`）反而是可用的；新提示 `Alt+K` 被 `!metaKey && !ctrlKey` 早退挡掉。
- 三轴：表示——提示与真实键位不一致；值域——键盘事件修饰键组合；时序——静态；相反证据——`round3-r6-zh-render.spec.ts:77` 把错提示固化成期望。

## 复现

1. `pnpm exec vitest run --config runtime/tmp/scratch/round4/client/vitest.scratch.config.ts runtime/tmp/scratch/round4/client/shortcut.spec.tsx` → `altOnly:0`，`ctrlAlt:1`。
2. 真实页面：看左栏搜索按钮 `title` 的 `（Alt+K）`，按 Alt+K 无反应；按 Ctrl+Alt+K 才打开搜索。
3. 读 `brand-and-home.tsx:224` 的 `(!e.metaKey && !e.ctrlKey) return` 与 `action-board.tsx:574`。

## 修复方案（候选，未选定）

- 方案 A：提示与 handler 共源（非桌面 `Ctrl+Alt+K`、桌面 `⌘K`），并改 BUG-773 的旧断言（代价：小，需平台判定）。
- 方案 B：改 handler 接受裸 `Alt+K`（把 KeyK 判断提前到早退前）（代价：与浏览器/系统 Alt 快捷键冲突）。
- 方案 C：统一成 `Ctrl+K`/`⌘K` 并在 handler 接受（代价：需先查宿主原生快捷键是否占用）。

## 修好定义

- 值域：无 `data-platform`（网页）→ 只有 `Ctrl+Alt+K` 触发，裸 `Alt+K` / `Meta+K` 不触发；`data-platform="darwin"`（桌面）→ `⌘K` 触发，`Ctrl+Alt+K` 也仍触发，裸 `Alt+K` 不触发；其他桌面 shell → `Ctrl+K` 提示。`it()`：`BUG-776 the global handler accepts exactly the advertised chords (web Ctrl+Alt+K, desktop ⌘K)`。
- 表示：提示与 handler 共用 `contract/shortcut-hints.ts`（`desktopPlatform()` / `isDesktopShell()` / `searchShortcutHint()`）；网页 title/键帽显示 `Ctrl+Alt+K`，darwin 桌面显示 `⌘K`。`it()`：`BUG-776 the search button hint matches the accepted chord on web and on desktop`、改写后的 `tests/client/round3-r6-zh-render.spec.ts` 同名 it（web 断言 `Ctrl+Alt+K`）。
- 时序：提示在渲染时读 `dataset.platform`（Electron preload 可在 DOMContentLoaded 才标记），handler 在按键时读同一 helper；快捷键语义不变。`it()`：同第一条。
- 相反证据：`tests/client/round3-r6-zh-render.spec.ts` 的旧 BUG-773 it 已按合同改断言（旧期望 `Alt+K` 是错的：handler 第 224 行 `(!e.metaKey && !e.ctrlKey) return` 使裸 Alt+K 永不触发）；`tests/client/action-board-and-native-ux.spec.ts` 的看板搜索按钮/输入框用例继续绿。

## 修复落地（2026-12-21）

- 变更：新增 `packages/dsh-smart-assistant/src/client/contract/shortcut-hints.ts`（`desktopPlatform` / `isDesktopShell` / `searchShortcutHint`）；`board/brand-and-home.tsx` 的 handler 改用 `isDesktopShell()`；`board/action-board.tsx` 的 `searchShortcutHint` 改用 `getSearchShortcutHint()`（web `Ctrl+Alt+K`、darwin `⌘K`、其他桌面 `Ctrl+K`）。
- 回归：`tests/client/round4-r9-shortcut.spec.ts` 两条 `BUG-776 ...`。修前红：`expected '搜索事项、分话题与角色（Alt+K）' to contain 'Ctrl+Alt+K'`；修后绿（该文件 2/2）。
- 旧断言改写：`tests/client/round3-r6-zh-render.spec.ts` 的 BUG-773 it 改为断言真实可触发键位 `Ctrl+Alt+K`（合同依据：handler 的 Ctrl/Cmd 前置守卫），不再断言 `Alt+K`。
- 相邻：`round3-r6-zh-render` 4/4、`action-board-and-native-ux`、`cabinet-ui-slots` 等 12 文件 108 tests 绿。
