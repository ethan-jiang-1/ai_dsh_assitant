---
status: 排查中
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-845：`relocateDeskDir` 把「会话已归档但事项未归档」的 active matter 过滤掉，仍放行搬家（合同要求全部未归档专事阻止）

> 严重级别：P2（seat-lifecycle.ts:580-586 的 liveMatters 过滤多了 `!archivedSessionIds.has(m.sessionId)`；archiveSession 后 matter 仍 active，relocateDeskDir RESOLVED，随后异步才 archived）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

时序：开 matter → archiveSession（matter 仍 active）→ relocateDeskDir，看是否放行。

```
TSX_TSCONFIG_PATH=tsconfig.tsx.json pnpm exec tsx runtime/tmp/scratch/round4/coordinators/probe-relocate-archived-matter.ts
```

## 现象与现场证据

```
after archiveSession: matter status= active archived? true
relocateDeskDir RESOLVED, outcomes= 1 new desk= .../moved-desk
matter status after relocate= archived
```

- `host/seat-lifecycle.ts:580-586`：`m.status !== 'archived' && !archivedSessionIds.has(m.sessionId)`。
- `host/matter-coordinator.ts:177-191` 的 onWorkspaceArchiveDomainChanged → `void closeAndArchiveMatter(...)` 异步。
- 相反证据：`tests/host/cabinet-service-contracts.spec.ts:226` 的 BUG-648 只覆盖冷态 active matter；data-model §三要求「全部未归档在办专事」阻止。

## 根因（读码确认）

- 过滤把「会话已归档」当作「事项已归档」；而事项归档是异步的，存在窗口。

## 复现

1. 开 matter 得到 active session；`archiveSession` 后读 matter 仍 active。
2. 立即 `relocateDeskDir` → RESOLVED、outcomes=1；随后 matter 才 archived。

## 修复方案（候选，未选定）

- 方案 A：liveMatters 只按 matter.status !== 'archived' 判（去掉 archivedSessionIds 条件）（代价：小）。
- 方案 B：archiveSession 时同步等 matter 归档完成再继续（代价：改异步流程）。
