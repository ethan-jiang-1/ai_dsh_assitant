---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-219：客厅原生 `userQuestions` 桥接对未挂载专项永久失明，且 `submitNativeQuestions` 吞错并丢失多选/自定义输入

> 严重级别：P1（V5 新上线的「客厅原生问题芯片快批桥」在真实多窗口生命周期下失效，且提交失败静默无反馈）｜发现：2026-12-04（源码审计 + 上游 `vendor/dsh` 契约核对）｜状态：已修（归档）｜审查：agent — `pnpm check`（349/349 测试 + 17 门禁） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据

1. 核对 [`packages/dsh-smart-assistant/src/client/matter-cards.ts`](../../../packages/dsh-smart-assistant/src/client/matter-cards.ts#L24-L42) 的 `useNativePendingQuestions`：
   ```ts
   const sessions = (ctx.get?.('sessions') as ClientContext['sessions']) ?? ctx.sessions
   const face = sessions?.binding?.(sessionId)?.session?.projections?.faceOf?.('userQuestions')
   ```
2. 核对上游 [`vendor/dsh/packages/api/session-controller/src/client/sessions/service.ts`](../../../vendor/dsh/packages/api/session-controller/src/client/sessions/service.ts#L534-L541) 与 [`manager.ts`](../../../vendor/dsh/packages/api/session-controller/src/client/sessions/manager.ts#L97-L101)：
   - `sessions.binding(id)` 明确声明 *“Borrow an already-retained binding without extending its lifetime … returns the live binding, or undefined without a retained generation”*；只有当前正打开或被显式 retain 的会话才存在于 `this.scopes`，用户切回客厅后旧专项的 `mainReference` 立即释放，未打开或已切走的专项 `binding(targetSid)` 恒为 `undefined`。
   - 上游未打开会话的持久投影实际存放在 `sessions.list.getSnapshot().projectionsBySession[sessionId]?.values?.userQuestions`。
3. 核对 [`matter-cards.ts`](../../../packages/dsh-smart-assistant/src/client/matter-cards.ts#L105-L143) 的提交流程与上游 [`ui-user-questions/src/client/index.ts`](../../../vendor/dsh/packages/client/ui-user-questions/src/client/index.ts#L290-L296) / [`user-questions/src/index.ts`](../../../vendor/dsh/packages/interaction/user-questions/src/index.ts#L165-L185)：
   - `remote.userQuestions.answer(...)` 返回 `RemoteResult`（`{ ok: false, error }` 并不 reject），但 `submitNativeQuestions` 未校验 `res.ok === false`，且外层 `runPending` 使用 `.catch(() => {})` 吞掉全部异常，报错时既无 Toast 也无卡片错误态；
   - `nativeUqBlock` 未处理 `q.multiSelect === true`（点选第二项覆盖前项而非多选集合），对无预设选项（`!q.options?.length`）的问题不渲染输入框却仍提交 `selected: []`。

## 根因（读码确认）

- `useNativePendingQuestions` 误用仅针对「已 retain 会话」的 `sessions.binding(targetSid)` 订阅 `userQuestions` 投影，导致客厅里任何未展开或后台切回的专项卡片都拿不到原生待拍板问题；
- `submitNativeQuestions` 未按 DSH `RemoteResult` 契约解包 `{ ok, error }`，且单选字典与无选项空分支无法承接 `AskUserQuestionItem` 的多选和自定义回答协议。

## 复现

1. 在客厅发送需要开专项的任务，使后台新建专项会话内触发带定时/续期（`continued`）的 `ask_user_question`（该专项尚未在 `mainView` 打开，或打开后已切回客厅）。
2. 在客厅查看对应 `TurnMatterCardItem`（`dsha-turn-matter-*`）：预期出现原生芯片拍板区 `dsha-uq-block`，实际因 `sessions.binding(targetSid) === undefined` 导致 `nativeUqBlock` 完全不出现。
3. 即使借助其他 retain 手段展示出 `nativeUqBlock`，若问题包含 `multiSelect: true` 或无 `options`，芯片无法多选/填写，且 `remote.userQuestions.answer` 返回 `{ ok: false }` 时界面毫无提示。

## 修复方案（候选，未选定）

- **方案 A**：在 `useNativePendingQuestions` 优先读取 `sessions.binding(sid)`，未 retain 时退回订阅 `sessions.list` 的 `projectionsBySession[sid]?.values?.userQuestions`（并在进入提交前按需校验/提示 `open` vs `continued` 态）；同步解包 `RemoteResult` 报错并接 Toast，补齐多选 toggle 与自由文本输入（代价：客户端新增 ~25 LOC，需核对 Gate 7b 3,000 LOC 预算）。
- **方案 B**：在 `/api/cabinet.state` 或专项状态同步中由 Host 统一透出未关闭专项的 `ask_user_question` 摘要与待答问题，客厅卡片只做轻预览并保留一键跳入原生问题面板（代价：前后端需新增投影字段，但彻底避开客户端 `binding` retain 生命周期差异）。

## 修好定义

- `useNativePendingQuestions` 同时订阅 `sessions.binding(sid)` 与 `sessions.list.getSnapshot().projectionsBySession[sid]?.values?.userQuestions`，未挂载/已切走的专项也能实时拿到原生待拍板问题。
- `submitNativeQuestions` 解包 `RemoteResult`（`ok === false` 抛错并用 `showCabinetToast` 提示；`open` 态 `value === false` 跳入专项作答），支持 `multiSelect: true` 多选芯片集合与自由文本自定义输入。
- 回归测试覆盖未 retain 的 `projectionsBySession` 订阅、`multiSelect`、自定义输入与 `{ ok: false }` 报错提示。

## 验收证据

- [matter-cards.ts](../../../packages/dsh-smart-assistant/src/client/matter-cards.ts)、[contracts.ts](../../../packages/dsh-smart-assistant/src/client/chrome/contracts.ts) 与 [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts)：`useNativePendingQuestions` 同步订阅 `sessions.list` `projectionsBySession`；`submitNativeQuestions` 解包 `RemoteResult`、`multiSelect` 与自由输入并经 `showCabinetToast` 显式提示错误。
