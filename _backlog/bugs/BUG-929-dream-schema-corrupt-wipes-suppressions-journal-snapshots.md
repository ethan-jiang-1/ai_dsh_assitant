---
status: 排查中
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-929：dream/schema.ts 损坏/异常时静默清空 90 天屏蔽、审计 journal 与 apply 备份快照

> 严重级别：P1（损坏 fail-open / 审计与备份丢失）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：排查中

## 抓法
读码审计 `packages/dsh-smart-assistant/src/core/dream/schema.ts:454-469,487-503,562-586`。

## 现象与现场证据
- `addDreamSuppression`（`:454-469`）：`loaded.kind === 'ok' ? loaded.value : []`，遇单条坏记录即清空既有 90 天屏蔽并复活已忽略建议。
- `readDreamJournal`/`appendDreamJournal`（`:487-503`）：读错或单行损坏即丢行/回 `[]`，下次追加覆写销毁审计链。
- `pruneDreamRetention`（`:562-586`）：损坏的 `applies/` 记录被静默跳过，导致其引用的 `beforeSnapshot` 不在保留集而被 `rmSync` 删除。

## 根因（读码确认）
- 三个持久化辅助函数均在非 `ok` 时静默回退空集并继续执行破坏性写入/清理。

## 复现
1. 在 `shared/dream/suppressions.json` 或 `applies/` 放入一条损坏 JSON 后调用 `addDreamSuppression` 或 `pruneDreamRetention`。

## 修复方案（候选，未选定）
- 方案 A：三处均改为遇非 `ok`（非 `missing`）即 fail-closed 跳过破坏性覆盖/删除（`journal` 采用纯 `appendFileSync`）（代价：极小）。
- 方案 B：保留跳过策略但写前先备份（代价：仍会丢运行态屏蔽与快照）。
