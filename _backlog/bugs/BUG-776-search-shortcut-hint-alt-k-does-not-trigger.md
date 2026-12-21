---
status: 排查中
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-776：BUG-773 把搜索提示改成 Alt+K，但全局 handler 仍要求 Ctrl/Cmd：按提示按不出来

> 严重级别：P2（左栏搜索按钮 title 写「搜索事项、分话题与角色（Alt+K）」，但按 Alt+K 无反应；网页端唯一可用是 Ctrl+Alt+K，桌面是 ⌘K）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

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
