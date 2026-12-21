---
status: 已修
severity: P1
opened: 2026-12-21
source: audit
---

# BUG-785：待确认 `ingest-deliverable` confirm 时丢失 sourceCoordinate：actionUrl 的 slug 恒为 present，多个 pending 确认互相覆盖

> 严重级别：P1（`confirm:false` 的 HTTP ingest 生成 pending 提案，提案里不存 sourceCoordinate；确认时只传 sourceRef=actionUrl → slugify 叶子恒为 `present` → 第二个确认把第一个覆盖）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r3-knowledge-core.spec.ts + tests/host/round4-r3-knowledge-ingest.spec.ts 32/32 绿（修前 26 红） ｜ 去向：none

## 抓法

Round-3 修复邻格（BUG-658 的 slug 去重）：走 `confirm:false` 两步路径 vs 直接 `confirm:true` 对拍。

```
pnpm exec tsx runtime/tmp/scratch/round4/knowledge/probe-pending-confirm-slug.ts
```

## 现象与现场证据

```
slug(actionUrl): "present"
a target: .../knowledge/README.md
b target: .../knowledge/README.md
same target: true
b.supersededRelPath: README.md
alpha payload survived: false
direct same target: false
```

- `growth-routes.ts:152-165` 的 sourceRef = actionUrl（`api/present.open?...`），sourceCoordinate = resolved.absPath。
- `growth-coordinator.ts:879-893` 的 confirm 分支只传 `sourceRef: target.sourceRef`（无 sourceCoordinate）；`growth-coordinator.ts:700-708` 创建时传 sourceCoordinate。
- `core/types.ts:157-210` 的 GrowthProposalRecord 没有 sourceCoordinate 字段（只有 sourceFileName/sourceKind/sourceRef）。
- 相反证据：`tests/host/ingest-entry-point-parity.spec.ts` 只比较「直接 confirm」两条入口，不覆盖 confirm:false 的 pending 路径。

## 根因（读码确认）

- pending 提案没有保存 sourceCoordinate；confirm 时只能拿 actionUrl 当 sourceRef，URL 叶子 `present.open` 被当文件名 → 所有 pending 交付物共享 slug `present`。

## 复现

1. HTTP `action: 'ingest-deliverable', confirm: false` 为两个不同交付包（各有 README.md）各生成一个 pending 提案。
2. 依次 `POST /api/cabinet.growth {action:'resolve', id, decision:'confirm'}`。
3. 两个 README 的 writtenRelPath 相同（`.../knowledge/README.md`），第二个把第一个归档。

## 修复方案（候选，未选定）

- 方案 A：`GrowthProposalRecord` 加 `sourceCoordinate?: string`，创建时保存、confirm 时回传（代价：类型/序列化字段增加，旧提案回退）。
- 方案 B：confirm 时从 actionUrl 解析回交付坐标（代价：引入路由层依赖，旧 URL 失效时 404）。
- 方案 C：`sourceSlug` 对 URL 输入取路径 + 父目录信息或始终加 sourceRef 的 hash6 后缀（代价：改已落盘文件名，需迁移）。

## 修好定义

- **值域**：`GrowthProposalRecord.sourceCoordinate` 为可选字符串：有坐标时创建即持久化、confirm 原样回传；旧提案缺字段时回退到 `sourceRef`。`it('BUG-785 value: pending ingest-deliverable keeps sourceCoordinate and two confirmations do not overwrite each other')`。
- **表示**：pending → confirm 与直接 confirm:true 对同一交付物落到同一路径（同一坐标同一 slug）。同一条测试。
- **时序**：持久化后重新载入提案（模拟重启）仍带 sourceCoordinate；同一来源 v2 confirm 仍归档旧版。`it('BUG-785 timing: confirm after reload uses the stored sourceCoordinate and same-source v2 supersedes')`。
- **相反证据**：`tests/host/ingest-entry-point-parity.spec.ts`「S4 knowledge ingest entry points agree」与 `tests/host/knowledge-ingest-seams.spec.ts`「BUG-658 …」继续绿（直接 confirm 的既有行为不改）。

## 修复落地（2026-12-21）

- **根因复核**：现行 `growth-coordinator.ts` 的 pending 记录 `sourceRef` 实为 `sourceAbsPath`（不是 probe 注释说的 actionUrl），所以 README 靠旧父目录特判侥幸不撞；真正丢失的是 `sourceCoordinate`：非 README 同名文件（如 report.md）confirm 时两个来源共享 slug 互覆。
- **变更**：`packages/dsh-smart-assistant/src/core/types.ts`：`GrowthProposalRecord` 增可选 `sourceCoordinate`；`packages/dsh-smart-assistant/src/host/growth-coordinator.ts`：创建 pending 记录时持久化、confirm 调 `ingestFileIntoKnowledgeDir` 时回传（旧提案缺字段仍回退 `sourceRef`）。
- **回归**：`tests/host/round4-r3-knowledge-ingest.spec.ts`：`BUG-785 value/timing`（2 条）。修前红（proposal.sourceCoordinate 为 undefined；确认后 target 相同）→ 修后绿。相邻：host 32/32、`knowledge-ingest-seams` 9/9、`ingest-entry-point-parity` 1/1。
- **残余风险**：修复前落盘的 pending 提案无 `sourceCoordinate`，confirm 走 `sourceRef`（现为绝对路径，含 784 的目录语境）仍可区分同名文件；无其他已知缺口。
