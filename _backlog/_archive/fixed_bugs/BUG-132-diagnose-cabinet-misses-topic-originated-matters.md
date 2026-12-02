---
status: 已修
severity: P2
opened: 2026-12-01
---

# BUG-132：`pnpm diagnose --cabinet` 只追 `chief.currentSessionId` 单根，100% 漏检从「分话题 (`话`)」发起的全部专事并误报 `none (clean)`

> 严重级别：P2（端到端诊断工具失明级）｜发现：2026-12-01（端到端工具实跑 `pnpm diagnose --cabinet` 核查）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
`pnpm diagnose --cabinet` 本应是复盘多席运行现场与捕捉反模式的离线诊断工具；但在真实 `runtime/harness-home` 上实跑时，它只扫描了老的 11-29 客厅会话（3 个专事），把 12-01 从「分话题 (`话`)」发起的 4 个最新专事（含 `户外Party` 丢失交付目录等故障）完全漏掉，并自信地输出 `--- Diagnostic Smells (0) --- none (clean)`。

## 现象与现场证据

1. 实跑命令 `pnpm diagnose --cabinet`（默认指向 `runtime/harness-home`）：
   - 输出：`=== Cabinet Federated Diagnosis (root=session-e58e2c48-6ed4-4f1f-ae57-f686bd5a89c2) ===`，`TOTAL: sessions=7 matters=3 ... --- Diagnostic Smells (0) --- none (clean)`；
   - 同一时刻 `runtime/harness-home/cabinet/shared/matters.json` 中共有 **7 个未归档专事**，其中最新 4 个（`mtr-d1e5e5b8-a`、`mtr-96a33116-6`、`mtr-b8fad59d-3`、`mtr-bb7dc807-d`）全部源自 `originSessionId: "session-9ccde8f7-0e42-422b-a9a5-f32ea188b596"`（用户点击 `+ 新会话` 产生的 `话` 分话题会话），完全未进入报告。

## 根因（读码确认）

1. [diagnose-probe.mjs:176-184](../../probes/diagnose/diagnose-probe.mjs#L176-L184) 在未显式传 `--session` 时，固定选择 `primarySeat.currentSessionId` 作为唯一 `rootSessionId`；
2. [diagnose-core.mjs:837-840, 1007-1008](../../probes/diagnose/diagnose-core.mjs#L1007-L1008) 的 `summarizeCabinetFederation` 仅纳入 `visited.has(m.originSessionId) || visited.has(m.sessionId)` 的专事，从未把同工作台下的 `primary-topic` 会话及其他未归档活跃专事纳入联邦扫描图。

## 复现

1. 在 `runtime/harness-home`（存在由 `+ 新会话` 产生的 `话` 分话题及由其开立的专事）执行 `pnpm diagnose --cabinet`；
2. 对比报告中 `Matters (N)` 与 `runtime/harness-home/cabinet/shared/matters.json` 的实际未归档专事数；
3. 实际：仅报告 3 条，最新 4 条从分话题发起的专事及对应派单、子席日志全部失踪。

## 修复方案（选定）

- **方案 A（选定）**（`--cabinet` 联邦模式以全活跃专事 + 主理人/分话题多根汇总）：在未指定 `--session` 的 `--cabinet` 模式下，将 `manifest` 主席位与所有活跃 `matters` 关联的 `originSessionId`（含 `primary-topic` 与历史轮转主会话）一并纳入扫描，并在报告头明确列出全部根会话及漏标/草稿/脏摘要类 UX smell。代价：需更新 `tests/checks/` 中 `diagnose` 相关快照断言（若存在）。
- **方案 B（未选，理由见下）**（保留单根默认，但在输出中显著告警「另有 N 个活跃专事未纳入本次根树」并提供 `--all` 开关）：不改变现有单根语义，同时杜绝静默漏检。代价：日常执行 `pnpm diagnose --cabinet` 仍需记得加 `--all` 才能看到完整现场。

## 修好定义

1. 未显式传 `--session` 的 `--cabinet` 模式，根集合 = 主席位 `currentSessionId` + 同工作台 `primary-topic` 会话 + 所有未归档专事的 `originSessionId` / `sessionId`；报告头列出全部根会话。
2. 在含「分话题发起专事」的 home 上实跑，`Matters (N)` 等于 `matters.json` 未归档数；漏标 / 草稿 / 脏摘要类问题给出具体条目，不再输出 `none (clean)`。
3. 显式 `--session` 时单根语义与输出保持不变。
4. 测试：`tests/host/session-diagnose.spec.ts` 增加多根联邦用例（分话题根 + 专事根），断言 1–2。

## 验收证据

- 代码：`diagnose-probe.mjs` 新增 `collectCabinetRoots()`——`--cabinet` 未显式给 `--session` 时，根集合 = 主席位 + 全部绑定席位 + 全部未归档专事的 `sessionId`/`originSessionId` + 同 `deskDir` 的无父根会话（`+ 新会话` 分话题）；`summarizeCabinetFederation` 接受 `rootSessionIds` 多根入队，报告头打印 `roots=N` 与 `ROOTS:` 清单。显式 `--session` 仍是单根。
- 新增三类专事 UX smell（这次一并补上，正是 BUG-125 那类漂移）：`matter-delivered-contradicts-contract`、`matter-delivered-without-deliverables`、`matter-summary-fragment`（空摘要不算，只有「存在但是碎片/元信息」才算）。
- 单测：`tests/host/session-diagnose.spec.ts` 新增多根用例——单根（旧行为）`sessions=1 / matters=0`，多根 `sessions=3 / matters=1` 且三条 smell 全中，文本头含 `roots=2` 与 `ROOTS: …`。
- 实机：`pnpm diagnose --cabinet`（`runtime/harness-home`）由修前 `roots=1 / sessions=7 / matters=3 / none (clean)` 变为 `roots=13 / sessions=20 / matters=7`，从「分话题 (`话`)」发起的 4 个专事及其子席全部入报告，并报出 8 条异味（含一条摘要碎片）。
