---
status: 排查中
severity: P1
opened: 2026-12-21
source: audit
---

# BUG-785：待确认 `ingest-deliverable` confirm 时丢失 sourceCoordinate：actionUrl 的 slug 恒为 present，多个 pending 确认互相覆盖

> 严重级别：P1（`confirm:false` 的 HTTP ingest 生成 pending 提案，提案里不存 sourceCoordinate；确认时只传 sourceRef=actionUrl → slugify 叶子恒为 `present` → 第二个确认把第一个覆盖）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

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
