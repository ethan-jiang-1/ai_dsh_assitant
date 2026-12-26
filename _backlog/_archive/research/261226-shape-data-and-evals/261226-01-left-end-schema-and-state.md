---
topic: 左头数据建模、边界校验与并发持久化盘点
intent: 量化本仓核心领域类型、边界解析、fail-open 写路径与共享账本并发债，给出零重包前提下的互斥方案与 promote 判据
---

# M1 · 左头数据建模、边界校验与并发持久化盘点

> 对照来源：`pstack/_for_coding_agents/05-shape-data-and-evals/input-data-and-schema.md`
> 约束红线：核心运行期仅保留 `yaml` 依赖（硬规则 8，不引入 Zod 等重包）；保持 `<cabinetHome>` 既有磁盘数据升级不破坏（[`docs/contracts/data-model.md`](../../../../docs/contracts/data-model.md)）。

## 一、已有强资产（不重造）

1. **五态边界结果与安全路径**：[`ReadResult<T>`](../../../../packages/dsh-smart-assistant/src/core/safety/result.ts)（`ok | absent | escaped | corrupt | unreadable` + `assertNever`）、[`SafeBoundaryFs`](../../../../packages/dsh-smart-assistant/src/core/safety/fs.ts) 逐段 `lstatSync` 防软链、[`HomeRootPath` / `WorkspaceRootPath` / `RelativePath`](../../../../packages/dsh-smart-assistant/src/core/safety/paths.ts) 品牌路径。
2. **零 `as any` 与严格棘轮**：生产代码 `as any = 0`、`as unknown` 仅剩宿主 5 处（[`unknown-casts.baseline.json`](../../../../checks/gates/unknown-casts.baseline.json)），客户端直接 `import type` 复用 [`src/core/types.ts`](../../../../packages/dsh-smart-assistant/src/core/types.ts) 无第二份领域镜像。
3. **高标准持久态先例**：`shared/dream/` 已实现按实体拆文件（`runs/<runId>.json`、`applies/<opId>.json`、`staging/<runId>.json`、内容寻址 `snapshots/<sha256>.txt`）+ lease + 3 分支崩溃恢复；`cabinet.yaml` 具备 `revision` 乐观锁；`verification-receipts.json` 将核验收据绑定至 `contentSha256`。

## 二、全仓源码实证缺口

### 1. 边界漏验与写路径静默降级（已实锤，优先按 BUG 通道修）

