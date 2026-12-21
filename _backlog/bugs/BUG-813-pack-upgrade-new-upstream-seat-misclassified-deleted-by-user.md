---
status: 排查中
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-813：蓝图包升级把上游新增席位判成 `deleted-by-user`，升级永远不播种新席位

> 严重级别：P2（v2 蓝图包新增整席的 seat.yaml/SOUL.md/MEMORY.md 被 3-way 预览标成「用户已删除」，bootstrap 也跳过；用户/包作者得到假阴性的升级结果）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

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
