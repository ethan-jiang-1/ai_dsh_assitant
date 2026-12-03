---
status: 已修
severity: P2
opened: 2026-12-03
---

# BUG-203：`CabinetMemoryView` 与 `CabinetProgressView` 切换会话 `sessionId` 时未清空错误/提示状态，跨席串显报错

> 严重级别：P2（切换会话后伴随页签残留错误席位提示）｜发现：2026-12-03（Charter c4 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`session-views.ts`](../../../packages/dsh-smart-assistant/src/client/session-views.ts#L74-L75)（`createProgressView` 的 `err` / `pendingAnswers`）与第 [`189`](../../../packages/dsh-smart-assistant/src/client/session-views.ts#L189) 行（`createMemoryView` 的 `notice`）把局部交互提示保存在复用组件实例的 `useState` 中。当用户在原生 `conversation.view` 槽位里从触发过报错的会话切换至另一位幕僚/专事会话时，槽位组件不会重新挂载，`err` 与 `notice` 跨会话继续显示。

## 现象与现场证据

2026-12-03 实跑 `runtime/tmp/explore-c4/c4-repro-2.spec.ts`（`Repro 11`）：

```sh
pnpm exec vitest run --config runtime/tmp/explore-c4/vitest.config.ts runtime/tmp/explore-c4/c4-repro-2.spec.ts
```

在 `session-chief-1` 触发一次失败的冲突处理展示 `[data-testid="dsha-view-memory-notice"]`（`conflict failed on chief`）后，直接重渲染切换至 `sessionId: 'session-finance-1'`，`conflict failed on chief` 仍然挂在 Finance 专席的「TA 记得的」页签顶部。

## 根因（读码确认）

[`session-views.ts`](../../../packages/dsh-smart-assistant/src/client/session-views.ts#L74-L81) 与 [`189-200`](../../../packages/dsh-smart-assistant/src/client/session-views.ts#L189-L200) 的 `useEffect` 仅重新拉取文件或刷新状态，未随 `[sessionId]` 清零 `err` / `notice`。

## 复现

1. 在主会话「TA 记得的」或「进展与成果」页签触发一次接口报错（例如冲突提交返回 500）。
2. 不关闭右栏直接切换到另一幕僚或专事会话，观察前一个会话的红框错误提示仍停留在当前会话页签中。

## 修复方案（候选，未选定）

- **方案 A（在 `useEffect(..., [sessionId])` 中重置 `setErr(undefined)` / `setNotice(undefined)`）**：
  - **代价**：两行改动，保留其余已缓存面板状态。
- **方案 B（外层按 `key: sessionId ?? 'none'` 渲染内部子组件）**：
  - **代价**：切换会话时一次性重置所有瞬态状态（含旧 `files` 闪烁、报错、提示与局部输入），语义最干净。

## 修好定义

1. 在会话 A 触发错误或成功提示后切至会话 B，伴随面板不再显示 A 残留横幅；
2. 同会话操作反馈与文件拉取保持正常。

## 验收证据

- [session-views.ts](../../../packages/dsh-smart-assistant/src/client/session-views.ts): 在 `createProgressView` `[sessionId]` 效应清 `err` 并为 `createMemoryView` 增加 `[sessionId]` 清 `notice` 效应。
- [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts): 新增会话切换清理报错横幅测试。
