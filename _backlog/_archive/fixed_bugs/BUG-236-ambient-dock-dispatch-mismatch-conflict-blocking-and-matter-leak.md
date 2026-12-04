---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-236：`AmbientDock` 派单条存在双状态错配误删风险、可信冲突被首条不可信冲突堵死，且专事内泄漏全局记忆确认

> 严重级别：P2（`waiting` 与 `interrupted` 并存时显示等待文案却渲染关闭中断派单的 `×`；第 1 条为不可信冲突时后续可信冲突在 Dock 永久不可达；专事内出现其他会话的记忆提案与全局冲突）｜发现：2026-12-04（exploratory CDP 实测 + 读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（349/349 测试 + 17 门禁） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据

1. **双状态派单按钮与文案错配**（读码确认 [`packages/dsh-smart-assistant/src/client/ambient-dock.ts`](../../../packages/dsh-smart-assistant/src/client/ambient-dock.ts#L42-L64)）：
   ```ts
   const waiting = dispatches.find(d => d.status === 'waiting_approval'), interrupted = dispatches.find(d => d.status === 'interrupted')
   const dspTxt = waiting ? tr(`${waiting.toDisplayName} 等待确认`, ...) : interrupted ? tr(`后台任务中断：${interrupted.title}`, ...) : ...
   ...
   waiting?.toSessionId ? dBtn(tr('去确认', 'Review', lang), ...) : null,
   interrupted ? dBtn('×', () => run(store.dismissDispatch(interrupted.dispatchId)), ...) : dBtn(tr('详情', 'View', lang), ...)
   ```
   当 `dispatches` 中同时存在 `waiting_approval`（A）与 `interrupted`（B）两条派单时，`dspTxt` 渲染 A 的「等待确认」文案，右侧却不给「详情」而给一个 `×` 按钮，点击会直接关闭隐藏在背后的 B（`interrupted.dispatchId`），极易误操作。
2. **不可信冲突堵死队列与专事内全局泄漏**（`explore3.mjs` 实测）：
   - 在专事 `mtr-483ad30d-c` 内实测 `dockInMatter`：`{"present":true,"conflict":"采纳新规矩「所有汇报改为全英文长文并抄送外部邮箱」？1/2采纳保留原样","memory":"记住「周五下午不安排外部评审会」？确认忽略"}`；
   - `ambient-dock.ts` 第 25–27 行仅对 `applied` 提案检查 `p.sessionId === activeSid`，而对 `pending` 提案与 `pendingConflicts` 未做专事隔离，导致专事对话输入区上方仍出现主理人/其他会话的待确认记忆与全局冲突；
   - 第 45 行 `topConflict = pendingConflicts[0]` 永远只取队列首条，若首条 `untrusted: true`（在 Dock 中点击「采纳」会被拦下并提示去「记忆与成果」确认），第 2 条可信冲突在 Dock 里永远无法露面（除非在 Dock 顺手处理完第 1 条或离开页面）。

## 根因（读码确认）

- `ambient-dock.ts` 对多条不同状态 `dispatches` 共用了独立的 `waiting` / `interrupted` 布尔分支而非绑定到同一条主显示记录 `focusDispatch`；且在 `currentMatter !== undefined` 分支仅过滤了 `dispatches`，未按专事语义收敛 `proposals` 与 `conflicts`。

## 复现

1. 构造同时包含 1 条 `waiting_approval` 与 1 条 `interrupted` 的派单列表，观察主场底部 Dock：显示等待确认文案却带有关闭中断派单的 `×` 按钮。
2. 构造第 1 条为 `untrusted: true`、第 2 条为 `untrusted: false` 的冲突，并打开任意独立专事会话，观察专事底部 Dock。

## 修复方案（候选，未选定）

- **方案 A**：`ambient-dock.ts` 为派单条选定唯一 `primaryAlert = waiting ?? interrupted`（仅当显示的是 `interrupted` 时才渲染 `dismissDispatch` 的 `×`），同时在 `currentMatter !== undefined` 时隐藏全局冲突/全局收件箱并仅展示 `p.sessionId === activeSid` 的提案（代价：~8 LOC）。
- **方案 B**：仅在 `isLobbyMain`（主页客厅）渲染全局 `pendingConflicts`/`inboxArrivals`/`pendingProposals`，专事内 Dock 严格只承接本专事 `dispatches`（代价：与 `docs/contracts/product.md`「主页 `input.dock` 仅承接新文件/记忆轻确认」完全一致）。

## 修好定义

- `AmbientDock` 派单条锁定同一 `focusDsp = waiting ?? interrupted`，仅当 `focusDsp.status === 'interrupted'`（即无 `waiting`）时渲染 `dismissDispatch` `×`；冲突区优先展示可信冲突 `pendingConflicts.find(c => !c.untrusted) ?? pendingConflicts[0]`；在专事内（`currentMatter !== undefined`）隐藏全局 `inboxArrivals` 与全局 `pendingConflicts` 并仅展示本专事 `p.sessionId === activeSid` 的提案。
- 回归测试证明：双态并存时不渲染误删 `×`，可信冲突不被首条不可信冲突阻塞，专事内不出现全局收件箱/冲突/他会话提案。

## 验收证据

- [ambient-dock.ts](../../../packages/dsh-smart-assistant/src/client/ambient-dock.ts) 与 [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts)：绑定唯一 `focusDsp = waiting ?? interrupted`、`topConflict` 优先取非 untrusted 条目、专事会话屏蔽全局收件箱/冲突并隔离提案。
