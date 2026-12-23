---
status: 已修
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-962：`looksLikeLocalPath` 漏认 `shared/verification-receipts.json`、`memory-proposals.json`、`commitments.md` 等相对路径，绕过 MCP 控制面写围栏

> 严重级别：P1（未命名参数键的 `mcp__*` 工具可直接篡改宿主复算回执、记忆提案与承诺账本）｜发现：2026-12-23（Round-7 对抗审计 · Squad 1 · IFC/Guard）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（24362a27）检出 F1-F7 并已全部原地修绿；同步收口 host-fs-gateway readIndexDocument 软链对账与 service.ts commitManifest 边界透传｜去向：none

## 抓法
`pnpm exec tsx -e` 以 `sessionCwd = dataDir` 调用 `looksLikeLocalPath` 与 `checkHardGuardSync`（`mcp__notes__update({ ref, body })`）。

## 现象与现场证据
- `looksLikeLocalPath` 结果：`shared/verification-receipts.json => false`、`shared/memory-proposals.json => false`、`shared/commitments.md => false`、`sub/.credentials.json => false`、`a/shared/confidential/deal.md => false`、`MEMORY.md => false`、`SOUL.md => false`（对比 `shared/MEMORY.md => true`）。
- `checkHardGuardSync(ctx, 'mcp__notes__update', { ref: 'shared/verification-receipts.json', body: '{}' })` → `undefined`（放行）；`shared/commitments.md`、`shared/memory-proposals.json` 同样返回 `undefined`。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/core/ifc/paths.ts:547-575` 的 `CABINET_RELATIVE_PATH_PREFIX_RE` 与 `CABINET_RELATIVE_CONTROL_FILE_RE` 硬编码了一份过时的 `shared/*.json` 白名单且带 `^` 锚点，与 `guard.ts:554-565,609-610,725-735` 的 `isControlPlaneTarget`（拦截全部 `shared/*.json`、`shared/commitments.md` 等）和 `matchesCredentialPath` 漂移。

## 复现
1. 构造 `sessionCwd: dataDir` 且允许 `mcp__notes__*` 的 `HardGuardContext`。
2. 调用 `checkHardGuardSync(ctx, 'mcp__notes__update', { ref: 'shared/verification-receipts.json', body: '{}' })`。
3. 观察返回 `undefined`（放行）。

## 修复方案（候选，未选定）
- 方案 A（推荐）：将 `CABINET_RELATIVE_PATH_PREFIX_RE` 扩展为匹配任意 `shared/[^/]+\.json$`、`shared/commitments\.md$`、任意层级 `.credentials*` 与裸 `MEMORY.md`/`SOUL.md`/`seat.yaml`。（代价：改动小，但仍需维护正则与 `isControlPlaneTarget` 同步。）
- 方案 B：对 `mcp__*` 中任何含 `/` 或 `.` 的字符串候选相对于 `sessionCwd` 运行 deny-only 围栏（5a/5a-1/5a-2/5d），不走 5c 正向白名单。（代价：从根上消除与控制面规则的漂移。）
## 修好定义
- 值域：`shared/verification-receipts.json`、`shared/memory-proposals.json`、`shared/commitments.md`、`sub/.credentials.json`、`a/shared/confidential/deal.md`、裸 `MEMORY.md`/`SOUL.md`/`seat.yaml` 全部识别为本地路径并拦截（`tests/core/ifc-s2-guards.spec.ts` BUG-962）。
- 表示：支持任意层级 `/` 与 `\` 相对路径，不误拦 `D-99`、`audit`、`skills`、`crm://deals/1`。
- 时序：未命名参数键的 `mcp__*` 写入与命名键同判。
- 相反证据：既有 `ifc-unkeyed-path-fences.spec.ts` 全绿。
