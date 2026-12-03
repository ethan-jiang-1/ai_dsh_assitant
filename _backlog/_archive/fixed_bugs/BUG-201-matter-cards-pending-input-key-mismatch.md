---
status: 已修
severity: P1
opened: 2026-12-03
---

# BUG-201：`matter-cards.ts` 遗漏 `BUG-174` 复合键迁移，客厅专事卡待拍板输入框每次敲字立刻清空

> 严重级别：P1（客厅主界面专事待拍板交互完全不可输入）｜发现：2026-12-03（Charter c4 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`cards.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/cards.ts#L195) 的 `renderPendingItemsBlock` 已在 `BUG-174` 修复中统一按复合键 `` `${matter.matterId}:${item.id}` `` 读取 `answers`；但 [`matter-cards.ts`](../../../packages/dsh-smart-assistant/src/client/matter-cards.ts#L91-L96) 渲染客厅消息流里的 `cabinet_open_matter` / `matter-turn-tail` 卡片时仍仅用裸 `itemId` 读写 `pendingAnswers`，导致受控输入框的 `value` 永远为 `''`，用户每输入一个字符就会被 React 重渲染立即抹掉。

## 现象与现场证据

2026-12-03 实跑 `runtime/tmp/explore-c4/c4-repro-2.spec.ts`（`Repro 8`）：

```sh
pnpm exec vitest run --config runtime/tmp/explore-c4/vitest.config.ts runtime/tmp/explore-c4/c4-repro-2.spec.ts
```

挂载带 `pendingItems: [{ id: 'item-1', label: '是否采纳保守口径' }]` 的 `createOpenMatterToolView` 后，向 `[data-testid="dsha-matter-card-pending-input-item-1"]` 派发 `input` 事件写入 `'采用保守口径'`，受控输入框的 `input.value` 立即归零为 `''`。

## 根因（读码确认）

[`matter-cards.ts`](../../../packages/dsh-smart-assistant/src/client/matter-cards.ts#L93-L94)：

```ts
onAnswerChange: (itemId, value) => setPendingAnswers(prev => ({ ...prev, [itemId]: value })),
onSubmitItem: itemId => runPending(store.answerMatterPendingItems({ matterId: matter.matterId, itemId, ...(pendingAnswers[itemId] ? { answer: pendingAnswers[itemId] } : {}) })),
```

而 [`cards.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/cards.ts#L195) 固定读取 `answers[\`${matter.matterId}:${item.id}\`] ?? ''`，两边键名不一致。

## 复现

1. 在客厅触发 `cabinet_open_matter` 生成带 `pendingItems` 的专事卡（或在消息流查看带 `pendingItems` 的专事卡）。
2. 在卡片内的待拍板自定义输入框中键入任意文本，观察内容无法保留、每次按键立即被清空且提交时不带自定义答复文本。

## 修复方案（候选，未选定）

- **方案 A（对齐 `session-views.ts` 在 `matter-cards.ts` 改用复合键 `` `${matter.matterId}:${itemId}` ``）**：
  - 同步更新 `onAnswerChange` 与 `onSubmitItem` 的键读取。
  - **代价**：2 行最小改动，与 `session-views.ts:98-99,137` 完全一致。
- **方案 B（收敛 `renderPendingItemsBlock` 接口为按单事项键 `itemId` 映射）**：
  - 让 `renderPendingItemsBlock` 本身统一或内部兼容两种键格式（调用方不再手动拼接 `matterId:`）。
  - **代价**：消除未来调用方再次传错复合键的隐患，需同步修改 `session-views.ts`。

## 修好定义

1. 客厅工具卡中的待拍板输入框每次按键完整保留并在提交时发出用户输入值；
2. 同会话看板与专事卡多待办项互不串扰。

## 验收证据

- [matter-cards.ts](../../../packages/dsh-smart-assistant/src/client/matter-cards.ts): 更新 `onAnswerChange` 与 `onSubmitItem` 使用 `${matter.matterId}:${itemId}`。
- [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts): 新增 `CabinetOpenMatterCard` 输入与提交回归测试。