| 站点 | 现象与根因 | 风险等级 | 归属 |
|---|---|---|---|
| [`src/host/brain-hooks.ts`](../../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts) `:122-129, 349, 623, 847-848, 901` | `readSafeUtf8` 绕过 `SafeBoundaryFs` 且 `catch { return '' }`，结果直喂 `remember_preference` / `revise_memory` / `consolidateSessionNow` 写回路径 | **P1（数据覆盖 + 冲突检测绕过）** | 已修归档 [BUG-1092](../../fixed_bugs/BUG-1092-brain-hooks-read-safe-utf8-silently-empties-write-path.md) |
| [`src/host/host-fs-gateway.ts`](../../../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts) `:288-292` · [`src/core/ifc/audit.ts`](../../../../packages/dsh-smart-assistant/src/core/ifc/audit.ts) `:44-48` | `loadReceiptsMap` 零逐条校验直接 `as Record<string, HostVerificationReceipt>`（畸形项在 `:339` 抛 `TypeError`）；`readIfcAuditEntries` 只查 `typeof obj.kind === 'string'`（撒谎型守卫） | **P1（安全与核验边界漏验）** | 已修归档 [BUG-1093](../../fixed_bugs/BUG-1093-verification-receipts-and-ifc-audit-skip-entry-validation.md) |
| [`src/core/roster/dispatches.ts`](../../../../packages/dsh-smart-assistant/src/core/roster/dispatches.ts) `:120-122` · [`src/core/brain/proposals.ts`](../../../../packages/dsh-smart-assistant/src/core/brain/proposals.ts) `:603-605` · [`src/core/brain/conflicts.ts`](../../../../packages/dsh-smart-assistant/src/core/brain/conflicts.ts) `:71-73` | 写回前遇 `escaped` / `unreadable` 仍执行 `quarantineCorruptFile` + 覆写，未像 `saveMatters` / `saveRoutines` / `saveGrowthProposals` 一样 fail-closed 抛错 | **P1（边界逃逸/临时不可读被覆写）** | 已修归档 [BUG-1094](../../fixed_bugs/BUG-1094-ledger-savers-quarantine-instead-of-aborting-on-escaped-or-unreadable.md) |
| [`src/core/growth/telemetry.ts`](../../../../packages/dsh-smart-assistant/src/core/growth/telemetry.ts) `:177, 216, 239` · [`src/host/routes/growth-routes.ts`](../../../../packages/dsh-smart-assistant/src/host/routes/growth-routes.ts) `:260, 354` | `growth-telemetry.json` 损坏时 mutator 静默回落 `EMPTY_TELEMETRY`，HTTP 路由仍返 `200 ok: true` | P2（假成功） | 纳入左头硬化候选 |
| [`src/host/routes/brain-routes.ts`](../../../../packages/dsh-smart-assistant/src/host/routes/brain-routes.ts) `:660` · [`growth-routes.ts`](../../../../packages/dsh-smart-assistant/src/host/routes/growth-routes.ts) `:154, 234` · [`brain-hooks.ts`](../../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts) `:294, 581` · [`growth-coordinator.ts`](../../../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts) `:1168-1170, 1215-1219` | HTTP 路由与 `defineTool` 缺 `enum` 校验，拼错 `targetFile` / `scope` / `mode` / `classification` 静默落默认值而非 400 / schema 拒绝 | P2（静默纠偏） | 纳入左头硬化候选 |

### 2. 扁平大杂烩类型（非法状态可构造）与裸字符串 ID

- **四处最高杠杆的可辨识联合候选**（均逼迫内部写大量防御 `??` / 二次校验）：
  1. `GrowthProposalRecord`（[`src/core/types.ts`](../../../../packages/dsh-smart-assistant/src/core/types.ts) `:145-201`）：45 字段平铺 + 50 行全可选 `isGrowthProposalRecord`；`applySkillProposalOnDisk` 等函数遍布 `proposal.skillSlug ?? ...`、`proposal.writtenRelPath ?? proposal.targetFile ?? ...`。
  2. `RoutineScheduleSpec`（[`src/core/types.ts`](../../../../packages/dsh-smart-assistant/src/core/types.ts) `:334-339`）：扁平 `{ kind; time?; weekdays?; expression? }` 导致 [`routines.ts`](../../../../packages/dsh-smart-assistant/src/core/roster/routines.ts) `:276-315` 二次重验已解析字段。
  3. `DeskPathValidation`（[`src/core/roster/types.ts`](../../../../packages/dsh-smart-assistant/src/core/roster/types.ts) `:207-215`）：`{ ok: boolean; error?; canonicalPath? }` 布尔大杂烩。
  4. `DreamRequestOutcome`（[`src/host/dream-coordinator.ts`](../../../../packages/dsh-smart-assistant/src/host/dream-coordinator.ts) `:81-91`）：4 个独立布尔（`ok / started / queued / skipped`）可同时为真。
- **领域品牌 ID 缺口**：`seatId` / `matterId` / `dispatchId` / `sessionId` 全为裸 `string`；[`src/host/service.ts`](../../../../packages/dsh-smart-assistant/src/host/service.ts) 中 `bindSeatSession(seatId, sessionId, cwd)` 与 `bindSubagentSeat(childSessionId, seatId, matterId)` 参数顺序相反，编译期零防护。
- **客户端 HTTP API 边界**：[`src/client/contract/api.ts`](../../../../packages/dsh-smart-assistant/src/client/contract/api.ts) `:321, 392, 499`（`mutateSeat` / `createRoutine` / `growthOp`）仍以 `Record<string, unknown>` 暴露，而同文件 `DreamActionPayload` 已采用可辨识联合。

