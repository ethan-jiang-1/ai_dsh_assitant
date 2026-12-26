---
status: 已结
opened: 2026-12-26
closed: 2026-12-26
---

# 收口：Wave 2（M1）左头 4 个可辨识联合、无死锁写锁与严格 HTTP/Telemetry 契约

> 立卡：2026-12-26 ｜ 状态：已结（做现在 · S1+S2 全量落地并通过独立 fresh-context 4-shot 对抗审阅，4 项发现已原地修绿） ｜ 类型：Task ｜ 毕业：做现在 ｜ 审查：agent（fresh-context 4-shot，抓出并修复 `deleteRoutine` 定时任务竞态、4 处工具枚举静默回退、`reopenMatterLocked` await 后重读 + `seen` 进锁与 3 处测试假绿） ｜ 去向：none ｜ 可关闭：是

## 外部结果三要素

- **触发**：[M1 深度研究](../../research/261226-shape-data-and-evals/261226-01-left-end-schema-and-state.md) 已完成 4 个高频扁平类型的全仓引用审计、3 处 `withBrainWriteLock` 非重入死锁排雷与病毒式品牌 ID 成本量化；Wave 1（M3）Eval 与门禁底座已归档就位。
- **用户/维护者得到**：① `GrowthProposalRecord`（4 分支可辨识联合，JSON/lifecycle 边界保留前向兼容未知 `kind` 仅允许 `dismiss`）、`RoutineScheduleSpec`、`DeskPathValidation`、`DreamRequestOutcome` 4 处高痛点类型升级为编译期防非法状态的可辨识联合，消除内部重复判空与防御回退；② `matters.json`（独立键 `'matters:all'` + `reopenMatterLocked` + `seen` 进锁 + `closeAndArchiveMatter` 巩固置锁外）与 `routines.json`（严格两级无死锁锁序 `'routines:sync'` → `'routines:all'` + `runSyncRoutineSchedulesLocked`）全部串行化写入无跨 `await` 丢写、无重入死锁且无定时任务误删竞态；③ `growth-telemetry.json` 损坏时 4 个 mutator 返回 `ReadResult`、HTTP `/api/cabinet.growth` 返回 `409 telemetry_corrupt` 而非假 `200 ok: true`，HTTP 路由（`pin-memory` / `ingest-deliverable` / `ingest-inbox`）与 4 个模型工具（`remember_preference` / `revise_memory` / `propose_skill` / `ingest_knowledge`）对非法 `targetFile`/`scope`/`mode`/`classification` 严格拒收；④ `atomicWriteFileSync` 支持 `Uint8Array` 且 `ingestFileIntoKnowledgeDir` 迁入单次读入 + 原子写（消除 hash-vs-copy TOCTOU），不碰病毒式品牌 ID（1,805 处调用已正式否决）。
- **完成条件**：S1–S2 全部通过验收标准与独立 fresh-context 4-shot 对抗审阅，零 Rung 5 金样扰动（`defineTool` `enum` 留待 M2-B 统筹），本卡同变更归档。

## 已知与未决

- **历史 ADR 与否决边界核对**：严守硬规则 8（核心零新第三方包，不引 Zod）；严守 [`docs/contracts/data-model.md`](../../../docs/contracts/data-model.md) `:14` 未来 `kind` 前向兼容（未知 `kind` 仍可读且仅允许 `dismiss`）；不改造病毒式品牌 ID（1,805 处引用已否决）。
- **关键实证与修正记录**：
  1. TypeScript 判别联合要求所有分支 `kind` 均为字面量单元类型；故 `GrowthProposalRecord` 收口为 4 分支判别联合，而 `isGrowthProposalRecord` 与 `allowedGrowthActions` 在 JSON/lifecycle 边界维持 `typeof r.kind === 'string'` 前向兼容（`memory-boundaries.spec.ts` 未来 `kind` 仅可 `dismiss` 实测通过）。
  2. `RoutineCoordinator` 采用严格两级无死锁锁序 `'routines:sync'`（外层，串行化所有 `ctx.schedule` RPC 含 `deleteScheduleById`）→ `'routines:all'`（内层，仅包短同步盘写），兼顾 `createRoutine({ enabled: false })` 不被外部 RPC 阻塞与 `deleteRoutine` / `createRoutine({ enabled: true })` 零定时任务竞态。
  3. 同步提取 `loadRoutinesOrThrow()` 顺带清除 `checks/gates/fail-open-collapses.baseline.json` 中 3 处历史 fail-open 折叠。

## 验收标准

1. **S1（4 个可辨识联合）**：`GrowthProposalRecord`、`RoutineScheduleSpec`、`DeskPathValidation`、`DreamRequestOutcome` 升级为可辨识联合；清理 `routines.ts` / `cards.tsx` / `routine-coordinator.ts` 冗余判空；全仓 5/5 `pnpm typecheck`、`pnpm lint`、`pnpm dup` 及 15 套测试全绿。
2. **S2（无死锁写锁 + Telemetry 409 + HTTP/工具严格枚举 + 知识入库原子写）**：`matters`（`'matters:all'` + `reopenMatterLocked`）与 `routines`（`'routines:sync'` → `'routines:all'`）并发 RMW、定时删除竞态与跨锁调用实测无死锁、无丢写；`growth-telemetry.json` 损坏时 mutator 返回 `ReadResult` 且 `/api/cabinet.growth` 返回 `409`；HTTP 与 4 个模型工具对非法枚举严格拒收；`ingestFileIntoKnowledgeDir` 走原子写；独立 fresh-context 4-shot 对抗审阅 4 项发现全修绿。

## 切片台账

| 片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| S1 | 4 个可辨识联合（`GrowthProposalRecord` / `RoutineScheduleSpec` / `DeskPathValidation` / `DreamRequestOutcome`） | 完成 | `pnpm build`、`pnpm typecheck` 5/5、`pnpm lint` 0、`pnpm dup` 0、10 套 spec 118/118 |
| S2 | `matters`/`routines` 无死锁写锁 + `telemetry` 损坏 409 + HTTP/工具严格枚举 + 入库原子写 + 4-shot 对抗审阅修复 | 完成 | 独立 4-shot 对抗审阅抓出并修复 4 项（P1×1/P2×2/P3×1）；`pnpm build`、`pnpm typecheck` 5/5、`pnpm lint` 0、`pnpm dup` 0、Gate 2 PASS（−3 fail-open collapses）、15 套 spec 186/186 |
