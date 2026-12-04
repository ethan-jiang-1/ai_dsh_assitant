---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-263：英文界面下例行任务直出中文持久化文案，且 `AmbientDock` 已应用记忆横幅在重挂载后反复重现

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象

1. 在 `RoutinesPanel` 与 Composer `/routine` 弹窗中，触发方式与执行摘要直接读取持久化在 `routines.json` 的中文原文字段（`r.triggerLabel`、`r.lastTrigger.reason`、`r.lastSummary`），当用户把 DSH 界面语言切换为英文（`en`）时，例行卡片与补全菜单仍大面积显示中文（「手工触发」「已派发至 机要秘书」等）。
2. `AmbientDock` 用来记录已看过/关闭的「已应用记忆」横幅的状态 `seenProposals` 仅存储在组件局部 `useState([])` 中；当侧栏/会话视图发生卸载再重新挂载（切换面板或刷新路由）时，`seenProposals` 清零重置，10 分钟窗口内已确认应用且曾关闭的 `applied` 记忆横幅会反复弹回提示条。

## 复现线索

1. 源码位置：
   - [routines-panel.ts](../../../packages/dsh-smart-assistant/src/client/routines-panel.ts#L57-L69) 直接渲染 `r.triggerLabel` 与 `r.lastSummary`。
   - [composer-controls.ts](../../../packages/dsh-smart-assistant/src/client/composer-controls.ts#L116) `/routine` 候选列表直接返回 `detail: r.triggerLabel`。
   - [ambient-dock.ts](../../../packages/dsh-smart-assistant/src/client/ambient-dock.ts#L15-L27) `const [seenProposals, setSeenProposals] = useState<readonly string[]>([])` 与 `p.status === 'applied' && !seenProposals.includes(p.id)`。

## 修复方案（候选，未选定）

- 在例行记录与 UI 渲染之间按结构化枚举字段（`trigger`、`cron`、`time`、`lastTrigger.kind`、`seatId`）动态按当前 `lang` 格式化展示文案，而非仅存单一中文快照字符串。
- 将 `seenProposals` 持久化到组件外模块级集合或 `sessionStorage`，避免视图重挂载后重弹已读应用横幅。

## 修好定义

- 按 Slice 6 根因修复浏览器客户端 UI、阅读器、交互状态同步与 i18n/Toast 行为（客户端保持 <= 3,000 LOC），补齐客户端单测与 CDP/UX 实机巡检全绿。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 6）
- 关联验证套件：[reader-and-markdown.spec.ts](../../../tests/client/reader-and-markdown.spec.ts) · [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts) · [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts) · [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) · [slot-runtime-integration.spec.ts](../../../tests/client/slot-runtime-integration.spec.ts)
- 验证结果：`pnpm verify` (Gate 7b `2955/3000` LOC) + `pnpm cdp:journeys` (5/5) + `pnpm walk:dirty` (全绿)；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
