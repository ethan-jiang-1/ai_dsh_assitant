---
status: 排查中
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-812：`saveMemoryProposals` / `saveGrowthProposals` 的末尾 `.slice(-400/-200)` 在 pending 保护之后再截断：401 条 pending 会静默丢掉最老的 pending 提案

> 严重级别：P2（违反「pending 永不被队列裁剪淘汰」的注释承诺；积累到 401 条 pending 才触发，属长周期边界）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

边界值：构造 401 条 pending memory proposals / 201 条 pending growth proposals，调 save 再 load。

```
pnpm exec tsx runtime/tmp/scratch/round4/growth-dream-memory/probe-trim.ts
```

## 现象与现场证据

```
input pending records: 401
loaded after save: 400
first pending survived? false
growth input: 201 loaded after save: 200 first survived? false
```

- `core/brain/proposals.ts:483-500`：先按 isProtected 算 dropCount，最后 `.filter(...).slice(-400)` 无条件再截；注释 `:478-482`「Pending proposals … are never evicted by queue trim」。
- `core/growth/proposals.ts:261-270` 同一模式 `.slice(-200)`。
- 相反证据：`dream-core.spec.ts` 的 10 轮 optional 测试只到 ~10 条，未到 400 阈值。

## 根因（读码确认）

- isProtected 只用于计算 trimmable/dropCount；最终 slice 仍按数组顺序保留最后 N 条，protected 超过 N 时最前面的 pending 被丢。

## 复现

1. 构造 401 条 `status:'pending', attention:'decision'` 的 memory proposals，调 `saveMemoryProposals(tmpDir, records)`。
2. `loadMemoryProposals(tmpDir)` → 长度 400，第一条 id 不在结果里。
3. growth 用 201 条 pending 调 `saveGrowthProposals` → 200。

## 修复方案（候选，未选定）

- 方案 A：去掉最终无条件 slice，只在 trimmable 上按上限裁剪，保护条目允许超限（代价：文件可能增长，可另设硬上限并 warning）。
- 方案 B：先 slice 再把被截掉的 protected 回补，或按 pending 优先排序再截（代价：需稳定排序）。
