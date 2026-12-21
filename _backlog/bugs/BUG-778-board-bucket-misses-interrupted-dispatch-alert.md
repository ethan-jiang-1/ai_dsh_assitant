---
status: 排查中
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-778：看板 `classifyMatterForBoard` 不认 `isDispatchAlert`：interrupted 派单仍落「办理中」而非「等你拍板」

> 严重级别：P2（「手头的事」三分组把 interrupted 派单的 matter 归入「办理中 / ongoing」，与 sidebar dot / ambient dock / role-projection 的告警语义不一致）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

Round-3 修复邻格：`isDispatchAlert` 已接入 role-projection（BUG-721）、sidebar dot 与 2s 轮询（BUG-767），但看板分组没接。构造 matter.status='active' + interrupted dispatch，直调 `classifyMatterForBoard`。

```
pnpm exec vitest run --config runtime/tmp/scratch/round4/client/vitest.scratch.config.ts runtime/tmp/scratch/round4/client/bucket.spec.tsx
```

## 现象与现场证据

```
BUCKET {"bucket":"active","subText":"办理中","dot":"ongoing"}
AssertionError: expected 'active' to be 'waiting'
```

- `action-board.tsx:64-66` 的 waiting 分支只看 `nativeStatus?.pendingInteraction != null || mv.awaiting`。
- `action-board.tsx:77` 的 active 分支：`nativeStatus?.running || nativeSummary?.running || dsp || matter.status === 'active'`。
- 宿主 `matter-coordinator.ts:564-573` 的 `syncMatterFromDispatch`：interrupted 不是 done/waiting_approval/error → fallback `'active'`，`matter.status` 停在 active。
- 于是 `classifyMatterForBoard` 落「办理中」，不落「等你拍板」；`isDispatchAlert` 没被看板用上。

## 根因（读码确认）

- `isDispatchAlert`（waiting_approval || interrupted）只被接进 sidebar dot / role-projection / 轮询，`classifyMatterForBoard` 的 waiting 谓词漏了它；同一状态在不同表面说法不一致。

## 复现

1. 构造 state：`matters=[{status:'active', ...}]`、`activeDispatches=[{status:'interrupted', matterId:'m1', ...}]`。
2. `classifyMatterForBoard(matter, state, undefined, undefined, false, 'zh')` → `{bucket:'active', subText:'办理中'}`（期望 waiting）。
3. 渲染看板时它被放进「办理中」分组。

## 修复方案（候选，未选定）

- 方案 A：waiting 分支加 `|| (state.activeDispatches ?? []).some(d => (d.matterId===matter.matterId || d.fromSessionId===matter.sessionId) && isDispatchAlert(d))`（代价：小）。
- 方案 B：抽单一谓词 `matterNeedsAttention(state, matter)`，看板/sidebar/dock 共用（代价：中，需回归多处）。
- 方案 C：给 interrupted 单独一个看板子分组/文案「已中断 · 等你确认」（代价：需产品定文案与排序）。
