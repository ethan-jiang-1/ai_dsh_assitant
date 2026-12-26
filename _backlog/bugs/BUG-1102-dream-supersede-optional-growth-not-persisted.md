---
status: 排查中
severity: P1
opened: 2026-12-27
source: audit
classes: [M9, M8]
---

# BUG-1102：DREAM 无新成长提案时旧 optional 提案不会被 supersede

> 严重级别：P1｜发现：2026-12-27（audit）｜状态：排查中

## 抓法
- 静态审计（2026-12-27）：读 `dream-coordinator.ts:851-944` 的 `publishStagingPlan` 与 `core/growth/proposals.ts:358-369` 的 `supersedePriorOptionalGrowthProposals`。

## 最早可拦截层
- 层：host DREAM 发布 spec（`tests/host` dream 相关；可用真 coordinator + 注入假 plan）。种子：`growth-proposals.json` 有一条 `status:pending, attention:optional, dreamRunId:old`；触发一次发布 plan 无新 growth（或全被 suppression 滤掉）的 DREAM；断言旧条目的 status 变 `superseded`。

## 现象与现场证据
- `dream-coordinator.ts:916-941`：先 `const nextGp = [...supersedePriorOptionalGrowthProposals(existingGp, runId)]`，但紧接着的落盘条件是
  `if (nextGp.length !== existingGp.length || publishedGrowthIds.length > 0) saveGrowthProposals(...)`。
- `supersedePriorOptionalGrowthProposals` 只把旧 optional pending 的 `status` 改成 `superseded`，数组长度不变。若这一轮 plan 没有新 growth（或都被 suppress/已存在），`publishedGrowthIds` 为空 → **完全不保存**，旧 pending 仍留在 world。
- 后果：旧 optional 提案在后续 DREAM 轮里一直 pending 占位/干扰计数；状态机没有按设计 supersede。

## 根因（读码确认 / 假设）
`supersedePriorOptionalGrowthProposals` 只改 status 不改数组长度，而落盘条件只看 `nextGp.length !== existingGp.length || publishedGrowthIds.length > 0`；无新 growth 时整次 supersede 不写。

## 复现
1. `shared/growth-proposals.json` 里放一条 `{status:"pending", attention:"optional", dreamRunId:"old-run", opKey:"k-old", ...}`。
2. 触发一次 DREAM 发布：其 plan 的 growth 列表为空（或该 opKey 被 suppression 挡住）。
3. 看 `growth-proposals.json`：旧条目依旧是 `pending`；期望（代码注释/data-model）是被 supersede。
4. 或直接对 `publishStagingPlan` 的单测输入触发。

## 修复方案（候选，未选定）
- 方案 A：判断是否发生 supersede 改成比较「有无字段变化」或直接无条件 save（保存本身是幂等的）。代价：多写一次文件。
- 方案 B：把 condition 改为 `nextGp.length !== existingGp.length || publishedGrowthIds.length > 0 || nextGp.some((g,i)=>g !== existingGp[i])`。代价：小；最容易读错的是 `!==` 引用要同批 map 保留。
