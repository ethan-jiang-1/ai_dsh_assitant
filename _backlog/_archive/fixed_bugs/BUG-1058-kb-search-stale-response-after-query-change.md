---
status: 已修
severity: P2
opened: 2026-12-25
source: audit
classes: [M9, M8]
---

# BUG-1058：KB 试搜的旧响应在查询已改后写回——输入框显示新词却展示旧词命中

> 严重级别：P2（旧 Promise 在查询已改后写回，输入框显示新词却展示旧词命中与旧 meta；无数据写入）｜发现：2026-12-25（Round-8 对抗审计 · r8-client-projection）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
组件探针：playbooks lens → 输入 `alpha` → 点试搜（请求挂起）→ 改输入为 `beta`（hits/meta 清空）→ 再 resolve alpha 的响应。

## 现象与现场证据
```
PROBE-C after resolve: query = beta | hits = alpha-only.md:L1ALPHA-ONLY-HIT
 ✓ ... PROBE-C: in-flight KB search resolves after query changes and paints old hits under the new query
```
断言：`input.value === 'beta'`，但 `dsha-memhub-kb-hits` 含 `ALPHA-ONLY-HIT`，meta 仍含 `alpha`。

## 根因（读码确认）
`client/panels/memory-hub-panel.tsx:505-527` 的 `runKbSearch` 没有 `seq`/`AbortController`，回调用捕获的 `term`；`:1001` 的 `onKbQueryChange` 只清空旧结果；旧请求晚到就覆盖新查询的空白状态。对比 `loadAll` 已有 `loadSeqRef` 守卫（`:121-130`）。

## 复现
见抓法；也可以真实慢网/多席位检索时在结果返回前改输入。

## 修复方案（候选，未选定）
- 方案 A：加 `kbSeqRef`，`.then` 里 `if (seq !== kbSeqRef.current) return`，`onKbQueryChange` 里 `kbSeqRef.current++`。代价：小。
- 方案 B：用 `AbortController`/给 `searchKnowledge` 传 signal。代价：中。
- 方案 C：只允许查询词与 `term` 相同才渲染结果（派生投影）。代价：小。

## 修好定义
- 值域：查询 alpha 在途 → 改 beta 清空 → alpha 响应晚到被忽略；beta 新查询结果正常显示。`tests/client/ui-risk-and-concurrency-invariants.spec.ts` 的「ignores an in-flight KB search response after the query changed and lets the new query search」覆盖。
- 表示：`kbSeqRef` 请求序号守卫，查询变化使在途响应失效并复位 loading。
- 时序：旧 Promise 晚到不覆盖新查询状态。
- 相反证据：`loadAll` 已有 `loadSeqRef` 守卫；`runKbSearch` 没有；无测试要求旧响应写回。
- 升维：在途请求必须有世代号/取消信号，不能只靠清空旧结果。
- L1重构：`memory-hub-panel` 的 KB 搜索统一 `kbSeqRef` 序号守卫。
