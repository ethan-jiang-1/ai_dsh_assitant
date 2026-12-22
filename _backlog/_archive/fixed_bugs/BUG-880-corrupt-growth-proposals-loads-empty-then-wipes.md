---
status: 已修
severity: P2
opened: 2026-12-22
source: audit
---

# BUG-880：损坏的 `growth-proposals.json` 静默 load 成 `[]`、下一次 save 覆盖全部旧提案（无 quarantine / fail-closed）

> 严重级别：P2（与 BUG-837 routines 同类：损坏账本被当空列表，下一次正常写入只剩新提案，既有 pending/历史全没）｜发现：2026-12-22（Round-5 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round5-s8-memory-boundaries.spec.ts 23/23 绿（修前 13 红），fresh-context 对抗复核 PASS ｜ 去向：none

## 抓法

Round-5 损坏输入探针：把 `shared/growth-proposals.json` 写成非法 JSON，调 `loadGrowthProposals` 得 0，再按 host 的写法 `saveGrowthProposals(dir, [...loaded, newRec])`，读盘。

```
node_modules/.bin/tsx runtime/tmp/scratch/round5/leftovers/probe-core-boundaries.ts
```

## 现象与现场证据

```
C4-corrupt-load-save {"loadedCount":0,"idsAfterSave":["gp-new"]}
```

- 源码：`packages/dsh-smart-assistant/src/core/growth/proposals.ts:229-241` 的 loader 捕获 `JSON.parse` 错误或非数组后直接 `return []`，无 `ReadResult`、无 quarantine；调用方 `host/growth-coordinator.ts:298-319` / `:498-499` / `:773-774` 等把 `[]` 当正常列表再 save。对照 memory loader（`core/brain/proposals.ts:413-424`）返回 `ReadResult`，其 saver `:503-505` 会先 `quarantineCorruptFile`。
- 合同：`docs/testing.md:119`「Fail-Closed 与解析归一化——损坏文件经 ReadResult fail-closed」；`docs/contracts/data-model.md:14` 的 proposal store 是持久 pending/confirm 账本；BUG-837 先例。

## 根因（读码确认）

`loadGrowthProposals` 吞错返回 `[]`，没有区分 absent 与 corrupt；下一次 save 直接用新数组覆盖文件。

## 复现

1. 写 `<dataDir>/shared/growth-proposals.json` 为非法 JSON（或非数组）。
2. `loadGrowthProposals(dataDir)` → `[]`；造一条新 proposal 后按 host 方式 save `[...loaded, newRec]`。
3. 期望：损坏被报告/quarantine，旧提案不被覆盖；实际盘上只剩 `gp-new`。

## 修复方案（候选，未选定）

- 方案 A：`loadGrowthProposals` 改成 `ReadResult<...>`（照 `loadMemoryProposals`），`!ok` 时调用方跳过 mutation 或先 quarantine。代价：改约 8 个 host 调用点与返回类型。
- 方案 B：保持签名但在 parse 失败时 quarantine 并返回特殊 marker；saver 发现 corrupt 就拒写。代价：跨调用状态容易漏。
- 方案 C：严格校验数组 + 每条 schema，任何不符 fail-closed。代价：旧版本缺字段记录需迁移。

## 修好定义

- 值域：损坏 `shared/growth-proposals.json` 时 `loadGrowthProposals` 返回 `kind:'corrupt'`（不是 ok 的 []）。`it('BUG-880 值域: 损坏 growth-proposals 读为 corrupt')`
- 表示：corrupt 时写入 fail-closed（不把 [] + newRec 写盘覆盖）；原文件字节不变/被 quarantine 保留。`it('BUG-880 表示: corrupt 时写入 fail-closed')`
- 时序：先 quarantine 再写 / 或拒绝写；旧提案不会静默丢失。`it('BUG-880 时序: 损坏文件被隔离保留')`
- 相反证据：memory loader 的 ReadResult + `quarantineCorruptFile`（BUG-154/837 先例）；docs/testing.md:119。
