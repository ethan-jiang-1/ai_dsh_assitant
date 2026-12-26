---
status: 已修
severity: P1
opened: 2026-12-27
source: audit
classes: [M7, M8]
---

# BUG-1116：DREAM 详情无请求序号守卫，旧 getDreamDetails 响应可覆盖新一轮状态

> 严重级别：P1｜发现：2026-12-27（audit）｜状态：已修 ｜ 审查：agent — fresh-context 对抗复核补测后 PASS（同厂商）｜ 去向：none

## 抓法
- 静态审计（2026-12-27）：读 `client/panels/dream-tab.tsx:144-170` 的 refreshDetails / effect；对照 reader 的 `delivReqRef` seq 与 BUG-1058 KB 搜索的 seq 修法（同类）。

## 最早可拦截层
- 层：client happy-dom：mock `getDreamDetails` 两次并发 resolve，第一次延迟到最后；触发 run→refresh（dreamSig 变）→ 先 resolve 第二个状态（running）→ 再 resolve 第一个旧快照 → 断言 details 不能回到旧、running 不能丢。

## 现象与现场证据
- `dream-tab.tsx:144-155` `refreshDetails` 没有任何请求序号：`store.getDreamDetails().then(data => { if (!aliveRef.current) return; setDetails(data) ... })`。
- effect `:165-170` 在 dreamSig 变化时重新 `aliveRef.current = true` 并 `void refreshDetails()`；上一次 in-flight 的 response 到达时 aliveRef 又是 true → `setDetails(旧 data)` 覆盖新快照。
- 触发后 `details` 的 running 指示/lastRun 等回到旧值，可能把「现在整理」重新变成可点（再触发一次）。

## 根因（读码确认 / 假设）
只靠 aliveRef 判断「组件还活着」，没有请求序号/取消；同组件内多轮刷新并发时旧响应可反超新响应。

## 复现
1. 记忆 → 后台整理记录与恢复，在 journal 很大时 `getDreamDetails` 首次 GET 变慢。
2. 立刻点「现在整理」→ state 轮询使 dreamSig 变化 → 第二个 getDreamDetails 发出。
3. 若第一个 response 最后到：details 回滚到 pre-run，running 消失。
4. 期望：只接受最新的 refresh 结果。

## 修复方案（候选，未选定）
- 方案 A：给 refreshDetails 加 `detailsSeqRef`（或 AbortController）——每次自增，then 里只比当前 seq。
- 方案 B：像 reader 一样用 unmount + request id；同时去掉「effect 重跑就 aliveRef=true」的假活。

## 修好定义
- 值域：并发 `refreshDetails` 的旧成功响应 / 旧错误响应晚到时都不得更新 details、loading 或 loadErr；unmount 后响应仍被忽略；每次新请求 seq 单调递增。
- 表示：用 `detailsSeqRef` 作为唯一新鲜度判据；`aliveRef` 只负责 unmount。
- 时序：慢的第一次 `getDreamDetails` 未回 → 新 state 触发第二次请求 → 第二次先回并显示新 runs → 第一次旧响应后到 → 页面仍保持新 runs，不回滚。
- 相反证据：`tests/client/dream-tab.spec.ts` 既有 7 状态与 actions 测试保持；新增 `a stale getDreamDetails response cannot overwrite a newer refresh (BUG-1116)`。
- 升维：`aliveRef` 只区分 mounted/unmounted，无法区分同组件多轮请求；必须给每次 refresh 分配序号，成功和错误分支都校验。
- L1重构：`refreshDetails` 引入 `detailsSeqRef` 自增序号，then / reject 都以 `seq === detailsSeqRef.current` 为门。

## 修复关联
- 改动：`src/client/panels/dream-tab.tsx` 的 `refreshDetails` 每次自增 `detailsSeqRef`，成功与失败回调都校验 `seq === detailsSeqRef.current`；`aliveRef` 只保留 unmount 守卫。
- 红：`pnpm exec tsx checks/test/run.ts tests/client/dream-tab.spec.ts` → 新增 BUG-1116 用例失败（旧响应晚到覆盖新 runs，新 run 消失）。
- 绿：同命令 → 4 passed，含 `a stale getDreamDetails response cannot overwrite a newer refresh (BUG-1116)` 与 `a stale getDreamDetails error cannot surface over a newer successful refresh (BUG-1116)`。
- 兄弟面：既有 7 状态 / actions / needs_attention 测试保持；其他 `getDreamDetails` 调用只有此面板。
