---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-250：行动看板搜索框的过滤关键字在左侧栏折叠成图标轨后继续生效，导致事项圆点与 `+N` 全部隐形

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. 在左侧栏展开状态下打开行动看板搜索框并输入关键字（例如未命中的筛选词），然后收起左侧栏进入折叠图标轨（`!wide`，`.dsha-board-rail`）。
2. 由于折叠态与展开态共享同一个经过 `query` 过滤后的 `waiting` / `active` / `done` 列表，且折叠态没有任何搜索框、筛选指示或清除入口，原本正在进行中的事项圆点与 `+N` 溢出提示全数从窄轨消失，用户误以为当前无任何在办事项。

## 复现线索

1. 源码位置：[action-board.ts](../../../packages/dsh-smart-assistant/src/client/action-board.ts#L78-L98)：第 78 行先对 `entries` 应用 `.filter(e => q === '' || ...)`，第 92–97 行在 `!wide` 分支直接消费过滤后的 `waiting` / `active` / `done`。
2. 隔离 CDP 探针实测输出（`explore_r2.mjs`）：
   - 展开时有 2 条活跃事项（`boardBefore: 2`），输入 `'不存在关键词_ZZZ'` 后 `boardFiltered: 0`，折叠左侧栏后 `railAfterSearch: {"hasRail":true,"railMatterCount":0,"railOverflow":null}`。

## 修复方案（候选，未选定）

- 在 `!wide` 折叠图标轨分支基于全量未过滤 `entries`（或在侧栏收起时自动清空/忽略 `query`）渲染事项圆点与 `+N` 溢出角标。

## 修好定义

- 按 Slice 6 根因修复浏览器客户端 UI、阅读器、交互状态同步与 i18n/Toast 行为（客户端保持 <= 3,000 LOC），补齐客户端单测与 CDP/UX 实机巡检全绿。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 6）
- 关联验证套件：[reader-and-markdown.spec.ts](../../../tests/client/reader-and-markdown.spec.ts) · [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts) · [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts) · [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) · [slot-runtime-integration.spec.ts](../../../tests/client/slot-runtime-integration.spec.ts)
- 验证结果：`pnpm verify` (Gate 7b `2955/3000` LOC) + `pnpm cdp:journeys` (5/5) + `pnpm walk:dirty` (全绿)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
