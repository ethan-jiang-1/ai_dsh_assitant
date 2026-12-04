---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-261：`matterView` 对带 `pendingItems` 的 `active` 专事发出自相矛盾的「预警样式 + 执行中标签」

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. 当一项专事处于 `status: 'active'` 且已经挂载待决策事项（`pendingItems.length > 0`）时，左侧 `ActionBoard` 会正确计算并显示待定数量（`2 项待定`），但通用状态投影 `matterView` 同时返回琥珀预警样式 `cls: 'warn'` 与固定文案 `label: '执行中'`（英文 `Active`）。
2. 在「进展与成果」等消费 `matterView` 的视图中，同一张卡片出现「黄色警告角标写着『执行中』、紧接着下方写着『待你拍板 2 项』」的视觉与文案分裂。

## 复现线索

1. 源码位置：[cards.ts](../../../packages/dsh-smart-assistant/src/client/chrome/cards.ts#L42-L50) `matterView`。
2. `tsx` 直接实测 `matterView`（入参 `status: 'active'`, `pendingItems` 含 2 项）：
   - `[UI-CORE] matterView(active+2pending): {"status":"active","label":"执行中","cls":"warn","awaiting":true,"pendingItems":[{"id":"p1",...},{"id":"p2",...}],"pendingCount":2,...}`

## 修复方案（候选，未选定）

- 当 `awaiting === true`（包括 `active` 且 `pendingCount > 0`）时，让 `matterView` 统一给出语义一致的等待拍板文案（如 `待你拍板` / `Awaiting decision`），并与 `ActionBoard` 保持单一真源状态展示。

## 修好定义

- 按 Slice 6 根因修复浏览器客户端 UI、阅读器、交互状态同步与 i18n/Toast 行为（客户端保持 <= 3,000 LOC），补齐客户端单测与 CDP/UX 实机巡检全绿。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 6）
- 关联验证套件：[reader-and-markdown.spec.ts](../../../tests/client/reader-and-markdown.spec.ts) · [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts) · [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts) · [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) · [slot-runtime-integration.spec.ts](../../../tests/client/slot-runtime-integration.spec.ts)
- 验证结果：`pnpm verify` (Gate 7b `2955/3000` LOC) + `pnpm cdp:journeys` (5/5) + `pnpm walk:dirty` (全绿)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