### 3. 三头维护 Schema 与棘轮存量债

- 4 份配置（`pack` / `seat` / `tool-policies` / `knowledge-index`）同时手写 `schema/*.schema.json` + `types.ts` + 命令式守卫；[`tests/core/schema-sync.spec.ts`](../../../../tests/core/schema-sync.spec.ts) 目前只用正则对键名集合，不对类型/enum/长度约束。
- 7 份持久 JSON（`matters.json`、`dispatches.json`、`routines.json`、`growth-proposals.json`、`memory-proposals.json`、`conflicts.json`、`verification-receipts.json`）无 `schemaVersion` 信封；`matters.ts` 已出现无版本号内联迁移（`done -> delivered`）。
- 棘轮存量：[`fail-open-collapses.baseline.json`](../../../../checks/gates/fail-open-collapses.baseline.json) 47 处（17 文件）、[`raw-fs-imports.baseline.json`](../../../../checks/gates/raw-fs-imports.baseline.json) 37 文件。

### 4. 共享账本并发与原子写不对称

- `matters.json`（`service.ts:558-599`）与 `routines.json`（`routine-coordinator.ts:582-680` `toggleRoutine` / `createRoutine`）的 RMW 未统一经过 `withBrainWriteLock`，跨 `await` 存在丢写窗口。
- `atomicWriteFileSync` 只 fsync 临时文件不 sync 父目录，且 [`host-fs-gateway.ts`](../../../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts) `:624-634`（`ingestFileIntoKnowledgeDir`）绕过 `atomicWriteFileSync` 直接 `copyFileSync`/`renameSync`。

## 三、两套互斥设计形状（`named data shape`）比对

| 维度 | 方案 A：渐进式类型收紧 + 统一轻量描述子（推荐） | 方案 B：全量重切单实体目录存储 + 完整自研 Schema DSL |
|---|---|---|
| **领域类型** | 先把 4 个高痛点类型（`GrowthProposalRecord`、`RoutineScheduleSpec`、`DeskPathValidation`、`DreamRequestOutcome`）改为可辨识联合；在边界入口（`service.ts` / `matters.ts` / `dispatches.ts`）引入 3–4 个高混用品牌 ID（`SeatId`/`MatterId`/`DispatchId`），不给普通字段乱套品牌（守“最简全函数刹车”） | 全仓所有记录（含 `MatterRecord`、`DispatchRecord`、`MemoryProposalRecord`、`DreamRunRecord`）按状态拆成完整多态联合 + 全字段品牌化 |
| **持久化与并发** | 保持现有 JSON 路径与向后兼容读取（支持裸数组 + `{ schemaVersion: 1, items }` 双读或统一写锁），先为 `matters.json` / `routines.json` 补单域写锁与按记录合并；`ingestFileIntoKnowledgeDir` 迁入 `atomicWriteFileSync` | 把 `matters.json` / `dispatches.json` / `routines.json` / `proposals` 全部迁移为 `shared/dream/` 风格的每实体一文件目录 |
| **Schema 单源** | 保持零新包：在 `src/core/` 抽一个 ~80 行轻量字段描述表（键、类型、enum、必填），同源驱动 `isX` 校验与 `gen-schemas` / `schema-sync` 深度断言，直接删掉几百行重复手写 `isOptionalString` | 引入第三方 Schema 库或写完备 JSON Schema 2020-12 编译器 |
| **取舍评估** | 改面小、零磁盘迁移破坏、立刻消灭防御判空与 M4/M7/M8 高频根因；遵循“只在宽松类型逼你写 `??`/`!` 时才收紧” | 迁移成本与前端/测试改面大，对单机低并发桌面账本过度工程化 |

## 四、做减法清单 & Promote 判据

