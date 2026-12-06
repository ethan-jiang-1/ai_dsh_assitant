---
status: 已修
severity: P1
opened: 2026-12-06
---

# BUG-444：`brain-hooks` 的 `bindPreStepDelta` 跳过 `origin === 'subagent'`，导致 V5 专事续聊专席收不到 B8 记忆增量

> 严重级别：P1（V5 专事内隔离专席续聊期间的记忆与规矩增量同步断链）｜发现：2026-12-06（V6 能力增长源码交叉审阅）｜状态：已修（随 [V6 收口卡](../../issues/261206-v6-conversational-capability-growth.md) Slice 1 落地）｜审查：agent — `pnpm check` (481/481) + `tests/host/v6-slice1-host-wiring.spec.ts` 全绿 ｜ 去向：none

## 现象与现场证据
- 读码核验 [`packages/dsh-smart-assistant/src/host/brain-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts) 第 141–145 行与第 455 行：
  - 第 455 行（`cabinet:brain` 冻结头注入）明确放行了预绑定的 V5 专席子代理（`origin === 'subagent'` 且 `host.getSubagentSeatBinding(sid) !== undefined`），使其在专事中拥有对应专席的人设、偏好与共识；
  - 但第 144 行的 `bindPreStepDelta` 仍一刀切写了 `if (agent.session?.header?.origin === 'subagent') return`。
- 在 V5 多事项架构下，同一专事内多次 `cabinet_ask` 同一专席是通过 `sendMessage` 复用的长寿命子代理。若主人在专事中途新增或修正偏好/共识（`memoryRev` 递增），该专席在后续续聊回合中永远收不到 B8 `agent/pre-step` 增量同步通知。

## 根因（读码确认）
`bindPreStepDelta` 保留了 V2 时期「所有子代理均为一次性匿名子代理」的早退判断，未与 V5 预绑定专席子代理（`host.getSubagentSeatBinding(sid) !== undefined`）对齐。

## 复现
1. 在一个独立专事中通过 `cabinet_ask` 首次调用财务专席（生成预绑定子代理 `origin === 'subagent'`）。
2. 在主理人/专事根会话中通过 `remember_preference` 新增一条全局共识（`host.memoryRev` 递增）。
3. 在同一专事中再次 `cabinet_ask` 财务专席（复用到同一子代理会话），观察其 `agent/pre-step` 未注入任何 `cabinet-memory-notice` 增量消息。

## 修复方案（已选定：方案 A）
- **方案 A（已选定：与第 455 行精确对齐放行预绑定专席子代理）**：在 `bindPreStepDelta` 中将早退条件收窄为 `if (agent.session?.header?.origin === 'subagent' && host.getSubagentSeatBinding(sid) === undefined) return`（并在首轮冻结头建立时同步记录基线 `sessionMemoryRev`，避免重复注入首轮已冻结内容）。
  - 代价：最小改动、严格限定仅放行 V5 预绑定专席子代理，不影响匿名临时子代理。
- **方案 B（否决）**：仅在 `dispatch-coordinator.ts` 续聊 `sendMessage` 前手动拼接新记忆摘要。
  - 代价：会在 `dispatch-coordinator.ts` 制造第二套记忆 Delta 分发逻辑，破坏 `brain-hooks.ts` 的单一主权。

## 修好定义
1. V5 预绑定专席子代理（`origin === 'subagent'` 且 `host.getSubagentSeatBinding(sid) !== undefined`）首轮不重复注入已冻结记忆，在后续 `memoryRev` 推进后的下一次 `agent/pre-step` 中准确收到对应的 `cabinet-memory-notice` 增量；
2. 普通匿名子代理（无 `subagentSeatBinding`）依然不触发 `bindPreStepDelta`；
3. 宿主单测/真实循环测试先红后绿，随 [V6 收口卡](../../issues/261206-v6-conversational-capability-growth.md) Slice 1 通过 `pnpm check`（`去向：none`）。

## 修复记录
- `brain-hooks.ts` `bindPreStepDelta` 放行 `host.getSubagentSeatBinding(sid) !== undefined` 的 V5 预绑定专席子代理，并在首次绑定时经 `host.initSessionMemoryRev(sid)` 初始化基线版本避免 Turn 1 重复注入；匿名子代理继续保持跳过。
- `tests/host/v6-slice1-host-wiring.spec.ts` 与 `pnpm check`（481/481）全绿。
