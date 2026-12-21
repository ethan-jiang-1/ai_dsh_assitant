---
status: 排查中
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-809：待确认 knowledge 提案 confirm 时丢失 `supersedeStemSibling`：旧版不归档，记录仍声称已 supersede

> 严重级别：P2（pending→confirm 后新版入库但旧版仍在 `shared/knowledge/` 可被 kb_search 检索，`supersededRelPath` 仍指向旧文件而 `archivedRelPath` 为空；proposal summary 的「将归档旧版」落空）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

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
