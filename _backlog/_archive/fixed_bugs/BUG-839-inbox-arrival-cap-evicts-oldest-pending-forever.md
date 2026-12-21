---
status: 已修
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-839：inbox 第 25 个新文件会把最老的 pending arrival 永久逐出：指纹仍在 seenFingerprints，scanNow 永远不再复现

> 严重级别：P2（MAX_ARRIVALS=24 驱逐按 Map 插入序删最老 key；若 24 条都是 status='new'，第 25 条落盘就删 f-00，且 seenFingerprints 还保留其指纹 → 之后 scanNow 永远返回「已见过」）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/host/round4-r8-*.spec.ts 12/12 绿（修前 12 红） ｜ 去向：none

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

## 修好定义

> 回归落点：`tests/host/round4-r8-inbox-watcher.spec.ts`

- **值域**：24/25/26 条新 arrival；含 dismissed/dispatched 的混合；同文件更新。`it('BUG-839 inbox cap never evicts pending arrivals (evicts dismissed first)')` 覆盖 25 条全 pending、rescan、dismiss 后再入队触发上限。
- **表示**：上限驱逐只选 `status !== 'new'` 的最老条目；全部 pending 时不驱逐（不再把插入序当淘汰依据）。同测试断言 f-00 在 pending 且 rescan 后仍在。
- **时序**：25th 落盘 → pending 不丢 → dismiss 后第 26 条落盘 → 被驱逐的是 dismissed 那条，pending 仍全在。同测试。
- **相反证据**：`tests/host/inbox-watcher.spec.ts` 的 `keeps two same-prefix files as two arrivals`、`BUG-186: supersedes prior new arrival when the same inbox file is updated or appended` 与 `BUG-303 & BUG-257: prunes deleted or 0-byte placeholder inbox entries and notifies again when populated`。

## 修复落地（2026-12-21）

- **变更**：`packages/dsh-smart-assistant/src/host/inbox-watcher.ts` — 超过 `MAX_ARRIVALS` 时只驱逐最老的 `status !== 'new'` 条目（while 循环），全部仍为 pending 时不驱逐，pending 不再被静默丢弃。
- **回归**：`tests/host/round4-r8-inbox-watcher.spec.ts` → `BUG-839 inbox cap never evicts pending arrivals (evicts dismissed first)`。修前红：`expected [ 'f-19.csv', 'f-20.csv', …(22) ] to have a length of 25 but got 24`（`pre-fix-red-clean.log`）；修后绿：`Tests 12 passed (12)`（`post-fix-green2.log`）。
- **相邻 suite**：同 BUG-834 的三组 host suite（55 + 22 + 13 全绿）与 host typecheck。
