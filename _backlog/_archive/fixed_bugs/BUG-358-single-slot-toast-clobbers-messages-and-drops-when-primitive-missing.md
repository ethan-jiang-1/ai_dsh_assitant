---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-358：`primitives.ts` 单槽位 `toastState` 覆盖连续通知且缺少原生 `Toast` 原语时全量静默丢失提示

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

`registerToastOverlay` 使用单个全局变量 `toastState` 保存当前唯一 Toast。一方面连续操作先后触发两句警告/撤销提示时，后者立即静默覆盖前者；另一方面当宿主 `@deepseek-ai/dsh-client-ui-primitives` 未导出 `Toast` 组件时，第 119 行 `if (cur === null || !isComp(T)) return null` 不提供任何兜底通知 DOM，导致全站报错、保存确认与「撤销」按钮全部静默失效。

## 复现线索

1. 源码位置：[primitives.ts](../../../packages/dsh-smart-assistant/src/client/chrome/primitives.ts#L105-L123)。

## 修复方案（候选，未选定）

- 维护有界 FIFO Toast 队列（或按序列号有序替换并短暂保留最近未读报错），并在宿主缺少原生 `Toast` 组件时渲染轻量内置 Toast 兜底条。

## 修好定义

- 按 Slice 6 根因修复浏览器客户端 UI、阅读器、交互状态同步与 i18n/Toast 行为（客户端保持 <= 3,000 LOC），补齐客户端单测与 CDP/UX 实机巡检全绿。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 6）
- 关联验证套件：[reader-and-markdown.spec.ts](../../../tests/client/reader-and-markdown.spec.ts) · [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts) · [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts) · [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) · [slot-runtime-integration.spec.ts](../../../tests/client/slot-runtime-integration.spec.ts)
- 验证结果：`pnpm verify` (Gate 7b `2955/3000` LOC) + `pnpm cdp:journeys` (5/5) + `pnpm walk:dirty` (全绿)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
