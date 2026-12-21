---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-813：蓝图包升级把上游新增席位判成 `deleted-by-user`，升级永远不播种新席位

> 严重级别：P2（v2 蓝图包新增整席的 seat.yaml/SOUL.md/MEMORY.md 被 3-way 预览标成「用户已删除」，bootstrap 也跳过；用户/包作者得到假阴性的升级结果）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r6-*.spec.ts 31/31 绿（修前 24 红） ｜ 去向：none

## 抓法

合同定向：v1 bootstrap 后用加了新席位的 v2 pack 调 `planPackUpgrade` / `bootstrapCabinetHome`。

```
pnpm exec tsx runtime/tmp/scratch/round4/roster/probe-upgrade-newseat.ts
```

## 现象与现场证据

```
summary {"add":0,"fast-forward":1,"keep-local":0,"conflict":0,"deleted-by-user":3,"unchanged":20}
advisors/analyst/seat.yaml => deleted-by-user
has any add? false
before seats: chief,secretary,research,finance
after seats: chief,secretary,research,finance
analyst dir exists after bootstrap? false
```

- `core/roster/portability.ts:440-454`：`!localExists` 且 `seatId` 不在 activeSeatIds → `deleted-by-user`（不看 lock 里是否有该席的既有条目）。
- `core/brain/seed.ts:118-128` 的 `seedPayloadIfEligible` 用同一谓词 → 新席也会被写进 `.pack-lock.json` 并永久跳过。
- 相反证据：`tests/core/customization-invariants.spec.ts:302-318` 只断言「用户删掉的 secretary → deleted-by-user」；`portability.spec.ts:113-137` 只覆盖用户定制/删除，没有升级新增席位的用例。

## 根因（读码确认）

- 「用户删掉的席」与「上游新增的席」共用同一判定（`seatId` 不在 manifest）；区分信息（lock 里该席旧文件的 seatId 条目）没被用。

## 复现

1. 复制默认 executive-cabinet 为 v2，新增 `advisors/analyst/{seat.yaml,SOUL.md,MEMORY.md}` 并登记进 `pack.yaml.seats`。
2. 用默认 pack bootstrap v1 home。
3. `planPackUpgrade({dataDir: home, packDir: pack-v2})` → analyst 三个文件全是 deleted-by-user，summary.add === 0。
4. 再 `bootstrapCabinetHome({showcaseSeedDir: pack-v2})` → analyst 目录仍不存在。

## 修复方案（候选，未选定）

- 方案 A：只有 lock 里有该席旧文件条目（baseSha !== undefined）才判 deleted-by-user，否则 add；seed 同谓词（代价：纯 lock 记录）。
- 方案 B：lock 增加 `deletedSeats` 墓碑（代价：schema 变更 + 所有删席写点）。
- 方案 C：用 pack 清单与 lock 做差集（新席 = pack.yaml.seats 有而 lock 无任何条目）（代价：依赖 lock 完整）。

## 修好定义

- **值域**：v1 已 bootstrap 的 home + v2 pack 新增一个从未播种过的整席（lock 无该席条目）→ `planPackUpgrade` 该席文件全部 `add`、`summary['deleted-by-user'] === 0`；bootstrap 后 `advisors/<新席>/{seat.yaml,SOUL.md,MEMORY.md}` 存在。→ `tests/core/round4-r6-roster-upgrade.spec.ts` 的 `BUG-813 值域: a brand-new upstream seat is planned as add, never deleted-by-user`。
- **表示**：共享前缀的两个新席（`analyst` / `analyst-2`）都按 seatId 精确判为 `add`，不会因 lock 前缀匹配把兄弟席误判 `deleted-by-user`。→ 同文件 `BUG-813 表示: two brand-new seats whose ids share a prefix are both add (seat-id exact, not prefix)`。
- **时序**：v1 bootstrap → 升级到 v2 pack → `bootstrapCabinetHome` 播种新席文件；重复 bootstrap 幂等，lock 记下后再次 plan 为 `unchanged`。→ 同文件 `BUG-813 时序: bootstrap seeds the new seat files from the upgraded pack and is idempotent`。
- **相反证据**：用户删掉的整席（lock 有该席旧条目、manifest 无此席）连同上游后来新增给该席的文件仍是 `deleted-by-user`；单文件删除 `deleted-by-user`、用户定制 `keep-local` 不变。→ 同文件 `BUG-813 相反证据: a seat the user deleted stays deleted-by-user even when upstream adds files to it` 与 `BUG-813 相反证据: a deleted file in an existing seat and a customized file keep their old actions`；既有 `tests/core/customization-invariants.spec.ts` 的 RE-01 三向不变式与 `tests/core/portability.spec.ts` 的 3-way plan 用例继续绿。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/core/roster/portability.ts` 的 `planPackUpgrade` 先从 `lockEntries` 的 `advisors/<seatId>/` 键算出 `lockedSeatIds`；`!localExists` 时 `deleted-by-user` 改为「该文件有 baseSha」或「该席曾播种（lock 有该席旧条目）且不在 activeSeatIds」。`packages/dsh-smart-assistant/src/core/brain/seed.ts` 给 `SeedState` 加播种前快照 `lockedSeatIds`，`seedPayloadIfEligible` 的反复生跳过条件追加 `lockedSeatIds.has(seatId)`（新席不再被写进 lock 后永久跳过）。
- 回归：`tests/core/round4-r6-roster-upgrade.spec.ts` 5 个 it（3 修前红 → 绿，2 个相反证据本来就绿）。修前 5 文件合计 24 红 / 7 绿，证据 `runtime/tmp/scratch/round4/roster/r6-prefix-red.txt`；修后 5 文件 31/31 绿。相邻：全量 core 57 files / 407 tests 绿；相邻 host 13 files / 101 tests 与 8 files / 38 tests 绿（含更新后的 `tests/host/cabinet-routes.spec.ts`）。
