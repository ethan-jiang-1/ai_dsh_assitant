---
status: 已修
severity: P1
opened: 2026-12-03
---

# BUG-184：专事归档后子代理异步收尾仍会覆盖 `interrupted` 派单状态并唤醒已归档专事会话

> 严重级别：P1（状态机违约 / 向已归档隔离会话注入幽灵唤醒）｜发现：2026-12-03（Charter c2 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1011-L1066) 的 `settleAsyncDispatch` 仅在派单为 `'done'` 或 `'error'` 时提前退出，漏掉了 `'interrupted'` 状态；而 `interruptOpenDispatchesForMatter`（`2059-2069` 行）把在途派单标为 `'interrupted'` 时又未清理内存中的活跃映射。当 `closeAndArchiveMatter` 归档专事会话并中止子代理后，子代理 `activation.result` 随后 settle 会把已中断派单改写成 `'error'` 并向已归档的专事根会话发送 `派单回传` `followup()` 唤醒。

## 现象与现场证据

2026-12-03 实跑 `runtime/tmp/explore-c2/repro-batch1.ts`（`TEST 3`）：

```sh
TSX_TSCONFIG_PATH=tsconfig.tsx.json node --import tsx/esm runtime/tmp/explore-c2/repro-batch1.ts
```

实际输出：

```text
=== TEST 3: settleAsyncDispatch overwrites interrupted dispatch and wakes archived matter session ===
Dispatched: dsp-46b8f20c-15f
Dispatch status right after closeAndArchiveMatter: interrupted
Dispatch status after late activation.result: error
Followups sent to archived matter session after archive: 1
Woke archived session: {
  sid: 'sess-2',
  msg: {
    content: [ [Object] ],
    source: {
      kind: '派单回传',
      form: 'notice',
      summary: '后台幕僚完成 1 项任务: Check news',
      dispatchIds: [Array]
    },
    ...
  }
}
```

## 根因（读码确认）

1. [`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L1013) 的 `settleAsyncDispatch` 守卫仅检查 `existing === undefined || existing.status === 'done' || existing.status === 'error'`，未守卫 `existing.status === 'interrupted'`。
2. `interruptOpenDispatchesForMatter`（`2059-2069` 行）将对应 `dispatch` 更新为 `'interrupted'` 后，没有同步从 `subagentActivationDispatchIds`、`asyncDispatchIds`、`activeDispatchBySession` 和待发合并队列中移除该派单。
3. 于是归档专事（`closeAndArchiveMatter` → `archiveSession` 中止子代理）后，`activation.result.then(...)` 或 `handleAsyncTurnEnd` 仍照常触发 `settleAsyncDispatch`，既篡改持久化 `dispatches.json` 状态又唤醒已归档的专事会话。

## 复现

1. 打开独立专事并在该专事会话内发起异步 `cabinet_ask`（`wait: false`）。
2. 在子代理结束前调用 `closeAndArchiveMatter(matterId)`，确认派单记录变为 `status: 'interrupted'`。
3. 待子代理 `activation.result` 随后完成或中止结算时，观察派单被覆写为 `error`，且已归档的专事会话收到一条 `kind: '派单回传'` 的 `followup` 消息。

## 修复方案（候选，未选定）

- **方案 A（`settleAsyncDispatch` 守卫 `'interrupted'` + `interruptOpenDispatchesForMatter` 清理内存队列 + `flushSettlements` 跳过已归档专事）**：
  - 在 `settleAsyncDispatch` 入口把 `'interrupted'` 与 `'done'` / `'error'` 一并视为终态直接返回；
  - 在 `interruptOpenDispatchesForMatter` 清理对应 `asyncDispatchIds`、`subagentActivationDispatchIds`、`activeDispatchBySession` 与未刷新 `pendingSettlements`；
  - 在 `flushSettlements` 再次核验目标 `matter` 尚未 `archived`。
  - **代价**：三点纵深防守，彻底杜绝幽灵唤醒与内存集合残留。
- **方案 B（仅在 `settleAsyncDispatch` 入口增加 `existing.status === 'interrupted'` 早退）**：
  - **代价**：实现最简，但内存里的 `pendingSettlements` 中若归档前已有同批排队消息仍可能触发唤醒，且集合键需等到进程重启才清除。

## 修好定义

1. 专事归档后子代理异步收尾不覆盖 `interrupted` 状态，也不向已归档专事或主会话发出唤醒与合并定时触发；
2. 活跃专事正常异步派生收尾与合并通知不受影响。

## 验收证据

- [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts): 在 `interruptOpenDispatchesForMatter` 清除相关跟踪集合/定时器，在 `settleAsyncDispatch` 与 `flushSettlements` 守卫 `interrupted` 与 `archived`。
- [cabinet-host-and-roster.spec.ts](../../../tests/host/cabinet-host-and-roster.spec.ts): 新增 BUG-184 归档专事子代理晚到收尾静默拦截用例。
