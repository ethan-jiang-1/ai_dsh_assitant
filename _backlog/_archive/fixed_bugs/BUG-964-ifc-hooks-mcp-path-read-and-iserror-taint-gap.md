---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-964：`tools/post-execute` 对 `mcp__*` 路径读取与 `READ_TOOLS` 的 `isError: true` 返回均跳过路径污点传导

> 严重级别：P1（高权限席经伴生 MCP 读取 `shared/confidential/` 后 `confidentialRead` 仍为 `false`，向 `cabinet-external` 外发无需审批卡）｜发现：2026-12-23（Round-7 对抗审计 · Squad 1 · Host/IFC）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（24362a27）检出 F1-F7 并已全部原地修绿；同步收口 host-fs-gateway readIndexDocument 软链对账与 service.ts commitManifest 边界透传｜去向：none

## 抓法
对照 `packages/dsh-smart-assistant/src/host/ifc-hooks.ts:783-789,828-856` 与 `tool-catalog.ts:593`（`READ_TOOLS`）及 `docs/contracts/security.md` §1.5/§1.8。

## 现象与现场证据
- `ifc-hooks.ts:828-830` 在 `if (result.isError) return decision` 提前返回，跳过了 834 行的路径污点判定块。
- `ifc-hooks.ts:834` 仅在 `if (READ_TOOLS.has(exec.name))` 时调用 `host.isConfidentialReadTarget` / `host.isUntrustedReadTarget`，而 `READ_TOOLS` 不包含任何 `mcp__*` 工具。

## 根因（读码确认）
基于路径密级与不可信知识库的污点传导强绑定在 `READ_TOOLS` 且置于 `!result.isError` 之后，而 `cabinet-general` 调用授权伴生 `mcp__*` 读取机密路径可通过 `checkHardGuardSync`，且已分发的 `read`/`read_document`/`grep` 即使 `isError: true` 仍可能把文件内容摘录送入模型上下文。

## 复现
1. 为 `cabinet-general` 授权 `mcp__notes__read_file`（`readsConfidential: false`）。
2. 调用 `mcp__notes__read_file({ path: '<dataDir>/shared/confidential/deal.md' })`（守卫因 clearance=`confidential` 放行，post-execute 跳过路径污点）。
3. 将内容改述后 `cabinet_ask` 发往 `cabinet-external`，以 `allowed-clean-query` 绕过 SHA-256 审批卡；另外已分发的 `read_document` 返回 `isError: true` 时同样不置位路径污点。

## 修复方案（候选，未选定）
- 方案 A（推荐）：抽出 `markPathReadTaint(exec, args)`，对 `READ_TOOLS.has(exec.name) || exec.name.startsWith('mcp__')`（含 `scanUnkeyedPathCandidates`）且包括已分发的 `result.isError === true` 均执行路径污点判定。（代价：每次 MCP 调用多一次轻量路径检查。）
- 方案 B：在 `tools/pre-execute` 阶段对非 `remote-route` 的 `mcp__*` 命中机密路径即预标 `confidentialRead`。（代价：更早阻断并发竞态，但拒执行的调用可能保守多染污。）
## 修好定义
- 值域：`mcp__*`（keyed 与 unkeyed）及已分发的 `READ_TOOLS`/`mcp__*` `isError: true` 返回均传导 `confidentialRead`/`untrustedInput`（`tests/host/ifc-taint-hardening.spec.ts` BUG-964）。
- 表示：共享 `markPathReadTaint` 处理 `READ_TOOLS` 与非 `remote-route` MCP 路径。
- 时序：pre-execute 硬拒调用不误染污；已分发调用即使 `isError: true` 仍单调置位。
- 相反证据：对齐 `security.md` §1.5/§1.8。
