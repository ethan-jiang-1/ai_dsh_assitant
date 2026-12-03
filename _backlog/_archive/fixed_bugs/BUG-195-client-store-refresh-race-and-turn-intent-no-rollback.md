---
status: 已修
severity: P1
opened: 2026-12-03
---

# BUG-195：`CabinetClientStore.refresh()` 与 `setTurnIntent()` 缺少序列号防乱序与失败回滚，轮询覆盖新变更且切换失败卡在假状态

> 严重级别：P1（客户端状态回退覆盖与假成功反馈）｜发现：2026-12-03（Charter c4 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`api.ts`](../../../packages/dsh-smart-assistant/src/client/api.ts#L47-L54) 的 `CabinetClientStore.refresh` 没有单调请求序列号或变更纪元（`mutationEpoch`），当背景轮询（如 `ambient-dock.ts` 2s/6s 定时刷新）比用户交互（`toggleRoutine` / `setTurnIntent` / `createMatter` / `closeMatter`）更晚返回时，旧快照会直接覆盖刚提交的最新状态；同时 [`api.ts`](../../../packages/dsh-smart-assistant/src/client/api.ts#L126-L137) 的 `setTurnIntent` 先发布乐观更新却无 `try/catch` 回滚，且 [`composer-controls.ts`](../../../packages/dsh-smart-assistant/src/client/composer-controls.ts#L49-L54) 用 `.catch(() => {})` 吞掉了异常，导致服务端返回 500 后 UI 与 store 永久停留在假已切换状态且零错误提示。

## 现象与现场证据

2026-12-03 实跑 `runtime/tmp/explore-c4/c4-repro.spec.ts`（`Repro 2` 与 `Repro 4`）：

```sh
pnpm exec vitest run --config runtime/tmp/explore-c4/vitest.config.ts runtime/tmp/explore-c4/c4-repro.spec.ts
```

实际输出：`✓ runtime/tmp/explore-c4/c4-repro.spec.ts (7 tests) 40ms`——其中 `Repro 2` 验证慢速 `refresh(true)` 晚于 `toggleRoutine('r1', false)` 返回后将 `routines[0].enabled` 倒回 `true`；`Repro 4` 验证 `POST api/cabinet.turn-intent` 返回 HTTP 500 后，`data-depth` 与 `store.getSnapshot().turnIntentBySession` 仍停在 `'deep'` 且界面无任何错误提示。

## 根因（读码确认）

1. [`api.ts`](../../../packages/dsh-smart-assistant/src/client/api.ts#L47-L54) 的 `refresh` 直接 `this.publish({ ...data })`，不校验在 `fetchFn('api/cabinet.state')` 飞跃期间是否已有更新的变更请求完成或启动；且静默刷新失败被吞（非静默错误也可能被后续静默轮询悄悄清掉或覆盖）。
2. [`api.ts`](../../../packages/dsh-smart-assistant/src/client/api.ts#L133-L136) 的 `setTurnIntent` 在 `callJson` 之前调用 `this.publish(...)` 乐观写入，失败时直接抛异常而未回滚 `turnIntentBySession`，且成功后展开的仍是请求前捕获的旧 `prevMap`。
3. [`composer-controls.ts`](../../../packages/dsh-smart-assistant/src/client/composer-controls.ts#L49-L54) 末尾挂着 `.catch(() => {})`，吞掉 `setTurnIntent` 拒绝使失败完全静默。

## 复现

1. 在 `CabinetClientStore` 发起一次慢速 `refresh(true)`，在其返回前执行 `await store.toggleRoutine('r1', false)`，随后让慢速 `refresh` resolve → `routines[0].enabled` 被旧快照覆回 `true`。
2. 挂载 `CabinetComposerControls`，让 `POST api/cabinet.turn-intent` 返回 HTTP 500，点击 `[data-testid="dsha-input-depth-deep"]` → `data-depth` 维持 `'deep'` 且无 Toast 报错。

## 修复方案（候选，未选定）

- **方案 A（在 `CabinetClientStore` 引入单调 `mutationEpoch` / `refreshSeq` + `setTurnIntent` 回滚与 Toast 提示）**：
  - 所有写操作递增 `mutationEpoch`，`refresh()` 在请求前捕获 `(epoch, ++refreshSeq)`，若返回时 `epoch` 或 `refreshSeq` 已变化则丢弃过时快照；
  - `setTurnIntent` 捕获拒绝并恢复之前的快照条目（或基于当前最新 `this.snapshot.turnIntentBySession` 回退），并在 `composer-controls.ts` 的 `catch` 中通过 `showCabinetToast` 提示失败。
  - **代价**：局部改动小，无需 `AbortController` 配合，兼容测试中的简单 `FetchLike` stub。
- **方案 B（将所有读刷新与写操作串行队列化，或对在途 `refresh` 使用 `AbortController`）**：
  - **代价**：能从根源消灭并发乱序，但若 `FetchLike` 未实现 `signal` 取消仍需序列号兜底，且串行化可能增加慢网下的交互等待。

## 修好定义

1. 在途旧 `refresh()` 返回时若已有更新 mutation 或更新 refresh，结果丢弃不覆盖最新界面态；
2. `/api/cabinet.turn-intent` 失败时精准回滚当前会话 `turnIntentBySession` 并通过 Toast 提示用户。

## 验收证据

- [api.ts](../../../packages/dsh-smart-assistant/src/client/api.ts) · [composer-controls.ts](../../../packages/dsh-smart-assistant/src/client/composer-controls.ts): 增加 `trackMutation`/`refreshSeq` 与 `setTurnIntent` 错误回滚、Toast 提示。
- [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts): 新增 BUG-195 竞态丢弃与 502 回滚测试。
