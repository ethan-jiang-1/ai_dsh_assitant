---
status: 排查中
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-839：inbox 第 25 个新文件会把最老的 pending arrival 永久逐出：指纹仍在 seenFingerprints，scanNow 永远不再复现

> 严重级别：P2（MAX_ARRIVALS=24 驱逐按 Map 插入序删最老 key；若 24 条都是 status='new'，第 25 条落盘就删 f-00，且 seenFingerprints 还保留其指纹 → 之后 scanNow 永远返回「已见过」）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

边界值：写 25 个 csv 后 scanNow，看 pending 列表；再 rescan/dismiss-all。

```
TSX_TSCONFIG_PATH=tsconfig.tsx.json pnpm exec tsx runtime/tmp/scratch/round4/coordinators/probe-inbox-arrival-cap.ts
```

## 现象与现场证据

```
after 25 arrivals: getNewArrivals().length= 24
missing from pending: [ 'f-00.csv' ]
after rescan: still missing f-00.csv? true
after dismiss-all + rescan: getNewArrivals().length= 0
f-00 tracked at all? false
```

- `host/inbox-watcher.ts:28`（MAX_ARRIVALS=24）；`:247-249`（fingerprint 命中即 return）；`:271-275`（超限就 delete 最老 key）。
- 相反证据：`tests/host/inbox-watcher.spec.ts` 只测 2 个文件与单文件更新，无 24 上限测试。

## 根因（读码确认）

- 驱逐不区分 pending/dismissed，也不移除 seenFingerprints；被逐出文件永久不可见。

## 复现

1. `probe-inbox-arrival-cap.ts` → 24 条、f-00 缺失；rescan 仍缺。
2. 手工：往 inbox 放 25 个支持扩展名的文件 → state 只有 24 条，第 1 条永远丢。

## 修复方案（候选，未选定）

- 方案 A：驱逐只挑 status !== 'new' 的条目；全是 new 时不驱逐（改无上限或显式告警）（代价：内存无硬上限）。
- 方案 B：驱逐时同时从 seenFingerprints 删对应指纹，让下次 scan 复现（代价：按 fileName 维护指纹索引）。
- 方案 C：持久队列/分页替代 24 条内存上限（代价：大改）。
