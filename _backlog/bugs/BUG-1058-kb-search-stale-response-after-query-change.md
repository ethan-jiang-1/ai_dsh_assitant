---
status: 排查中
severity: P2
opened: 2026-12-25
source: audit
classes: [M9, M8]
---

# BUG-1058：KB 试搜的旧响应在查询已改后写回——输入框显示新词却展示旧词命中

> 严重级别：P2（旧 Promise 在查询已改后写回，输入框显示新词却展示旧词命中与旧 meta；无数据写入）｜发现：2026-12-25（Round-8 对抗审计 · r8-client-projection）｜状态：排查中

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
