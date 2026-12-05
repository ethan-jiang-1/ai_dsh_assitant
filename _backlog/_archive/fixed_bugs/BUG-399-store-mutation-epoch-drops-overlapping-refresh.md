---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-399：`CabinetClientStore.trackMutation` 与 `mutationEpoch` 会静默丢弃并发 `refresh()` 响应，导致面板永久陈旧或 `loading` 卡死

> 严重级别：P1（常规后台写入如 `markMatterSeen` / `setTurnIntent` 与 `refresh()` 重叠时，直接吞掉最新全量快照且不重试，界面弹出成功提示却停留在旧数据）｜发现：2026-12-05（读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm cdp:journeys`（8/8） + `pnpm walk:dirty`（全绿） + live CDP 实机探针全绿｜去向：none
> 可关闭：是

## 现象与现场证据
- 当用户点击未读事项（自动触发 `store.markMatterSeen()`）或切换输入栏 `快答/深想`（触发 `store.setTurnIntent()`）的同时，若正好有一次 `store.refresh()` 在途（例如切进「我的幕僚 / 记忆与成果 / 流程规则」的一次性挂载刷新，或 `mutateSeat` / `resolveConflict` / `saveFile` 尾部调用的 `await this.refresh()`），该次 `refresh()` 的响应会被直接丢弃且无补拉。
- 在非轮询面板上（见 BUG-398），页面会永久停在改动前的旧状态，甚至已弹出「席位已保存」等成功 Toast 却看不到新数据；若被丢弃的是 `silent = false` 的刷新，由于 line 58 已将 `loading` 置为 `true` 而 line 61 直接 `return`，`snapshot.loading` 会残留为 `true`。

## 根因（读码确认）
- [`packages/dsh-smart-assistant/src/client/api.ts`](../../../packages/dsh-smart-assistant/src/client/api.ts) 第 54–65 行：
  - `trackMutation` 在进入和 `finally` 各执行一次 `this.mutationEpoch += 1`。
  - `refresh(silent)` 在请求前记录 `epoch = this.mutationEpoch`，并在 `silent === false` 时发布 `loading: true`；请求返回后第 61 行判断 `if (epoch !== this.mutationEpoch || seq !== this.refreshSeq) return`，既不重置 `loading: false`，也不安排后续补刷。
- 而第 69、81、103、120、121 行中，`mutateSeat`、`deskOp`、`resolveConflict`、`saveFile` 等变更都在 `trackMutation` 内部 `await this.refresh()`；与此同时 [`packages/dsh-smart-assistant/src/client/action-board.ts`](../../../packages/dsh-smart-assistant/src/client/action-board.ts) 第 80 行与 `ambient-dock.ts` 第 37 行会自动并发发出 `store.markMatterSeen()`（同样调用 `trackMutation`，且只局部更新 `matters` 不做全量 `refresh`）。任何一次并发 `markMatterSeen` 进入或结束都会改写全局 `mutationEpoch`，直接击毙在途的全量 `refresh()`。

## 复现
1. 在左侧 Action Board 点击一条带未读标记的事项（触发 `markMatterSeen`），紧接着在网络返回前点击左下角「幕僚」（挂载触发 `store.refresh()`，记下当时的 `mutationEpoch`）。
2. `markMatterSeen` 先完成并在 `finally` 自增 `mutationEpoch`，随后 `api/cabinet.state` 返回并因 `epoch !== this.mutationEpoch` 被第 61 行直接丢弃。
3. 观察：`CabinetClientStore` 未应用最新服务端快照，且 `snapshot.loading` 停留在 `true`；在并发执行席位修改/冲突裁决与 `setTurnIntent` 时亦同。

## 修复方案（候选，未选定）
- 方案 A（丢弃时自动合并补刷 + 总是复位 `loading`）：将 `mutationEpoch` 的静默早退改为记录脏标记，在无更新 `refreshSeq` 在途时自动调度一次 `refresh(true)` 补拉，并确保没有活跃非静默刷新时复位 `loading: false`。代价：改动集中在 `api.ts` 约 10 行，极端并发下会多一次轻量 GET。
- 方案 B（按数据分片细粒度防乱序，而非全局 `mutationEpoch` 整包丢弃）：仅为乐观更新字段（`turnIntentBySession`、`matters`）维护独立写入序号，整包 `refresh()` 仅跳过早于该分片写入的局部覆盖，不丢弃整个快照。代价：零额外请求且无无关字段闪烁，但 `api.ts` 状态合并逻辑略增复杂。

## 修好定义

- CabinetClientStore 使用 activeMutations 计数与 droppedRefresh 合并标记，并发 refresh() 在活跃写入完成后强制补刷最新状态，异常时同样复位 loading。

## 验收证据

- 收口归档卡片：[261205-bugs-395-424-systemic-remediation.md](../settled_issues/261205-bugs-395-424-systemic-remediation.md)（Slice 2 · Wave 2）
- 关联验证套件：[action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts)
- 验证结果：全仓 `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm cdp:journeys`（8/8）、`pnpm walk:dirty`（4 视口全绿）与 fresh dev 实例实机 CDP 复测全部通过；`pnpm verify-notes-archive` 封条校验通过。
