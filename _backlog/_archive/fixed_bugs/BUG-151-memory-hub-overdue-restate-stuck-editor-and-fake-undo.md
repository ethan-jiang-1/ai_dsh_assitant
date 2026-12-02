---
status: 已修
severity: P1
opened: 2026-12-02
---

# BUG-151：「记忆与成果」到期承诺「改口径」保存后编辑器卡死不关闭，且弹出假「撤销」按钮（点击仅关编辑器不回滚磁盘）

> 严重级别：P1（核心交互假撤销与控件卡死）｜发现：2026-12-02（RE-03 探索式测试 E4 隔离真 WebUI + Chrome CDP 实测确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
在「记忆与成果 → 到期待复审」中点击某条到期承诺的「改口径」并保存后，行内输入框不会关闭，同时底部弹出「已改口径 · 撤销」提示；用户点击「撤销」只会把卡住的输入框关掉，磁盘上的 `shared/commitments.md` 完全没有回滚。

## 现象与现场证据

使用隔离 `ASSISTANT_DSH_HOME` 启动真实 `dsh web --port 0 --no-open` 并经无头 Chrome CDP 运行 `node runtime/tmp/explore/e4-webui-cdp/live-e4-walk.mjs`（Probe F2）实测 DOM 与磁盘双端对账输出：

```json
{
  "editorOpened": true,
  "usedSaveBtn": false,
  "editorStillOpenAfterSave": true,
  "toastText": "已改口径 · 撤销",
  "hasFakeUndoButton": true,
  "diskUpdatedAfterSave": true,
  "diskStillMutatedAfterClickingUndo": true,
  "editorClosedByClickingUndo": true
}
```

## 根因（读码确认）

- [memory-hub-panel.ts:36-40](../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts#L36-L40)：辅助函数 `run(work: Promise<unknown>, okMsg: string, undo?: () => void)` 的第 3 个参数是绑定到 Toast「撤销」按钮的**回滚回调**；
- [memory-hub-panel.ts:188](../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts#L188)：`NInlineEditor` 的 `onSave` 写成 `run(store.commitmentsOp({ action: 'edit', id: entry.id, text: draft.text }), tr('已改口径', 'Restated', lang), () => setRestating(undefined))`，误把「保存成功后关闭编辑器」的回调传进了第 3 个 `undo` 参数位，导致保存完成时不关编辑器、反而在点击「撤销」时只关闭了编辑器而未回滚磁盘。

## 复现

1. 在 `<cabinetHome>/shared/commitments.md` 中存在一条已到期未结承诺（如 `due=2026-11-20T00:00:00.000Z`），打开 WebUI → 「记忆与成果」。
2. 在「到期待复审」区点击「改口径」，修改文本并按回车保存。
3. 观察：（a）行内编辑器未关闭；（b）出现「已改口径 · 撤销」提示；（c）点击「撤销」后编辑器关闭，但磁盘 `shared/commitments.md` 仍保留修改后的新文本，并未回滚。

## 修复方案（选定）

- **方案 A（推荐）（选定）**：将 `store.commitmentsOp(...).then(() => setRestating(undefined))` 链式传入 `run` 以确保保存即关闭编辑器，并把真正的回滚回调 `() => { void run(store.commitmentsOp({ action: 'edit', id: entry.id, text: entry.text }), tr('已撤销改口径', 'Reverted', lang)) }` 作为第 3 参数（与第 41–44 行 `saveWithUndo` 对齐）。代价：极小（约 3 行），且兑现真实一键撤销。
- **方案 B（未选，理由见下）**：仅在 `work` 后链式 `.then(() => setRestating(undefined))` 并省略第 3 参数，不在改口径提示里展示「撤销」按钮。代价：最简但缺少一键撤销便利。

## 修好定义

1. 在「到期待复审」里「改口径」保存成功后，行内编辑器立即关闭。
2. 提示里的「撤销」是真正的回滚：点击后再次调用 `commitmentsOp({action:'edit', id, text: 原文})`，磁盘回到改前文本，而不是只关编辑器。
3. 测试：客户端 spec 打开编辑器 → 回车保存 → 断言编辑器关闭且产生一次 edit；点击 Toast 撤销 → 断言产生第二次 edit 调用。

## 验收证据

- 代码：`onSave` 改为 `store.commitmentsOp(...).then(() => setRestating(undefined))`，保存即关闭编辑器；第三参数改为真正的回滚 `run(commitmentsOp({action:'edit', id, text: entry.text}), '已撤销改口径')`。
- 单测：`tests/client/companion-and-provenance.spec.ts` 打开「改口径」→ 回车保存 → 断言编辑器消失且产生一次 `edit`；点击 Toast「撤销」→ 断言产生第二次 `edit`（修前点击撤销零磁盘调用）。
