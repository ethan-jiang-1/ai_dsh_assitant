---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-237：「记住这条」（`pinMemory`）失败时静默吞掉异常，纯工具调用或后端报错后零提示复位

> 严重级别：P2（用户点击助理回复下方「记住这条」遇到 404/网络错误时没有任何错误反馈，按钮只从「摘录中…」静默变回「记住这条」）｜发现：2026-12-04（读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（349/349 测试 + 17 门禁） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据

1. 检查 [`packages/dsh-smart-assistant/src/client/assistant-actions.ts`](../../../packages/dsh-smart-assistant/src/client/assistant-actions.ts#L17-L24)：
   ```ts
   const onPin = (): void => {
     if (status !== 'idle') return
     setStatus('busy')
     void store.pinMemory(activeSid, messageId).then(
       () => { setStatus('pinned'); showCabinetToast(tr('已送入记忆确认条', 'Queued for memory confirmation', lang), { tone: 'success' }) },
       () => setStatus('idle'),
     )
   }
   ```
2. 当 `store.pinMemory` 抛出错误时（例如：该轮回复仅含工具调用或仅含 Markdown 标点/代码块，[`cabinet-routes.ts`](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L1155-L1160) 清洗后 `cleaned === ''` 返回 `404 No assistant reply text found to pin.`；或者会话尚未加载到 `ctx.agents.list()` 返回 404 / 网络异常），Promise rejection 回调只执行 `() => setStatus('idle')`，既不调用 `showCabinetToast` 提示原因，也不记录 `store.setError`。

## 根因（读码确认）

- `createAssistantPinAction` 的 `onPin` 拒绝分支遗漏错误提示（`showCabinetToast(fmtErr(err, lang), { tone: 'warning' })`）。

## 复现

1. 在主页或专事中出现仅包含代码块/工具调用而清洗后无正文的助理回复（或断网状态下点击任意回复下的「记住这条」）。
2. 点击「记住这条」按钮。
3. 后端返回 404（或请求失败），界面无任何 Toast 或报错提示，按钮静默回到未点击状态。

## 修复方案（候选，未选定）

- **方案 A**：在 `assistant-actions.ts` 的 rejection 分支调用 `showCabinetToast(fmtErr(err, lang), { tone: 'warning' })`（若为 404 无可摘录正文可给出清晰中文提示「当前回复没有可摘录的文本要点」）（代价：~3 LOC）。
- **方案 B**：同时在 `cabinet-routes.ts` `handlePinMemory` 中对工具/代码块回复兜底摘要或允许提取代码/标题文本（代价：可能摘录噪音文本，方案 A 的失败反馈仍不可或缺）。

## 修好定义

- `createAssistantPinAction` 在 `store.pinMemory` 失败分支调用 `showCabinetToast(..., { tone: 'warning' })`（对 404 无可摘录正文给出「当前回复没有可摘录的正文要点」提示，其余走 `fmtErr`）。
- 回归测试证明：`pinMemory` 返回 404 或网络错误时显式弹出警告 Toast 并恢复按钮可点。

## 验收证据

- [assistant-actions.ts](../../../packages/dsh-smart-assistant/src/client/assistant-actions.ts) 与 [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts)：`pinMemory` 拒绝时区分 404 正文为空与其他错误并通过 `showCabinetToast` 显式提示。
