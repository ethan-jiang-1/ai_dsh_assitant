---
status: 已修
severity: P0
opened: 2026-12-02
---

# BUG-174：「进展与成果」活跃专事总览待拍板输入框因 key 不匹配每次按键清空输入，提交仅发出最后一个残字符

> 严重级别：P0（主入口决策输入框完全不可用且静默发送截断的错误用户决策指令）｜发现：2026-12-02（RE-03 探索式测试 E4 隔离真 WebUI + Chrome CDP 拦截实测确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
在客厅「进展与成果 → 活跃专事总览」中，用户直接在待拍板输入框（「直接写下你的决定，留空按默认方案」）逐字键入决策意见时，每敲一个字符输入框立即被清空回空串；若用户继续点击「回复」，前端会直接把**最后一个单字**（如把 `"批准A档"` 截成 `"档"`、把 `"不同意"` 截成 `"意"`）当作正式主人决策发送进专事会话。

## 现象与现场证据

运行 `node runtime/tmp/explore/e4-webui-cdp/live-e4-probe-board-input.mjs`（隔离真实 `dsh web` + 无头 Chrome CDP + 拦截 `POST /api/cabinet.matter` 请求体，截图 `runtime/tmp/explore/e4-webui-cdp/shots-v4/01-progress-pending-items.png`），向 `dsha-board-pending-input-pi-1` 逐字输入 `"批准A档"` 并点击 `dsha-board-pending-send-pi-1`：

```json
{
  "found": true,
  "intendedInput": "批准A档",
  "keystrokeHistory": [
    { "typedChar": "批", "before": "", "afterReactRerender": "" },
    { "typedChar": "准", "before": "", "afterReactRerender": "" },
    { "typedChar": "A",  "before": "", "afterReactRerender": "" },
    { "typedChar": "档", "before": "", "afterReactRerender": "" }
  ],
  "submittedPayload": {
    "action": "answer-pending",
    "matterId": "matter-board-input-test",
    "itemId": "pi-1",
    "answer": "档"
  }
}
```

## 根因（读码确认）

1. [session-views.ts:98-102, 136-141](../../packages/dsh-smart-assistant/src/client/session-views.ts#L136-L141)：写入与提交 `pendingAnswers` 均使用复合键 `` `${m.matterId}:${itemId}` ``；
2. [cards.ts:195](../../packages/dsh-smart-assistant/src/client/chrome/cards.ts#L195)（`renderPendingItemsBlock`）：受控 `<input>` 却按裸键读取 `value: answers[item.id] ?? ''`（无 `${matter.matterId}:` 前缀），永远取到 `undefined`，导致每次 React 重渲染强行把输入框重置为 `''`；最后一次按键时 `onChange` 仅把单个最新字符写入 `pendingAnswers["${matterId}:${itemId}"]`，点击「回复」即把该残字符发出。

## 复现

1. 准备一个带 `pendingItems`（如含 `## 待拍板` 草稿交付物）的活跃专事，打开客厅 → 「进展与成果」。
2. 在「活跃专事总览」中任意待拍板行的输入框内逐字输入 `"批准A档"`。
3. 观察输入框每敲一字立刻变空；点击「回复」，抓包 `POST /api/cabinet.matter` 仅发出 `"answer": "档"`。

## 修复方案（选定）

- **方案 A（推荐：统一 `renderPendingItemsBlock` 接口 + 提交后清空）**：在 [cards.ts:195](../../packages/dsh-smart-assistant/src/client/chrome/cards.ts#L195) 兼容 `answers[\`${matter.matterId}:${item.id}\`] ?? answers[item.id] ?? ''`（或将 `answers` 改为按单专事传入 `getAnswer: (itemId) => string`），并在 `submitPending` 成功后清空对应草稿键，彻底解耦 `matter-cards.ts` 与 `session-views.ts` 的键格式约定。代价：极小且需补齐 `tests/client/` 受控输入回归测试。
- **方案 B（仅在 `session-views.ts:137` 投影单专事 map）**：在调用 `renderPendingItemsBlock` 时只传入当前专事 `m` 的 `{ [item.id]: pendingAnswers[\`${m.matterId}:${item.id}\`] ?? '' }` 映射。优点：2 行局部改动，不触碰 `cards.ts`。

## 修好定义

1. 受控输入的 `value` 与 `onChange` 使用同一个复合键 `${matterId}:${itemId}`。
2. 用户在进展板输入的多字答案在下一次重渲染后仍保留，提交时发出完整文本而不是最后一字。
3. 测试：客户端 spec 用原生 value setter 写入后触发重渲染，断言值仍在。

## 验收证据

- 代码：`chrome/cards.ts` 的 `renderPendingItemsBlock` 读取 `answers[`${matter.matterId}:${item.id}`]`，与写入/提交同键。
- 单测：`tests/client/companion-and-provenance.spec.ts` 的 BUG-174 用例。
