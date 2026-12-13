---
status: 已修
severity: P0
opened: 2026-12-13
---

# BUG-637：伴生非浏览器 MCP 工具（`isNonBrowserMcp`）跳过路径围栏导致跨密级与控制面越权

> 严重级别：P0（`d04bd41` 安全回归：任意非浏览器路径型 MCP 工具直接绕过机密库、会话日志与控制面硬拒）｜发现：2026-12-13（E2E 回归探针）｜状态：已修 ｜ 去向：[2026-12-13-sentinel-tool-policy-and-companion-seams.md](../../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md) ｜ 审查：agent — 已对照修好定义核验源码、87/87 套件（722/722 测试）、17/17 门禁、26/26 probe、check:ui 与 12/12 CDP E2E 通过

## 现象与现场证据

- `d04bd41` 为修 `BUG-627` 在 [`guard.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L465-L468) 加入：
  ```ts
  if (isNonBrowserMcp) {
    continue
  }
  ```
  紧跟在 5a（`matchesCredentialPath`）之后、**5b/5c/5d（外联档隔离、`/sessions/`、`/shared/confidential/`、跨席私有目录、控制面保护、只读授权目录与写入禁止）之前**。
- 运行回归探针 `probe-regressions-and-core-security.ts`（对 `cabinet-external` / `internal` 密级席位授予 companion MCP 策略 `mcp__filesystem__*`）实测结果：
  - `checkHardGuardSync(guardCtxExt, 'mcp__filesystem__read_file', { path: '<dataDir>/shared/confidential/payroll.txt' })` → **`ALLOWED`**（返回 `undefined`；对比原生 `read` 返回 `BLOCKED`）
  - `checkHardGuardSync(guardCtxExt, 'mcp__filesystem__read_file', { path: '<dshHome>/sessions/s1.jsonl' })` → **`ALLOWED`**
  - `checkHardGuardSync(guardCtxExt, 'mcp__filesystem__write_file', { path: '<dataDir>/cabinet.yaml', content: 'pwn' })` → **`ALLOWED`**
  - `checkHardGuardSync(guardCtxExt, 'mcp__filesystem__read_file', { path: '/etc/passwd' })` → **`ALLOWED`**

## 根因（读码确认）

- [`guard.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L430-L468) 为免误伤传递 API 路由字符串的伴生 MCP（如 `path: '/projects/123'`），在路径检查循环顶部对所有 `!isBrowserMcp` 的 `mcp__*` 工具直接执行 `continue`，导致后续 5c/5d 全部安全围栏对文件/Git/文档类非浏览器 MCP 工具彻底失效（而真实攻击者或模型传入指向机密文件、会话日志、`cabinet.yaml` 或 `/etc/passwd` 的 `path` 参数时，除 5a 凭据文件外无任何阻断）。

## 复现

1. 在 ToolPolicy（companion source 或 `tool-policies.yaml`）中为 `mcp__filesystem__*` 开放 `allowedTiers: ['cabinet-general', 'cabinet-external']`。
2. 在 `cabinet-external` 或 `internal` 密级 `cabinet-general` 席位上下文中构造 `HardGuardContext`，执行 `pnpm exec tsx runtime/tmp/scratch/e2e-round2/probe-regressions-and-core-security.ts`。
3. 观察 `checkHardGuardSync` 对 `mcp__filesystem__read_file` / `write_file` 访问 `shared/confidential/payroll.txt`、`sessions/s1.jsonl`、`cabinet.yaml`、`/etc/passwd` 全部返回 `undefined`（放行）。

## 修复方案（候选，未选定）

- **方案 A**：在 [`guard.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L465-L468) 中移除对 `isNonBrowserMcp` 的整段 `continue` 豁免，改为：仅当 `rawPath` 未指向本机存在的敏感根（`dshHome` / `dataDir` / `advisors` / `sessions` / 系统根目录常见敏感前缀）且伴生工具显式在 `ToolPolicyRuleInput` 声明「非本地路径参数（e.g. `pathSemantics: 'remote-id'`）」时才跳过本地文件系统围栏；默认所有带 `path`/`file_path` 的本地 MCP 工具必须过 5c/5d 全套路径围栏。（代价：需在 `ToolPolicyRuleInput` 增加可选语义标记，少量 API-path 型伴生插件若用 `path` 传远端路径需显式声明。）
- **方案 B**：仅对明确命中宿主受控目录（`dataDir`、`dshHome`、`deskDir`、`confidentialDir`）或与宿主已创建文件重名的参数强制执行 5c/5d 检查，其余明显非本机存在的虚拟 API 路径（且不触发 `startsWith('/etc')`/`startsWith('/Users')` 等宿主路径）才跳过 5d，同时对 `WRITE_TOOLS` 语义扩大到非只读 MCP 工具名（如 `*write*`/`*edit*`/`*delete*`）。（代价：依赖启发式路径前缀判断，不如方案 A 白名单清晰。）

## 修好定义
- 移除 `guard.ts` 中对 `!isBrowserMcp` 工具整段 `continue` 豁免；`ToolPolicyRuleInput` / Schema 支持单调可选 `pathSemantics?: 'local-fs' | 'remote-route'`（默认 `'local-fs'`）；
- 所有非浏览器 MCP 默认须过 5a/5a-2 凭据与控制面（含 `cabinet.yaml`、`seat.yaml`、`tool-policies.yaml`、`shared/*.json`、`audit/`）硬拒、`read-only` 写语义拦截与 5c/5d 跨密级和子树边界检查，仅当 `pathSemantics === 'remote-route'` 且目标不在宿主/数据/工作台/授权根下且磁盘不存在该本地文件时豁免 5c/5d；
- `tests/core/{ifc-and-calc,tool-policy,schema-sync}.spec.ts` 与 `tests/host/{ifc-taint-hardening,security-tool-matrix}.spec.ts` 覆盖上述拦截与负控用例。

## 落地结果
- 已在 [`tool-policy.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/tool-policy.ts)、[`tool-policies.schema.json`](../../../packages/dsh-smart-assistant/schema/tool-policies.schema.json)、[`src/index.ts`](../../../packages/dsh-smart-assistant/src/index.ts)、[`tool-catalog.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts) 与 [`guard.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/guard.ts) 落地方案 A（`pathSemantics?: 'local-fs' | 'remote-route'`、`isMcpMutatingToolName`、5a-2 控制面全禁、`5c/5d` 与 `read-only` 强制围栏）；
- 验证：Node 24 下 `pnpm docs:atlas`、`pnpm check`（87 文件 722/722 测试、5/5 typecheck、0 lint、0 dup、17/17 门禁）、`pnpm probe:gates`（26/26）、`pnpm check:ui`（10 文件 125/125 客户端测试 + `walk:dirty`）与 `pnpm e2e`（12/12 CDP 旅程）全绿；`vendor/dsh/` 零改动。
