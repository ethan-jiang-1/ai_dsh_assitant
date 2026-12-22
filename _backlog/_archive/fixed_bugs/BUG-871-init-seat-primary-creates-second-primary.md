---
status: 已修
severity: P2
opened: 2026-12-22
source: toolchain
---

# BUG-871：`cabinet:init-seat --primary` 在已有 primary 的 pack 上报成功，却写出第二个 primary，pack 立刻校验失败

> 严重级别：P2（`--primary` 不检查/不降级既有 primary，也不更新 organization.primarySeatId → `compilePackDirectory` 报「more than one primary seat」）｜发现：2026-12-22（Round-5 工具链自测）｜状态：已修 ｜ 审查：agent — tests/checks/round5-s6-toolchain.test.ts 19/19 绿（审计探针红），fresh-context 对抗复核 PASS ｜ 去向：none

## 抓法

Round-5 工具链自测：复制默认 `executive-cabinet` pack（`primarySeatId: chief`，chief 有 `primary: true`），`scaffoldSeatFiles({..., id:'deputy', preset:'cabinet-general', primary:true})`，再 `compilePackDirectory` 与 `cabinet:validate`。

```
node --import tsx/esm runtime/tmp/scratch/round5/toolchain/probe-init-seat-primary.ts
```

## 现象与现场证据

```
before: primarySeatId line = "primarySeatId: chief"
scaffoldSeatFiles --primary: ok seat.primary=true created=3
compilePackDirectory after: corrupt reason=cabinet.yaml cannot declare more than one primary seat (found: chief, deputy)
new seat listed in pack seats? true
deputy seat.exists= true
```

随后 `cabinet-cli.ts validate <pack>` exit 1，错误同句。

- 源码：`packages/dsh-smart-assistant/src/core/roster/scaffold.ts:130-133` 只检查 `primary` 与 preset，不查/不降级既有 primary、不改 `organization.primarySeatId`；`:174` 写 `primary: true`；`:100-113`/`:203` 只把 seat id append 到 `pack.yaml.seats`。
- 合同：`docs/contracts/data-model.md` §二「`primary`（可选布尔，最多 1 席且须为 `cabinet-general`）」；`scaffold.ts:46` 选项 doc。

## 根因（读码确认）

scaffold 把 `primary:true` 当单席字段写，没处理 pack 级唯一性；`compilePackDirectory` 事后才报 corrupt，命令已返回 ok。

## 复现

1. 复制默认 pack（有 `primarySeatId: chief`、chief `primary: true`）到 fixture。
2. 跑 `scaffoldSeatFiles({packDir, id:'deputy', preset:'cabinet-general', primary:true})`（或 CLI `--primary`）。
3. 返回 `kind: ok`，`advisors/deputy/seat.yaml` 有 `primary: true`；`compilePackDirectory`/`cabinet:validate` 报两个 primary。

## 修复方案（候选，未选定）

- 方案 A：已有 primary 时 `--primary` 直接 `corrupt`（提示先清旧 primary / 改 pack）。代价：用户要两次手工编辑。
- 方案 B：`--primary` 时原子降级旧 primary（删 `primary:true`）并更新 `organization.primarySeatId` 与分组。代价：写面更大。
- 方案 C：写完后 compile pack，失败回滚文件。代价：事务回滚复杂，B 更有用。

## 修好定义

- 值域：已有 primary（`organization.primarySeatId` / 某席 `primary:true`）的 pack 上 `scaffoldSeatFiles({primary:true})` 返回 corrupt。`it('BUG-871 值域: 已有 primary 时 --primary 被拒')`
- 表示：无 primary 的 pack 仍允许 scaffold 一个 primary；`--primary` 只在唯一性成立时生效。`it('BUG-871 表示: 无 primary 的 pack 可设 primary')`
- 时序：被拒时不写 seat.yaml/SOUL/MEMORY、不改 pack.yaml（无半成品）。`it('BUG-871 时序: 拒绝后不留半成品')`
- 相反证据：`docs/contracts/data-model.md` 的 primary 唯一性（最多 1 席）；既有 scaffold 用例不改。
