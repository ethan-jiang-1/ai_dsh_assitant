---
status: 修复就绪
severity: P2
opened: 2026-12-01
---

# BUG-132：`pnpm diagnose --cabinet` 只追 `chief.currentSessionId` 单根，100% 漏检从「分话题 (`话`)」发起的全部专事并误报 `none (clean)`

> 严重级别：P2（端到端诊断工具失明级）｜发现：2026-12-01（端到端工具实跑 `pnpm diagnose --cabinet` 核查）｜状态：修复就绪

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
