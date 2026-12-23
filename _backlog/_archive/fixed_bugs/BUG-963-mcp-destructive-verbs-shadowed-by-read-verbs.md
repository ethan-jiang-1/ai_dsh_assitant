---
status: 已修
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-963：`classifyMcpToolName` 中宽泛读词掩蔽 `clear`/`destroy`/`wipe`/`erase`/`overwrite` 等破坏性动词，绕过 `fsMode: read-only`

> 严重级别：P1（只读席位可经伴生 MCP 工具执行清空、销毁、覆写类写/删操作）｜发现：2026-12-23（Round-7 对抗审计 · Squad 1 · IFC/ToolPolicy）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（24362a27）检出 F1-F7 并已全部原地修绿；同步收口 host-fs-gateway readIndexDocument 软链对账与 service.ts commitManifest 边界透传｜去向：none

## 抓法
`pnpm exec tsx -e` 在 `fsMode: 'read-only'` 下调用 `classifyMcpToolName` 与 `checkHardGuardSync`。

## 现象与现场证据
- 以下全部返回 `{ mutating: false, verb: 'read' }` 且 `readOnlySeatGuard: ALLOWED`：
  - `mcp__notes__clear_notes`、`destroy_notes`、`wipe_notes`、`erase_notes`、`overwrite_notes`、`trash_notes`、`prune_notes`、`read_and_destroy`、`list_and_clear`
- 对照组 `mcp__notes__delete_notes` 返回 `{ mutating: true, verb: 'write' }` 且 `DENIED`。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts:617-640,696-700` 把名词型 token（`notes`/`log`/`logs`/`status`/`diff`/`report`/`metrics`/`stats`/`tree`）放进 `MCP_READ_VERBS`，并在不完整的 `MCP_WRITE_VERBS` 黑名单（漏了 `clear`/`destroy`/`wipe`/`erase`/`overwrite`/`trash`/`prune`/`shred`/`mutate`/`clean`/`ban`/`unpublish`/`lock`/`unlock`）之后用 `actionTokens.some(MCP_READ_VERBS)` 判定，导致复合或带名词动作从 fail-closed `'unknown'` 静默翻转为 `'read'`。

## 复现
1. 配置 `capabilities.tools.fsMode: 'read-only'` 与允许 `mcp__notes__*` 的规则。
2. 调用 `checkHardGuardSync(ctx, 'mcp__notes__clear_notes', { id: '1' })` 或 `read_and_destroy`。
3. 观察返回 `undefined`（放行）。

## 修复方案（候选，未选定）
- 方案 A（推荐）：移除 `MCP_READ_VERBS` 中的名词 token、补齐破坏性动词，且仅在无写动词且**首动词**命中读词时判为 `'read'`。（代价：极小改动，封死 `read_and_destroy` 与 `clear_notes`。）
- 方案 B：改为严格读动词白名单，未知复合名一律 fail-closed 为写，只允许主人在 `tool-policies.yaml` 显式标 `risk: read`。（代价：最符合合同语义，个别复合只读工具需用户显式标注。）
## 修好定义
- 值域：`clear`/`destroy`/`wipe`/`erase`/`overwrite`/`trash`/`prune`/`read_and_destroy`/`get_and_frobnicate`/`read_file_and_exfil`/`read_then_unknown`/`list_with_hook` 全按写/未知 fail-closed（`tests/core/ifc-s2-guards.spec.ts` BUG-963）。
- 表示：移除名词 token 误放行；保留单词动作 `mcp__git__log` 与简单 `read_file`/`list_items`/`search_deals`。
- 时序：`fsMode: 'read-only'` 席位无法绕过破坏性或复合 MCP 动作。
- 相反证据：`tests/core/ifc-mcp-classification.spec.ts` 全绿，对齐 `security.md` §1.8。
