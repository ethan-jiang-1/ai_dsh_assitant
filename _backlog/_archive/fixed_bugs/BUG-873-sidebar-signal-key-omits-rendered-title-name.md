---
status: 已修
severity: P2
opened: 2026-12-22
source: audit
---

# BUG-873：侧栏 leading 的 `useCabinetSignal` 键漏掉它渲染的字段：matter 改名/席位改名后标题与徽章保持旧值

> 严重级别：P2（派生 signal 键不变则 `useCabinetSignal` 的 `Object.is` 判等为 no-op；渲染的 `matter.title`、`seat.displayName` 不在键里）｜发现：2026-12-22（Round-5 对抗审计）｜状态：已修 ｜ 审查：agent — tests/client/round5-s7-client-attention.spec.ts 15/15 绿（修前 10 红），fresh-context 对抗复核 PASS ｜ 去向：none

## 抓法

Round-5 客户端 signal 完整性探针：挂 `createSeatLeading(store)`，发布只改 `matter.title` / `seat.displayName` 的 store snapshot，读 DOM 的 title/徽章与 store 值对照。

```
./node_modules/.bin/vitest run --config runtime/tmp/scratch/round5/client/vitest.scratch.config.ts --reporter=verbose
```

## 现象与现场证据

```
{"before":"专项跟进 · 原始标题","after":"专项跟进 · 原始标题","storeTitle":"改后的标题"}
{"before":{"title":"财务","text":"财"},"after":{"title":"财务","text":"财"},"storeName":"会计"}
```

- 源码：`packages/dsh-smart-assistant/src/client/conversation/sidebar-slots.tsx:35` 的 seat 键是 `seat:${id}:${disabled}:${rotating}:${running}:${color}:${badge}`，漏 `seat.displayName`；`:37` 的 matter 键漏 `matter.title`。这两个字段分别渲染在 `:89-91` 的 `title=` 与 `:93` 的 `seatBadge(seat.badge, seat.displayName)`、`:61` 的 `title=`。`useCabinetSignal`（`client/contract/api.ts:576-579`）用 `Object.is` 比较派生字符串。
- 合同：`docs/contracts/product.md:7`「同一件事改口时经 `matterId` 续接原事项并随现行方案改名」；`tests/client/round4-r9-client-state.spec.ts` 的 BUG-777 规则：派生键必须覆盖所有被渲染字段。

## 根因（读码确认）

signal 键是手写的「渲染字段摘要」，新增的 `displayName` / `title` 没加入；store 快照已含新值，但派生字符串不变 → 不重渲染。

## 复现

1. 挂 `createSeatLeading(store)` 到一个 matter 会话（或一个无 badge 的席位）。
2. 发布一个只有 `matter.title`（或 `seat.displayName`）变化的 snapshot（如 rename 后 `store.refresh(true)`）。
3. leading 的 `title=` / 单字徽章仍是旧值；store 已是新值。

## 修复方案（候选，未选定）

- 方案 A：把 `matter.title`、`seat.displayName` 加进两个 signal 字符串。代价：小，但下一个新渲染字段又容易漏（已第二次）。
- 方案 B：这些 slot 改用 `useCabinetState(store)`，任何 snapshot 发布都重渲染。代价：每次 store 发布侧栏行都重渲染。
- 方案 C：抽一个 `seatLeadingView(state, sessionId)` 投影，signal 与 render 共用同一投影（SSOT）。代价：小重构。

## 修好定义

- 值域：matter 改名（同状态、改 title）后 leading slot 的 title 属性更新为新标题；seat 改名后 title 与徽章回退同步更新。`it('BUG-873 值域: matter 改名后 leading title 更新')`
- 表示：leading 的 useCabinetSignal 派生键包含被渲染的 `matter.title` 与 `seat.displayName`（以及 pendingItems 计数）。`it('BUG-873 表示: seat 改名后 title 与徽章回退更新')`
- 时序：store refresh 后（同一 signal 旧值）leading 不陈旧。`it('BUG-873 时序: refresh 后 leading 不陈旧')`
- 相反证据：`tests/client/round4-r9-client-state.spec.ts` 的 BUG-777 派生键规则；渲染字段必须进 signal key。
