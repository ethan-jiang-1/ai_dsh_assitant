---
status: 已修
severity: P2
opened: 2027-01-01
source: e2e
classes: [M7]
---

# BUG-1123：幕僚角色行在会话列表就绪前可点：unknown session → 误报「原会话已归档或不存在」且不跳转

> 严重级别：P2｜发现：2027-01-01（e2e）｜状态：已修｜审查：agent — client board 34/34 + live E2E 复验｜去向：none

## 抓法

- 2027-01-01 00:50 用户截图（左栏「幕僚角色」3 行）后，用 headless Chrome 对 dev 实例
  `http://127.0.0.1:3085` 做角色行点击 E2E：`waitFor` 到角色按钮出现即点，3 次（每次新
  Chrome profile）里 2 次弹 toast 且不跳转、1 次成功；等待约 0.8s 再点，3 个席位都成功。

## 最早可拦截层

- 层：L3 client happy-dom —— 现有 `tests/client/action-board-and-native-ux.spec.ts` 的
  `useSessions` 夹具可先返回空 `byId` 再点亮；点角色行断言不出现 unknown-session toast。

## 现象与现场证据

- 立即点击 `[data-testid="dsha-board-role-research"]` 后 400ms：`document.body.innerText` 出现
  `原会话已归档或不存在`（toast），`document.title` 仍是 `[dev:3085] DSH 本地构建`，没有进入
  调研与情报官会话。
- 同流程等约 0.8s 再点：`document.title` 变为 `[dev:3085] 调研与情报官 — DSH 本地构建`，正常。
- 3 次「角色行一出现就点」：attempt 0 toast=true → title 变「私人主理人」；attempt 1 toast=true
  → title 仍无会话；attempt 2 toast=false 成功。时序相关。
- 等 0.8s 后点 secretary / research / finance 都成功进入对应席位会话（title 分别是
  机要秘书 / 调研与情报官 / 财务与数据官）。

## 根因（读码确认 / 假设）

- `openSeatDirectAndClose`（`packages/dsh-smart-assistant/src/client/contract/navigation.ts:91`）
  在 `seat.currentSessionId` 存在时直接 `safeOpenSession` → `ctx.uiWorkspace.openSession(sid)`
  → `sessions.retain` → `SessionManager.resolveTarget`。后者在
  `!this.sessions.has(id) && !this.summaries.some(...)` 时抛
  `sessions.retain: unknown session <id>`（`vendor/dsh/packages/api/session-controller/src/client/sessions/manager.ts:147`）。
- 首屏先到 `cabinet.state`，角色行随即渲染；客户端 `session/list` 的 summaries 还没回来时
  role 按钮就可点 → `retain` 找不到 id → `safeOpenSession` 的 catch → `fmtErr` 映射为
  「原会话已归档或不存在。」toast，不跳转。
- 与席位数据无关：三个 `currentSessionId` 都在 `session/list` 里（65 条），等列表到达后都能打开。

## 复现

1. 刷新 3085 页面。
2. 角色行一出现（title 仍是 `[dev:3085] DSH 本地构建`）立即点任一角色。
3. → toast「原会话已归档或不存在。」且不跳转；等约 1s 再点正常。
4. 3 次立即点击中 2 次失败、1 次成功（时序）。

## 修复方案（候选，未选定）

- 方案 A：`openSeatDirectAndClose` 在 `openSession` 报 unknown session 时回退调用
  `store.openSeatDirect(seat.id)`（host `ensureSeatSession` 会返回同一个 sid）再 `openSession`；
  或把 `openSeatDirect` 作为统一入口。代价：小，需要 client 单测。
- 方案 B：把 session list phase 暴露给 board context，未就绪时禁用 role 行。代价：要改
  `useNativeBoardContext` 契约。
- 方案 C：`safeOpenSession` 对 unknown session 做短暂重试后仍失败才报错。代价：最省事，
  但会把「列表就绪」语义藏在 retry 里。

## 修好定义

- 值域：有 `currentSessionId` 的幕僚角色行，只有在该 id 已进入客户端 `sessionsById` 后才可点；
  列表未就绪时 disabled，不再发起 `openSession`、不再弹 unknown-session toast。就绪后点它照常
  打开该席 1v1。
- 表示：`action-board.tsx` 的 `sessionSummaryReady = directSid == null || sessionsById[directSid] != null`，
  角色按钮 `disabled` + `title` 改成「正在加载会话…」。
- 时序：首屏 `cabinet.state` 先到、`session/list` 后到；列表未就绪窗口内角色行不可点。
- 相反证据：既有 34 个 client board 用例仍绿；新增「loading disabled / loaded 可点」两态用例。
- 升维：`useNativeBoardContext` 只暴露 byId，没有 phase；改契约不值得。客户端入口守卫是能挡住
  该竞态的最小层（vendor 只读，不能改 sessions.retain）。

## 修复落地

- `packages/dsh-smart-assistant/src/client/board/action-board.tsx`：角色行 readiness 守卫。
- `tests/client/action-board-and-native-ux.spec.ts`：loading → disabled 且零 toast；loaded → 可点并打开 `sess-fin`。
- 实测：立即看角色行 `disabled=true`（title 仍 `[dev:3085] DSH 本地构建`）；等列表到后 `disabled=false`，
  点击进「调研与情报官」，无 toast。
