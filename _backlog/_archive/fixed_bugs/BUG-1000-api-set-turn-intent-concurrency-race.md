---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-1000：`api.ts` `setTurnIntent` 并发回滚与整表覆盖竞态会静默抹掉已提交意图

> 严重级别：P1（快速切换深度模式/指派幕僚或跨会话并发请求时，已成功的 `depthMode`/`delegateSeatId` 被旧响应或失败回滚覆盖）｜发现：2026-12-23（Round-7 对抗审计 · Squad 5 · Client/API）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（6c9609a4）检出 6 项问题并已全部原地修绿（oxlint 零警告 + build + tsc + 6 文件 63/63）｜去向：none

## 抓法
异步竞态审计 + `pnpm exec tsx -e` 实跑乱序模拟探针。

## 现象与现场证据
- **回滚踩踏**：同会话 A（`delegateSeatId: 'legal'`）晚于 B（`depthMode: 'deep'`）失败（403）后，状态从 `{ s1: { depthMode: 'deep', delegateSeatId: 'legal' } }` 被旧 `prev` 快照重置为 `{}`。
- **整表覆盖**：旧会话 D（`s1`）晚于 C（`s2`）返回旧快照 `{ s1: { depthMode: 'deep' } }`，369 行直接替换整张 `turnIntentBySession`，把 `s2` 的已提交意图抹除。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/client/contract/api.ts:359-376` 缺少按会话单调序号 `seq`，成功时整表替换而非单键更新，失败时用旧整对象回滚。

## 复现
1. 同一会话先后触发两个重叠 `setTurnIntent`（前者后失败），观察后者已成功字段被清空。
2. 两个不同会话并发触发并乱序返回，观察先成功的会话意图被整表覆盖。

## 修复方案（候选，未选定）
- 方案 A（推荐）：维护按会话 `turnIntentSeq`，成功只更新 `[sessionId]: res.intent` 且仅在 `seq === currentSeq[sessionId]` 时回滚。（代价：极小改动，彻底消除乱序覆盖。）
- 方案 B：按会话串行队列化请求且禁用整表覆盖。（代价：增加轻微延迟，同样安全。）

## 修好定义
- 值域：同会话并发 `setTurnIntent` 失败回滚（A 403 → B 500 不残留被拒 `delegateSeatId`）、同会话串行成功及跨会话隔离互不覆写均成立（`tests/client/ui-risk-and-concurrency-invariants.spec.ts` BUG-1000）。
- 表示：改为按会话 FIFO Promise 链 `turnIntentQueues`（首调用同步执行零额外微任务），跨会话单键提交。
- 时序：同会话前序结算后再捕获 `prev` 并发出后序请求。
- 相反证据：既有 UI 并发不变量测试全绿。
