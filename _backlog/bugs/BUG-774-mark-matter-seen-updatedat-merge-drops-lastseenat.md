---
status: 排查中
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-774：BUG-766 的 updatedAt 合并丢掉正常的 markMatterSeen 结果：lastSeenAt 不更新、未读徽章不消失

> 严重级别：P2（用户点开未读事项后，`lastSeenAt` 直到下一轮 6s 轮询才更新；未读点/「有新回复」提示即时不清；隐藏标签页时轮询停摆则一直留着）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

Round-3 修复邻格回扫（BUG-766 `markMatterSeen` 的 `updatedAt` 合并守卫）：读 `src/client/contract/api.ts` 的 `mergeMatters` 与 `src/host/routes/workflow-routes.ts` 的 `seen` 分支（BUG-185 注释：`seen` 只推进 `lastSeenAt`、绝不改 `updatedAt`），用 mock fetch 的 `CabinetClientStore` 复现正常 `seen` 响应。

实跑命令：

```
pnpm exec tsx runtime/tmp/scratch/round4/me/probe-seen-merge.ts
```

## 现象与现场证据

```
before unread = true lastSeenAt = undefined
after  unread = true lastSeenAt = undefined updatedAt = 2026-12-03T03:00:00Z
EXPECTED after unread = false (server returned lastSeenAt=2026-12-03T04:00:00Z)
```

- `workflow-routes.ts:270-281` 的 `seen` 分支：`const matter = host.commitMatter({ ...current, lastSeenAt: now })`，注释写明 BUG-185「viewing a matter thread only advances `lastSeenAt` — never overwrite `updatedAt`」。
- 因此 `seen` 响应里的 `matter.updatedAt` 与客户端快照里的 `prev.updatedAt` **相等**。
- `api.ts:343-350` 的 `mergeMatters` 只在 `prev === undefined || m.updatedAt > prev.updatedAt` 时替换 → 等值时整条记录被丢弃。
- 既有回归 `tests/client/round3-r5-client-order.spec.ts:53`（BUG-766）只构造了「seen 响应带更旧的 updatedAt、archive 更新」的并发场景，**没有**覆盖正常 seen（updatedAt 相等）路径；`action-board-and-native-ux.spec.ts` 的 BUG-399/400 用例也不检查 `isMatterUnread` 是否清掉。

## 根因（读码确认）

- BUG-766 用 `updatedAt` 大小作为唯一的新鲜度判据，但 `lastSeenAt` 是服务端刻意不 bump `updatedAt` 的独立字段（BUG-185）。等值比较把「同一条 matter 的 seen 更新」当成 stale 丢弃。
- 调用方：`action-board.tsx:361`（openMatter）、`ambient-dock.tsx:54`（useEffect）、`sidebar-slots.tsx:644`。下一次 `refresh(true)`（轮询 6s，或 dispatch 活跃时 2s）会用整份 state 覆盖，所以问题表现为「点开后未读徽章不即时消失 / lastSeenAt 不更新」，不是永久不消失。

## 复现

1. 用 mock fetch 的 `CabinetClientStore` 载入一条 `lastReplyAt > lastSeenAt` 的 active matter（`updatedAt: 2026-12-03T03:00:00Z`）。
2. `await store.markMatterSeen('m1')`，让 fetch 返回 `{ ok: true, matter: { ...m, lastSeenAt: '2026-12-03T04:00:00Z' }, matters: [...] }`（updatedAt 不变）。
3. 读 `store.getSnapshot().matters[0]`：`lastSeenAt` 仍是 `undefined`，`isMatterUnread(...)` 仍为 `true`（见上面实跑输出）。

## 修复方案（候选，未选定）

- 方案 A：`mergeMatters` 对同一 matter 在 `updatedAt` 相等时再比 `lastSeenAt`（取更晚的），或接受 `seen` 响应里只含 `lastSeenAt` 的字段级合并（代价：小，但要防旧 seen 把新 lastSeenAt 倒推）。
- 方案 B：`markMatterSeen` 成功后不走 `mergeMatters`，而是按返回的 `matter` 显式 `lastSeenAt = max(...)` 合并（代价：小，需和 BUG-766 的并发 archive 保护共存）。
- 方案 C：服务端给 matter 加单调 `revision`/`seq`，客户端按它合并（代价：改数据模型与所有写点，较大）。
