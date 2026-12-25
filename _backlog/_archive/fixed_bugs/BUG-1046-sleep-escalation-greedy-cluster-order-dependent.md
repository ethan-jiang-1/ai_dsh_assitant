---
status: 已修
severity: P1
opened: 2026-12-25
source: audit
classes: [M5]
---

# BUG-1046：sleep 跨会话升级的贪心聚类先占用同会话样本——本可成立的跨会话规则永不触发（顺序依赖）

> 严重级别：P1（`analyzeCrossMatterEscalation` 目标是「>=2 个不同 session 重复出现」才升级；贪心聚类把同会话近似样本塞进 cluster 并 `used.add`，发现 distinctSessions<2 后 `continue` 却不回收 → 同一批样本换个顺序或删掉更早一条反而能产出提案，候选静默丢失）｜发现：2026-12-25（Round-8 对抗审计 · r8-brain-knowledge）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
构造 3 条 `origin:'user-explicit'`+`sourceKind:'user_chat'`+`status:'applied'` 的记忆提案：A1/A2 同 session-A、B1 属 session-B；token 设计使 `sim(A1,A2)>=0.4`、`sim(A2,B1)>=0.4`、`sim(A1,B1)=0`。分别跑「3 条」与「只给 A2+B1」两种输入，比较产出。

## 现象与现场证据
`pnpm exec tsx runtime/tmp/scratch/round8/r8-brain-knowledge/probe-sleep-cluster2.ts` 输出：

```
all 3: []
only a2+b1: [ 'q1-q2-q3-q4-q5' ]
only a1+a2: []
```

（`a1='按 p1 p2 p3 p4 p5'`，`a2='先 p1 p2 p3 p4 p5 q1 q2 q3 q4 q5'`，`b1='再 q1 q2 q3 q4 q5'`；三条都含 `PROCEDURAL_HINT_RE` 命中词，长度≥10。去掉更早的 a1 反而能检出。）

## 根因（读码确认）
`core/growth/sleep.ts:136-151`：`used.add(i)` 在确认 cluster 跨会话之前就写入；cluster 不满足 `distinctSessions.size >= 2` 时直接 `continue`，不回收 `used`，后续锚点再也看不到这些样本。簇相似度只按 anchor（非簇中心）计算，进一步放大顺序依赖。

## 复现
见上；同样可写成「先跑 all 3 得到 []；把 `a1` 从数组删掉再跑得到 1 条 `q1-q2-q3-q4-q5`」。

## 修复方案（候选，未选定）
- 方案 A（推荐）：先构建候选 cluster（含 used 检查）→ 若 `distinctSessions.size < 2` 则回滚本次 `used` 标记并继续；或只在 cluster 确认有效后才 `used.add`。代价：小改循环 + 补顺序无关测试。
- 方案 B：对每个未使用样本都做 anchor 的 O(n²) 全量 union-find 聚类，再取「跨 session 连通分量」。代价：实现改动稍大、与「已有 proposals 去重」逻辑要接好。
- 方案 C：失败时把同会话 cluster 保留为「未升级候选池」，后续新样本到达时以它为 anchor 再试。代价：需要把 `used` 变成「仅用于防重复提案」，逻辑最复杂。

## 修好定义
- 值域：三样本 A1/A2（同 session）+ B1 的 6 种排列都产出 1 条 sleep-escalation；只给 A2+B1 也产出；同会话簇不再消耗样本。`tests/core/v6-slice3-sleep-and-hub.spec.ts` 的「reclaims single-session clusters ...」覆盖。
- 表示：记录 `clusterIndices`，`distinctSessions.size < 2` 时逐个 `used.delete` 回滚；仅真正跨会话簇占用样本。
- 时序：输入顺序不再影响升级结果（顺序无关）。
- 相反证据：旧 BUG-644/807/977 只修来源/污点过滤，未涉及贪心聚类；无测试锁顺序依赖。
- 升维：聚类 `used` 的占用与回滚是算法状态机，必须按事务语义处理。
- L1重构：`analyzeCrossMatterEscalation` 的 cluster 先验证再提交 `used`（回滚路径）。
