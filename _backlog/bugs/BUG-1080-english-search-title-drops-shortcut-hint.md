---
status: 排查中
severity: P2
opened: 2026-12-25
source: audit
classes: [M11, M5]
---

# BUG-1080：英文搜索按钮 title 丢掉快捷键提示

> 严重级别：P2（`action-board.tsx` 的 `searchBtnTitle` 中文串含 `${searchShortcutHint}`，英文串没有 → 英文界面悬停搜索按钮看不到快捷键；kbd 仍显示，不影响功能）｜发现：2026-12-25（Round-8 对抗审计 · r8-client-projection）｜状态：排查中

## 抓法
机械对拍脚本（逐文件抽 `t(...)`/`tr(...)` 两个模板串，比较 `${` 个数）；全 client 只此一处不等。

## 现象与现场证据
```
packages/dsh-smart-assistant/src/client/board/action-board.tsx:577 zhInterp=1 enInterp=0
  zh=`搜索事项、分话题与角色（${searchShortcutHint}）`
  en='Search matters, topics & roles'
mismatches = 1
```

## 根因（读码确认）
`client/board/action-board.tsx:576-580` 改 hint 时只改了 zh 模板。

## 复现
切换 `en-US` → 看左栏搜索按钮 `title`（`title={searchBtnTitle}`）→ 只有 `Search matters, topics & roles`，没有 `Ctrl+Alt+K`/`⌘K`；中文界面有。

## 修复方案（候选，未选定）
- 方案 A：英文改成 `` `Search matters, topics & roles (${searchShortcutHint})` ``。代价：一行。
- 方案 B：给 i18n 对拍加测试（仅模板插值数）。代价：小。
