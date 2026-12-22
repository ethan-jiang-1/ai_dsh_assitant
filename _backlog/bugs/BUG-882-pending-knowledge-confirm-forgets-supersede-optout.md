---
status: 排查中
severity: P2
opened: 2026-12-22
source: contract
---

# BUG-882：待确认 knowledge 提案忘记创建时 `supersedeOld:false`：确认（无 edits）仍把旧版 sibling 归档

> 严重级别：P2（创建期显式 `supersedeOld:false` 的 pending 提案，确认时不带 edits 仍按默认 supersede 归档旧文件）｜发现：2026-12-22（Round-5 对抗审计）｜状态：排查中

## 抓法

Round-5 host 时序/选项持久化探针：`ingestKnowledgeFile({confirm:false, supersedeOld:false})` 造 pending，再 `resolveProposal(id, 'confirm')`（无 edits），看旧文件是否被归档。

```
pnpm exec tsx runtime/tmp/scratch/round5/host/probe-pending-supersede-optout.ts
```

## 现象与现场证据

```
created: status=pending supersedeOld=false
created: old still exists=true
created: proposal.supersededRelPath=quarterly-report.md
confirm(no edits): ok=true
confirm: record.archivedRelPath=shared/knowledge/.archive/2026-12-22T04-21-59-057Z-quarterly-report.md
after confirm: old still exists=false
```

- 源码：`packages/dsh-smart-assistant/src/host/growth-coordinator.ts:908` 在 pending→confirm 分支用 `edits?.supersedeOld !== false` 决定 `supersedeStemSibling`；创建期的 `input.supersedeOld` 只在 apply-now 分支（`:725`）被消费，`:742-770` 写入 pending 记录时只存 `supersededRelPath` 快照、不存该 flag。工具 schema `:1130` 明确把 `supersedeOld` 作为调用方选项（「Archive older same-topic file to .archive/ (default true)」）。
- 合同：`docs/contracts/data-model.md:17` 的 supersede 语义；BUG-809 修复后 pending→confirm 默认 supersede（回归 `tests/host/round4-r5-dream-growth-host.spec.ts:420` 只覆盖 `resolveProposal(id,'confirm',{supersedeOld:false})`，没覆盖「创建时 false → 确认无 edits」）。

## 根因（读码确认）

`supersedeOld` 的创建期选择没有随 pending 记录持久化；确认分支只能看到 `edits`（缺省 undefined）→ 默认按 true 走 supersede。

## 复现

1. 种 `shared/knowledge/quarterly-report.md`（OLD）与 inbox 新文件 `quarterly-report-v2.md`（NEW）。
2. `growth.ingestKnowledgeFile({..., confirm:false, supersedeOld:false})` → `status=pending`，旧文件还在。
3. `growth.resolveProposal(proposal.id, 'confirm')`（无 edits）→ 期望旧文件仍在；实际 `quarterly-report.md` 被移进 `.archive/`。

## 修复方案（候选，未选定）

- 方案 A：在 `GrowthProposalRecord` 持久化创建期 `supersedeOld`，confirm 取 `edits?.supersedeOld ?? target.supersedeOld ?? true`。代价：新持久字段要加校验/加载/往返与预览展示。
- 方案 B：把 `supersedeOld` 定为 confirm-time-only（创建期忽略并在 schema/UI 说明）。代价：改变已文档化的调用方契约。
- 方案 C：确认时只归档创建期快照的 `supersededRelPath`，除非 `edits.supersedeOld === true`。代价：错过创建后新增的 sibling，但兑现创建期 false 且预览真实。
