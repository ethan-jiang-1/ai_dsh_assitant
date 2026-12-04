---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-387：`CabinetHeroSeat` 首条消息卸载时删除 `data-dsha-surface="specialist"`，破坏活 1v1 专席会话表面态

> 严重级别：P1（空白 1v1 专席发出第一条消息后根元素 `data-dsha-surface` 属性丢失）｜发现：2026-12-05（Charter 4 源码审计 + `vitest` 复现）｜状态：已修（归档）｜审查：agent — `pnpm check`（381/381 测试 + 17 门禁，Gate 7b 客户端 2996/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm pack-parity`（43 文件） + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据
- 读过：
  - [`packages/dsh-smart-assistant/src/client/sidebar-slots.ts`](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts#L155-L159)
  - [`packages/dsh-smart-assistant/src/client/sidebar-slots.ts`](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts#L221-L225)
- 跑过：`pnpm exec vitest run --config runtime/tmp/scratch/charter-4/vitest.config.ts runtime/tmp/scratch/charter-4/repro.spec.ts`
- 看到输出：
  - 对 `'sess-finance'` 同时挂载 `CabinetHeaderUtility` 与 `CabinetHeroSeat` 后，`document.documentElement.dataset.dshaSurface === 'specialist'`；
  - 模拟首条消息发出后卸载 `CabinetHeroSeat`，`document.documentElement.dataset.dshaSurface` 变为 `undefined`，即使 `CabinetHeaderUtility` 仍处于挂载状态。

## 根因（读码确认）
`CabinetHeroSeat`（`conversation.hero.options`，第 155–159 行）与 `CabinetHeaderUtility`（`conversation.session.header.utilities`，第 221–225 行）同时读写 `document.documentElement.dataset.dshaSurface`。当空白 1v1 专席会话收到第一条消息、原生 `ConversationContent` 退出 Hero 态卸载 `CabinetHeroSeat` 时，其 `useEffect` 清理函数（第 158 行）无条件执行 `delete document.documentElement.dataset.dshaSurface`，把由 `CabinetHeaderUtility` 持有的 `'specialist'` 表面属性一并删掉。

## 复现
1. 打开一个空白 1v1 专席会话（如财务席），确认 `html[data-dsha-surface="specialist"]` 存在。
2. 发送第一条消息使原生 Hero 区域卸载。
3. 检查 `document.documentElement.dataset.dshaSurface`，观察该属性已被清空。

## 修复方案（候选，未选定）
- 方案 A：移除 `CabinetHeroSeat` 对 `dataset.dshaSurface` 的写入与清理，仅由贯穿整个会话生命周期的 `CabinetHeaderUtility` 单点管理 `data-dsha-surface`。（代价：消除双所有者竞争，代码更薄；依赖会话始终挂载 `header.utilities`。）
- 方案 B：在 `client/chrome` 引入极简表面引用计数或仅让 `CabinetHeroSeat` 补写而不删除。（代价：可兼容仅挂载 hero 的单测夹具，但多几行状态管理。）

## 修好定义

- 移除 CabinetHeroSeat 对 data-dsha-surface 的竞争清理，由 HeaderUtility 单一持有表面态属性。

## 验收证据

- 收口归档卡片：[261205-bugs-367-394-systemic-remediation.md](../settled_issues/261205-bugs-367-394-systemic-remediation.md)（Slice 4）
- 关联验证套件：[action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts)
- 验证结果：全仓 `pnpm check`（381/381 测试 + 17/17 门禁，Gate 7b 客户端 2996/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm pack-parity`（43 文件）、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`）、`pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty` 全绿。