- **可净删的中间 `How`**：
  - `toRoutineSchedulePayload` 中重复的正则与判空分支；
  - `growth/proposals.ts` 中针对 flat bag 的 `??` 回退链与重复枚举集合（`GROWTH_PRESET_IDS` 等）；
  - `parseJson(text, (v): v is unknown => v !== undefined)` 这类空转透传守卫。
- **Promote 建议**：
  1. 已实锤缺陷先独立走 `BUG-1092` / `BUG-1093` / `BUG-1094` 修复；
  2. 方案 A（4 个可辨识联合 + 路由/工具 `enum` 严格化 + `matters`/`routines` 写锁 + `telemetry` 损坏显式报错 + 写路径 `fail-open` 棘轮清零）打包 promote 为 1 张独立 issue；
  3. **止损判据**：不把 `matters.json`/`dispatches.json` 拆成目录式单实体文件（除非 R8+ 实测出现多进程并发写冲突）。

## 五、实现级深研与排雷记录（2026-12-26）

1. **三处必须提前避开的实施陷阱**：
   - **`GrowthProposalRecord` 未来 `kind` 窄化陷阱**：`data-model.md:14` 与 `tests/core/memory-boundaries.spec.ts:193` 要求未知未来 `kind` 可读且仅允许 `dismiss`。纯 4 分支联合破坏前向兼容，朴素 5 分支 `{ kind: string }` 会破坏 TS 窄化；必须采用不透明 `UnknownGrowthProposalKind = string & { readonly __unknownGrowthProposalKind: unique symbol }` 组成 5 分支联合，且 `GrowthProposalView` 改用交叉类型别名（全仓 94 引用 / 17 文件，客户端仅 3 行需补 `kind === 'skill'` 窄化，磁盘/HTTP 零破坏）。
   - **三处 `withBrainWriteLock` 非重入死锁陷阱**：`withBrainWriteLock(key, fn)` 对同 `key` 不可重入。① `closeAndArchiveMatter` 会调用 `consolidateSessionNow`（持 `'brain:all'`），故 `matters` 必须使用独立键 `'matters:all'`；② `continueMatter` 调用 `reopenMatter`，必须拆内部 `reopenMatterLocked`；③ `toggleRoutine` / `createRoutine` 调用 `syncRoutineSchedules`，必须拆 `'routines:all'` + 内部 `runSyncRoutineSchedulesLocked`（同时可删掉 `deleteRoutine` 的手工轮询循环）。
   - **4 个 `defineTool` 加 `enum` 会改写 Rung 5 金样**：`prompt-snapshots/*.tool-schemas.expected.json` 会发生 diff，须与 `DSH_SNAPSHOT=refresh` 显式统筹，不与零快照扰动切片混做。
2. **明确否决项（实证量化）**：
   - **病毒式领域品牌 ID（`SeatId` / `MatterId` / `DispatchId`）**：全仓合计 1,805 处引用（`seatId` 761 / 116 文件、`matterId` 643 / 69 文件、`dispatchId` 401 / 37 文件），改造成本远高于收益，**正式否决**；`service.ts` 的 `bindSeatSession` / `bindSubagentSeat` 倒置参数改用具名对象即可零污染防错。
3. **棘轮细节确认**：`readSafeUtf8` 因用裸 `try/catch` 不在 `fail-open-collapses.baseline.json` 中，删掉后可直接从 `raw-fs-imports.baseline.json` 摘除 `brain-hooks.ts` 整文件；替换读路径时须写 `read.kind === 'absent' ? '' : read.content`，避免触发 M4 三元折叠棘轮。
4. **最终分档**：
   - **立即执行**：`BUG-1092` + `BUG-1093` + `BUG-1094` 共享机制成组 L1 修复（`assertLedgerWritableOrQuarantine` + 删除 `readSafeUtf8` + `loadReceiptsMap`/`readIfcAuditEntries` 全字段守卫）。
   - **可 Promote（95%+ 信心）**：4 个可辨识联合 + `matters`/`routines` 无死锁写锁 + `telemetry` 损坏显式 409 + HTTP 400 严格枚举（`defineTool` `enum` 单独统筹金样刷新）。
