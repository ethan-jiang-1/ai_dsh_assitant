---
status: 已修
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-809：待确认 knowledge 提案 confirm 时丢失 `supersedeStemSibling`：旧版不归档，记录仍声称已 supersede

> 严重级别：P2（pending→confirm 后新版入库但旧版仍在 `shared/knowledge/` 可被 kb_search 检索，`supersededRelPath` 仍指向旧文件而 `archivedRelPath` 为空；proposal summary 的「将归档旧版」落空）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r5-*.spec.ts + tests/host/round4-r5-*.spec.ts 27/27 绿（修前 25 红） ｜ 去向：none

## 抓法

时序轴：apply-now（confirm:true）分支传了 `supersedeStemSibling: true`，但 resolveProposal 的 confirm 分支（`:857-894`）没传；实跑 pending→confirm。

```
pnpm exec tsx runtime/tmp/scratch/round4/growth-dream-memory/probe-supersede.ts
```

## 现象与现场证据

```
proposal summary: 待确认存入全员共享库（1 个章节块，将归档旧版 quarterly-report.md）
dir before confirm: governance-standards.md, index.yaml, quarterly-report.md
confirm ok: true applied
record.supersededRelPath after confirm: quarterly-report.md
record.archivedRelPath after confirm: undefined
dir after confirm: governance-standards.md, index.yaml, quarterly-report-v2.md, quarterly-report.md
old file still exists in live dir: true
```

- `host/growth-coordinator.ts:857-894` 的 confirm 分支未传 `supersedeStemSibling`、也未读 `edits.supersedeOld`；`:694-716` 的 apply-now 分支才传 `supersedeStemSibling: true`。
- `host-fs-gateway.ts:461` 只有 `input.supersedeStemSibling === true` 才归档旧版。
- 相反证据：`v6-slice2-growth-coordinator.spec.ts:118-160` 的归档断言走 `confirm:true`，没测 pending→confirm。

## 根因（读码确认）

- 两条 ingest 路径参数漂移：confirm 分支漏传 supersede；record 的 supersededRelPath 是创建时快照，confirm 后未刷新 → 记录与磁盘不一致。

## 复现

1. `createMiniDream()`；共享知识目录写入旧文件 `quarterly-report.md`。
2. `growth.ingestKnowledgeFile({ fileName:'quarterly-report-v2.md', confirm:false, scope:'shared', ...})` → pending 且 supersededRelPath 指向旧文件。
3. `growth.resolveProposal(id, 'confirm')` → 旧文件仍在 live 目录、无 `.archive/`、archivedRelPath undefined、supersededRelPath 未清。

## 修复方案（候选，未选定）

- 方案 A：confirm 分支补传 `supersedeStemSibling: edits?.supersedeOld !== false` 并把 res.supersededRelPath 写回 record；未归档时清旧字段（代价：edits.supersedeOld 生效）。
- 方案 B：把「计算 supersede → 调 ingest → 写 record」抽成共享 helper，两条路径共用（代价：改动面更大）。

## 修好定义

- **值域**：pending→confirm（`edits` 省略）必须像 apply-now 一样归档旧版：旧文件离开 live 目录、进 `.archive/`，record 的 `supersededRelPath`/`archivedRelPath` 与磁盘一致。回归：`BUG-809 value: confirming a pending knowledge proposal archives the superseded stem sibling`。
- **表示**：`edits.supersedeOld === false` 时不归档，且 record 清掉创建时快照的 `supersededRelPath`（不得再声称已 supersede）。回归：`BUG-809 representation: confirm honors edits.supersedeOld=false and clears the stale supersede claim`。
- **时序**：pending→confirm 只归档一次；已 applied 再 confirm 被 409 拒绝，`.archive/` 不重复增长。回归：`BUG-809 timing: pending → confirm archives the old version exactly once and a second confirm is refused`。
- **相反证据**：`tests/host/v6-slice2-growth-coordinator.spec.ts` 的 `ingests readable documents with .archive/ superseding and honestly refuses unextractable scanned PDFs`（apply-now 归档）与 `BUG-651: enforces monotonic growth proposal FSM (409 on dismiss applied / double confirm) and honors principal ingest-deliverable scope honestly`（重复确认 409）保持绿。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/host/growth-coordinator.ts` 的 `resolveProposal` knowledge-confirm 分支：向 `ingestFileIntoKnowledgeDir` 补传 `supersedeStemSibling: true`（受 `edits?.supersedeOld !== false` 控制），并在构造 `nextRec` 时先剥掉创建期的 `supersededRelPath`/`archivedRelPath` 再按 `res` 实际结果写回。
- 回归：`tests/host/round4-r5-dream-growth-host.spec.ts` 的 `BUG-809 value/representation/timing` 3 条。修前红：3 条全红（confirm 后旧文件仍在 live、`archivedRelPath` undefined、`supersededRelPath` 仍指向旧文件）；修后绿（27/27）。
- 相邻 suite：同 BUG-806 全量复跑（core 23/23、host 22/22、routes/brain 81/81、R3 27/27）。
