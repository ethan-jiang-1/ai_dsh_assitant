---
status: 已修
severity: P2
opened: 2026-12-22
source: toolchain
---

# BUG-869：`cabinet:import-seat` 把损坏的 `shared/routines.json` 当空列表，用「只含导入例程」的新账本覆盖

> 严重级别：P2（3 条既有 routines 的损坏账本在 import 后被替换成 1 条 imported-only，未先预检 fail-closed）｜发现：2026-12-22（Round-5 工具链自测）｜状态：已修 ｜ 审查：agent — tests/checks/round5-s6-toolchain.test.ts 19/19 绿（审计探针红），fresh-context 对抗复核 PASS ｜ 去向：none

## 抓法

Round-5 工具链自测：homeB 有 3 条 routines，把 `shared/routines.json` 写成损坏 JSON；导出带 routine 的席位再 `importSeatPackage` 到 homeB，前后读 `loadRoutines`。

```
node --import tsx/esm runtime/tmp/scratch/round5/toolchain/probe-import-corrupt-routines.ts
```

## 现象与现场证据

```
homeB routines before: 3 entries; ids= [ 'morning-brief', 'weekly-intel-digest', 'inbox-finance-check' ]
homeB validate treats corrupt routines as error (loadRoutines.kind)= corrupt
import: ok importedRoutines=["inbox-finance-check"]
homeB routines after: 1 entries; ids= [ 'inbox-finance-check' ]
pre-existing routine count restored? false
quarantine artifacts: [ 'routines.json', 'routines.json.corrupt-…' ]
```

- 源码：`packages/dsh-smart-assistant/src/core/roster/portability.ts:358-359` `loadRoutines(dataDir)` 非 ok 时 `[]`；`:368` `saveRoutines` 把 imported-only 列表写回（先 quarantine 原文件）。
- 合同：`docs/testing.md` 构造铁律「损坏文件经 `ReadResult` fail-closed」；`host/routine-coordinator.ts:254-255`（BUG-837 修复）注释「a corrupt routines.json is NOT an empty routine list」。`docs/reference/commands.md:67`「校验并导入可移植席位包」。

## 根因（读码确认）

import 把 `loadRoutines` 的 corrupt 结果当成 absent，没有 preflight；saveRoutines 顺手 quarantine 后写新账本，原有 routines 从活账本消失（只在 `.corrupt-*` 里）。

## 复现

1. 在 bootstrapped home 用 `{ definitely not json` 覆盖 `shared/routines.json` → `loadRoutines(home).kind === 'corrupt'`。
2. 导出一个带 routine 的席位（finance → `inbox-finance-check`），`importSeatPackage({dataDir: home, packageDir: pkg, newSeatId:'finance-copy'})`。
3. 返回 ok；`loadRoutines(home)` 只剩 1 条 imported routine，3 条旧 routine 不再加载。

## 修复方案（候选，未选定）

- 方案 A：写任何文件前先 preflight，`kind !== 'ok'` 且包里有 routines → `corrupt`（先修复再导入）。代价：导入被阻。
- 方案 B：corrupt 时不动 routines 账本，仍导入 seat 并在结果里 warning。代价：部分导入需显式 surface。
- 方案 C：保持当前 quarantine 语义但返回错误/status。代价：仍丢失活账本，只是更清楚。

## 修好定义

- 值域：`shared/routines.json` 损坏且导入包带 routines → importSeatPackage 返回 corrupt、不新增席位。`it('BUG-869 值域: 损坏 routines 时导入 fail-closed')`
- 表示：包内无 routines 时导入不触碰损坏账本（可继续）。`it('BUG-869 表示: 无 routine 的导入不触碰损坏账本')`
- 时序：拒绝发生在任何写盘前（无半成品 seat）；损坏 routines 字节不变。`it('BUG-869 时序: 拒绝时不留半成品')`
- 相反证据：BUG-837 的「corrupt routines 不是空列表」负知识；`docs/testing.md` 的 fail-closed 纪律。
