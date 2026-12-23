---
status: 排查中
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-984：`validateDeskDir` 放行 `<dshHome>/attachments`、`<dshHome>/agents` 与 `<dshHome>/.credentials` 作为工作台

> 严重级别：P1（违反 `security.md` §1.2（DSH 运行态目录非数据根）与 §1.1（`.credentials*` 硬拒））｜发现：2026-12-23（Round-7 对抗审计 · Squad 3 · Roster/Store）｜状态：排查中

## 抓法
`pnpm exec tsx -e` 实跑 `validateDeskDir` 探针 `PROBE F` & `PROBE P`。

## 现象与现场证据
- `validateDeskDir('<dshHome>/attachments', ctx)` → `{ ok: true, warnings: [] }`
- `validateDeskDir('<dshHome>/agents', ctx)` → `{ ok: true, warnings: [] }`
- `validateDeskDir('<dshHome>/.credentials', ctx)` → `{ ok: true, warnings: [] }`

## 根因（读码确认）
`packages/dsh-smart-assistant/src/core/roster/store.ts:626-634` 的 `forbiddenRoots` 只列了 `<dshHome>/sessions`、`~/.ssh`/`~/.aws`/`~/.gnupg`、`packageDir` 与 `<cabinetHome>` 保留子目录，漏了 `attachments`、`agents` 与 `.credentials*`。

## 复现
1. 调用 `validateDeskDir(join(dshHome, 'attachments'), { dshHome, userHome, dataDir: join(dshHome, 'cabinet') })`。
2. 对 `attachments`、`agents`、`.credentials` 均返回 `{ ok: true, warnings: [] }`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：在 `validateDeskDir` 补齐 `attachments`、`agents`、`.credentials*` 并复用 `ifc/paths.ts` 的 `credentialSegmentOf`/`SENSITIVE_USER_ENTRIES`。（代价：零误伤正常工作台，精准补齐合同缺口。）
- 方案 B：拒绝 `<dshHome>` 内除 `<cabinetHome>/desk` 外的一切子目录作为工作台。（代价：最严格，需确认既有测试未在 `<dshHome>` 内放自定义 desk。）
