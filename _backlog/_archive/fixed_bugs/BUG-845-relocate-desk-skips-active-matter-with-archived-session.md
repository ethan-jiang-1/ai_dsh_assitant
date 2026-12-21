---
status: 已修
severity: P2
opened: 2026-12-21
source: audit
---

# BUG-845：`relocateDeskDir` 把「会话已归档但事项未归档」的 active matter 过滤掉，仍放行搬家（合同要求全部未归档专事阻止）

> 严重级别：P2（seat-lifecycle.ts:580-586 的 liveMatters 过滤多了 `!archivedSessionIds.has(m.sessionId)`；archiveSession 后 matter 仍 active，relocateDeskDir RESOLVED，随后异步才 archived）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/host/round4-r8-*.spec.ts 12/12 绿（修前 12 红） ｜ 去向：none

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

## 修好定义

> 回归落点：`tests/host/round4-r8-host-misc.spec.ts`

- **值域**：matter active + session archived（窗口）必须阻止；matter archived 才放行；matter active + session 正常阻止。`it('BUG-845 relocateDeskDir blocks active matter whose session is archived')` 覆盖 archived-session 窗口与归档后放行。
- **表示**：liveMatters 只看 `m.status !== 'archived'`，不再用 session 维度 `archivedSessionIds` 近似 matter 归档。同测试。
- **时序**：原生 archiveSession → 异步 closeAndArchiveMatter 完成前 relocate 必须拒绝（deskDir 不变）；matter 归档后 relocate 成功。同测试。
- **相反证据**：`tests/host/cabinet-service-contracts.spec.ts` 的 `BUG-648: relocateDeskDir blocks unloaded cold active matters persisted on disk and unblocks once archived`；`docs/contracts/data-model.md` §三。

## 修复落地（2026-12-21）

- **变更**：`packages/dsh-smart-assistant/src/host/seat-lifecycle.ts` — `liveMatters` 只看 `m.status !== 'archived'`（删掉 `archivedSessionIds` 条件），并把该检查前移到 `reconcileActiveMatters()` 之前（否则 reconcile 会先把 archived-session 的 active matter 自动归档、照样放行）。
- **回归**：`tests/host/round4-r8-host-misc.spec.ts` → `BUG-845 relocateDeskDir blocks active matter whose session is archived`。修前红：`expected 'timeout' to contain 'rejected:'`（`pre-fix-red-845-fast.log`，旧代码放行后卡在挂起的 consolidate）；修后绿：`Tests 12 passed (12)`（`post-fix-green2.log`）。
- **相邻 suite**：同 BUG-834 的三组 host suite（55 + 22 + 13 全绿）与 host typecheck。
