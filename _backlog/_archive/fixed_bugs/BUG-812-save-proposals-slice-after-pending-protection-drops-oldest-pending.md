---
status: 已修
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-812：`saveMemoryProposals` / `saveGrowthProposals` 的末尾 `.slice(-400/-200)` 在 pending 保护之后再截断：401 条 pending 会静默丢掉最老的 pending 提案

> 严重级别：P2（违反「pending 永不被队列裁剪淘汰」的注释承诺；积累到 401 条 pending 才触发，属长周期边界）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r5-*.spec.ts + tests/host/round4-r5-*.spec.ts 27/27 绿（修前 25 红） ｜ 去向：none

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

## 修好定义

- **值域**：401 条 pending memory proposals 全部存活（`saveMemoryProposals`→`loadMemoryProposals` 长度 401、最老 id 在）；201 条 pending growth proposals 同理。回归：`BUG-812 value: 401 pending memory proposals all survive saveMemoryProposals`、`BUG-812 value: 201 pending growth proposals all survive saveGrowthProposals`。
- **表示**：非保护历史（dismissed）仍按 `MAX_PROPOSALS=40` / `MAX_GROWTH_PROPOSALS=60` 封顶，pending 不封顶（protected 优先）；混合 2 pending + 100 dismissed → 2 + 40 / 2 + 60。回归：`BUG-812 representation: trim still caps only non-protected history while pending records are retained`。
- **时序**：连续 save→load→save→load 循环不丢最老 pending（401 条保持 401、首条 id 不变）。回归：`BUG-812 timing: repeated save/load cycles never lose the oldest pending record`。
- **相反证据**：`tests/core/dream-core.spec.ts` 的 `protects decision bucket and live-memory applied provenance from eviction across 10+ optional DREAM rounds` 保持绿；既有 `brain-and-verify` / `cabinet-routes` / `route-invariants-matrix` 里调用 `saveMemoryProposals` 的用例也复跑全绿。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/core/brain/proposals.ts` 的 `saveMemoryProposals` 去掉末尾 `.slice(-400)`；`packages/dsh-smart-assistant/src/core/growth/proposals.ts` 的 `saveGrowthProposals` 去掉末尾 `.slice(-200)`；仅对 trimmable 索引按上限 drop，protected（pending / live applied）允许超过旧硬顶。
- 回归：`tests/core/round4-r5-growth-dream-memory.spec.ts` 的 `BUG-812 value ×2/representation/timing` 4 条。修前红：value ×2 与 timing 红（401→400、201→200、最老 pending 丢失）；修前绿对照：representation 的封顶断言（原实现即满足，保留防回归）；修后绿：core 10/10、host 17/17（27/27）。
- 相邻 suite：同 BUG-806 全量复跑（core 23/23、host 22/22、routes/brain 81/81、R3 27/27）。
