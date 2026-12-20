---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-722：subagent preview composer 的 re-register key 只看 specialistChildren，dispatch-only 子会话 hydration 后不重注册 → 只读预览条不出现、回落到可编辑 composer

> 严重级别：P1（continuable 专席子代理的只读预览条可能永不出现；`conversation.composer` 链全 null 时落回 owner fallback 可编辑 composer，等于绕过主理人的「幽灵续聊」）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：已修 ｜ 审查：agent — 新回归 4/4 绿 · 既有 board suite 30/30 绿 · typecheck/lint 绿 ｜ 去向：none

## 抓法

合同定向探索：`selectCabinetSubagentPreview` 依赖 `findCabinetSpecialistChild`，后者有 specialistChildren 与 dispatch 两条来源；v0.5.0 的重注册订阅只用 `specialistChildKey`（仅遍历 specialistChildren）作 key。构造「初始空 → 刷新后只有 dispatch（无 specialistChildren）」的状态实跑注册次数与 selector 结果。

## 现象与现场证据

- 读码 `src/client/conversation/subagent-preview-composer.tsx:42-51`：`specialistChildKey` 只收集 `m.specialistChildren` 的 child id；:126-136 的 `store.subscribe` 只在 key 变化时 dispose+re-register；而 `src/client/contract/role-projection.ts:374-383` 的 `findCabinetSpecialistChild` 有 dispatch-only fallback（`executionMode==='subagent'` 的 childSessionId）。
- 实跑 `runtime/tmp/scratch/round2/client-board/composer-reregister.spec.ts`：
  ```
  regCalls initial = 1
  regCalls after dispatch hydration = 1
  selector now matches = finance
  ```
  → 数据已 hydration、selector 本可返回 match，但 slot 没有重注册，DSH `SlotOutlet` 不会重跑链 selector。
- 链全 null 时落到 owner fallback（`conversation.composer` 的默认可编辑 composer）→ 专席子代理可被直接续聊，正是合同 P2「防止绕过主理人的幽灵续聊」要防的面。

## 根因（读码确认）

- slot 的 select 是普通函数，不订阅 cabinet store；v0.5.0 用「store.subscribe → 比对 key → 重注册」来让 DSH 重跑 select，但 key 的定义（specialistChildren）比 selector 的判定（specialistChildren ∪ dispatch fallback）窄。
- 同理，其它不影响 key 但影响 select 结果的字段（如 dispatch 的 childSessionId 更新）也不会触发重注册。

## 复现

1. `pnpm exec vitest run --config runtime/tmp/scratch/round2/client-board/vitest.scratch.config.ts composer-reregister`
2. 或最小化：lazyStore 初始 matters:[]；refresh 后 matters 不含 specialistChildren，但 activeDispatches 有 `{executionMode:'subagent', childSessionId:'child-fin', matterId:'m1'}` → `registerSubagentPreviewComposer` 的 register 只被调 1 次、`selectCabinetSubagentPreview` 已返回 finance。

## 修复方案（候选，未选定）

- 方案 A：`specialistChildKey` 同时纳入 dispatch 的 childSessionId（与 `findCabinetSpecialistChild` 同源枚举）（代价：key 计算变贵，需去重排序）。
- 方案 B：每次 store 变化都 dispose+re-register（代价：频繁注册，slot 抖动）。
- 方案 C：让 select 自订阅 store / 用带订阅的 hook 包一层（代价：需改 DSH slot 链的 selector 契约）。

## 修好定义

- 值域：specialistChildren-only 子会话 / dispatch-only 子会话（`tests/client/round2-r6-board-projection.spec.ts` 的 `it('BUG-722 …')`）。
- 表示：不适用。
- 时序：dispatch-only child hydration（store.refresh 后）触发 re-register → selector 命中 finance；HMR dispose 仍干净。
- 相反证据：既有 specialistChildren hydrate 重注册测试仍绿。

## 修复落地（2026-12-21）

- 变更：`subagent-preview-composer.tsx` 的 `specialistChildKey` 追加 activeDispatches/recentDispatches 的 childSessionId，dispatch-only 子会话 hydration 也触发重注册。
- 回归：`tests/client/round2-r6-board-projection.spec.ts` → `it('BUG-722 dispatch-only child hydration re-registers the preview composer selector')`。
