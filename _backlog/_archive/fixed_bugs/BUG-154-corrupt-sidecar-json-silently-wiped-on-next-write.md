---
status: 已修
severity: P1
opened: 2026-12-02
---

# BUG-154：损坏的侧车 JSON 在读入时被静默视为空表，并在下一次写入时无告警无备份直接覆写清零用户数据

> 严重级别：P1（静默销毁可恢复的用户状态数据，且内存与磁盘截断水位分裂）｜发现：2026-12-02（RE-03 探索式测试 E5 与 E2 双路探针确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
与 `saveCabinetManifest` 拒绝覆写损坏 `cabinet.yaml` 的 fail-loud 纪律相反，其余侧车持久化文件（`shared/matters.json`、`dispatches.json`、`shared/conflicts.json`、`shared/memory-proposals.json`）在遭遇意外截断或损坏时，宿主启动和工具写入路径均零日志告警将其静默降级为 `[]`，并在紧接着的任意一次正常写操作中直接覆写原文件，彻底销毁全部历史用户数据。此外 `saveMatters` 落盘按 `MAX_MATTERS=200` 截断，但内存 `mattersCache` 保留全量（501 条），造成内存与磁盘视图分裂。

## 现象与现场证据

1. 运行 `TSX_TSCONFIG_PATH=tsconfig.tsx.json node --import tsx/esm runtime/tmp/explore/e5-dirty-home-ops/probe1-dirty-corrupt-large-home.ts`（Test 1A & 1D）实测：
   - 向隔离 home 的 `shared/matters.json`、`dispatches.json`、`shared/conflicts.json`、`shared/memory-proposals.json` 写入截断 JSON；
   - `new CabinetHostService(ctx, { dataDir, deskDir })` 全程 `logs: []`（零告警），`getMatters().length === 0`；
   - 调用一次 `host.commitMatter(newMatter)` 后，原 `matters.json` 字节被彻底覆写清空（`contains old corrupt bytes?: false`）；
   - 调用 `remember_preference`（冲突分支 + 正常应用分支）后，原 `conflicts.json` 与 `memory-proposals.json` 均被直接覆写清空（均为 `false`），无任何 `.bak` 留存；
   - 大 home 实测（Test 1D.4）：500 条专事新增 1 条后 `mattersCache.length=501`，而磁盘 `onDisk.length=200`。
2. 运行 `node --import tsx runtime/tmp/explore/e2-routes-concurrency/probe-02-routes-security-and-mutations.ts`（CASE 6）实测：
   - 对损坏的 `shared/memory-proposals.json` 调用 `POST /api/cabinet.pin-memory` 直接返回 HTTP `200 ok: true` 并覆写销毁原文件（而同一文件中的 `handleMemoryProposal` 遇损坏却返回 HTTP `500`，同一服务前后矛盾）。

## 根因（读码确认）

1. [service.ts:247-262](../../packages/dsh-smart-assistant/src/host/service.ts#L247-L262)：`reloadMattersAndBindings` 在 `loaded.kind !== 'ok'` 时无日志地置 `this.mattersCache = []`；随后 `commitMatter` 直接 `saveMatters(this.dataDir, next)` 覆写原文件，且未同步按 `saveMatters` 的 `MAX_MATTERS` 裁剪内存 `this.mattersCache`。
2. [roster-bridge.ts:209-219, 431-437](../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L209-L219)：启动加载 `loadDispatchRecords` 遇 `corrupt` 无告警，后续 `persistDispatches()` 直接覆写。
3. [brain-hooks.ts:255-256, 300-309, 500-542](../../packages/dsh-smart-assistant/src/host/brain-hooks.ts#L255-L256) 与 [cabinet-routes.ts:904-916](../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L904-L916)（`handlePinMemory`）：统一写成 `loaded.kind === 'ok' ? [...loaded.value] : []` 并立即调用 `saveMemoryProposals` / `saveConflicts` 覆盖磁盘。
4. `cabinet-core` 的 [matters.ts:160-163](../../packages/cabinet-core/src/roster/matters.ts#L160-L163)、[dispatches.ts:88-91](../../packages/cabinet-core/src/roster/dispatches.ts#L88-L91)、[routines.ts:141-143](../../packages/cabinet-core/src/roster/routines.ts#L141-L143)、[proposals.ts:311-314](../../packages/cabinet-core/src/brain/proposals.ts#L311-L314)、[conflicts.ts:79-81](../../packages/cabinet-core/src/brain/conflicts.ts#L79-L81) 均无损坏备份或拒写守卫。

## 复现

1. 运行 `TSX_TSCONFIG_PATH=tsconfig.tsx.json node --import tsx/esm runtime/tmp/explore/e5-dirty-home-ops/probe1-dirty-corrupt-large-home.ts`，观察 Test 1A（零日志启动 + 写入即销毁原损坏文件内容）与 Test 1D.4（`mattersCache=501` vs `onDisk=200`）。
2. 运行 `node --import tsx runtime/tmp/explore/e2-routes-concurrency/probe-02-routes-security-and-mutations.ts`，观察 CASE 6：`POST /api/cabinet.pin-memory` 在损坏文件上返回 `200` 并覆写原文件。

## 修复方案（选定）

- **方案 A（推荐：隔离备份 + `warn` 告警 + 内存与磁盘截断水位对齐）**：在 `cabinet-core` 侧车 `save*` 写入前检查目标文件是否存在且当前无法合法解析，若是则先原子拷贝备份至 `<file>.corrupt.<timestamp>.bak` 再写新内容；所有宿主加载点在 `loaded.kind === 'corrupt'` 时必打 `warn` 日志并暴露进 `/cabinet-diagnostics`；同时 `commitMatter` 将 `this.mattersCache` 与 `saveMatters` 截断结果保持一致。优点：不因单侧车损坏瘫痪系统，同时绝不静默销毁可抢救数据。
- **方案 B（严格 fail-loud 拒写，与 `saveCabinetManifest` 一致）**：`save*` 与 `handlePinMemory` 遇现有磁盘文件 `corrupt` 时直接抛错 / 返 `500` 拒绝覆写，待人工修复或清除后恢复写入。缺点：单一非关键侧车损坏会阻断对应新写入直至人工介入。

## 修好定义

1. 任何侧车 JSON（`matters.json`、`dispatches.json`、`routines.json`、`memory-proposals.json`、`conflicts.json`）在解析失败后被写入时，原文件先改名为 `<name>.corrupt-<epoch>` 保留，不再无痕覆写。
2. 健康或缺失的侧车不会被误备份（不产生 `.corrupt-*` 噪声）。
3. 测试：损坏 `matters.json`/`memory-proposals.json` → 写入后新表可读且旧字节在备份里；健康表二次写入无备份。

## 验收证据

- 代码：`cabinet-core` 新增 `quarantineCorruptFile`；`saveMatters` / `saveDispatchRecords` / `saveRoutines` / `saveMemoryProposals` / `saveConflicts` 在写入前用各自 loader 复读，非 `ok`/`absent` 就把原文件改名成 `<name>.corrupt-<epoch>` 再写。
- 单测：`tests/core/bug-154-sidecar-quarantine.spec.ts`（损坏 matters → 备份保留原字节、新表可读；健康 proposals 二次写入零备份；损坏 proposals 同样备份）。
