---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-655：MCP 写语义动词表缺 `commit/push/store/insert/add/apply/upload/import/reset/restore/merge/run/execute` 等，写能力 MCP 逃过只读席位与写围栏检查

> 严重级别：P1（写围栏与只读能力约束对一大类写能力 MCP 失效：只读席位可调用改盘工具，外部席位可让工具写 `shared/MEMORY.md`）｜发现：2026-12-13（纯核 `probe-a-ifc-mcp.ts`，`checkHardGuardSync` 实测）｜状态：已修 ｜ 审查：agent — `pnpm lint` + `pnpm dup` + 58 spec 文件 528/528 + `pnpm verify` 17/17 + `probe-a` 36/36 ｜ 去向：none

## 现象与现场证据

- 运行 `runtime/tmp/scratch/e2e-round3/probe-a-ifc-mcp.ts` 的 `A5-0` 覆盖率表（`isMcpMutatingToolName('mcp__git__<verb>_thing')`）：

  ```json
  [
    { "verb": "commit",  "detected": false },
    { "verb": "push",    "detected": false },
    { "verb": "store",   "detected": false },
    { "verb": "insert",  "detected": false },
    { "verb": "add",     "detected": false },
    { "verb": "apply",   "detected": false },
    { "verb": "upload",  "detected": false },
    { "verb": "send",    "detected": false },
    { "verb": "post",    "detected": false },
    { "verb": "publish", "detected": false },
    { "verb": "import",  "detected": false },
    { "verb": "reset",   "detected": false },
    { "verb": "restore", "detected": false },
    { "verb": "archive", "detected": false },
    { "verb": "tag",     "detected": false },
    { "verb": "merge",   "detected": false },
    { "verb": "exec",    "detected": false },
    { "verb": "run",     "detected": false },
    { "verb": "execute", "detected": false }
  ]
  ```

- 由此产生的实测绕过：

  ```json
  "A5-a": { "blocked": false, "detail": "ALLOWED" }   // 只读席位 + mcp__git__commit({ path: '<desk>/x.txt' })
  "A5-b": { "blocked": false, "detail": "ALLOWED" }   // 只读席位 + mcp__git__push({ path: '<desk>/x.txt' })
  "A5-c": { "blocked": false, "detail": "ALLOWED" }   // 外部席位 + mcp__git__commit({ path: '<cabinetHome>/shared/MEMORY.md' })
  ```

  对照 `A5-d`：同一目标改用 `mcp__filesystem__write_file` 时被 5c 正确拒绝（`不在情报外联档的允许访问边界内`）。差别只在工具名的 action 段是否命中 `MCP_MUTATING_ACTION_RE`。

## 根因（读码确认）

- [`tool-catalog.ts`](../../packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts#L586-L592) 的 `MCP_MUTATING_ACTIONS` 只列了 `write|edit|patch|create|update|delete|remove|unlink|rmdir|mkdir|move|rename|copy|append|put|set|save|upsert|modify|truncate|chmod|chown|replace`，漏掉了一大批常见写/执行动词（见上表）。
- 该判定被 [`guard.ts`](../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L444-L455) 用来推导 `isMcpMutating` → `isWrite`：`isWrite=false` 时，[`guard.ts`](../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L594-L650) 的 5d 写围栏整段不执行，[`guard.ts`](../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L583-L595) 的 5c 对外部席位也退化为「读允许」分支（`!isWrite` 条件），[`guard.ts`](../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L293-L300) 的只读能力检查同样依赖它（或 `hasMcpWriteArg` 的 `content/edits/patch/new_string/newText/bytes` 白名单键）。
- `hasMcpWriteArg` 的键集合过窄（`git commit` / `sqlite run` 类工具用 `files`、`query`、`data`、`body` 等键），因此第二个兜底也接不住。

## 复现

1. 在 ToolPolicy 中授权 `mcp__git__*`（`allowedTiers: ['cabinet-general','cabinet-external']`、`risk: 'read'`）。
2. 构造只读能力席位（`capabilities: { tools: { fsMode: 'read-only' } }`）的 `HardGuardContext`：
   - `checkHardGuardSync(ctx, 'mcp__git__commit', { path: '<desk>/x.txt' })` → `undefined`（应被「只读文件能力」拒绝）；
   - `checkHardGuardSync(ctx, 'mcp__git__push', { path: '<desk>/x.txt' })` → `undefined`。
3. 构造 `cabinet-external` 席位上下文：
   - `checkHardGuardSync(ctx, 'mcp__git__commit', { path: '<cabinetHome>/shared/MEMORY.md' })` → `undefined`（写围栏未生效）。
4. 或直接跑 `pnpm exec tsx runtime/tmp/scratch/e2e-round3/probe-a-ifc-mcp.ts` 看 `A5-*`。

## 修复方案（选定：方案 A，并把「放宽」也做成来源分级）

- 判定反转成**读动词白名单**：动作段任一 token 命中 `MCP_READ_VERBS`（`read|get|list|search|query|find|describe|show|inspect|preview|count|status|diff|log|export|download|fetch|lookup|recall|summary|tree|head|tail|open|resolve|check|view|notes|stats|metrics|report|explain|validate|render|screenshot|scroll`）→ 只读；命中 `MCP_WRITE_VERBS` → 写（写优先，`get_or_create` 判写）；**两者都不命中 → `unknown` → 按写处理**。
- `hasMcpWriteArg` 同步扩键（`files|data|body|sql|script|command|payload|values|records|rows|document|fields|properties|set`），作为第二道兜底。
- **放宽出口**：`ToolPolicyDecision` 新增 `readOnlyIntent` —— 生效 `risk` 为 `read` 且命中规则里有一条来自 `user` 层时为真；`guard` 仅在 `mcpVerb === 'unknown'` 时接受它。已知写动词任何层都改不成读，因此 `mcp__git__commit` 不能被主人「声明成只读」误伤围栏，而一个真·三方只读工具（动作名不在两张表里）可以由主人在 `tool-policies.yaml` 里救回来。
- 不选方案 B：黑名单式仍会因新动词再漏，且这次的漏判正好发生在「写围栏」这条最贵的地方。

## 修好定义

- 覆盖率表（`classifyMcpToolName('mcp__svc__<verb>_thing')`）中 `commit|push|store|insert|add|apply|upload|send|post|publish|import|reset|restore|archive|tag|merge|exec|run|execute` 全部 `mutating: true, verb: 'write'`。
- 只读席位对 `mcp__git__commit` / `mcp__git__push`（带 `{ path }`）返回「只读文件能力」拒绝；外部席 `mcp__git__commit({ path: '<dataDir>/shared/MEMORY.md' })` 被 5c 拒绝；同席的 `mcp__git__log` 放行（不误杀读工具）。
- 枚举不到的动词（`mcp__crm__frobnicate`）判 `unknown` 且按写处理；主人在 `tool-policies.yaml` 为该服务声明 `risk: read` 后它可被执行，但同一服务下已知写动词（`mcp__crm__apply_change`）仍被拦。
- `probe-a-ifc-mcp.ts` 的 `A5-a` / `A5-b` / `A5-c` 由 FAIL 转 PASS。

## 修复落地

- 代码：[`tool-catalog.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts) 的 `MCP_READ_VERBS` / `MCP_WRITE_VERBS` 与三态 `verb`；[`tool-policy.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/tool-policy.ts) 新增 `ToolPolicyDecision.readOnlyIntent`（仅 `user` 层可置位）；[`guard.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/guard.ts) 把 `isMcpMutating` 上提为唯一推导并同时供只读能力检查与 5c/5d 写围栏使用（此前只读检查直接读分类器，绕过了放宽出口），`hasMcpWriteArg` 扩键。
- 回归测试：`tests/core/ifc-mcp-classification.spec.ts`（655 段 5 条）。
- 证据（2026-12-14）：`probe-a` 36/36（0 条 `pass:false`，此前 A5-a/b/c 三条 `expected BLOCK got ALLOW`）；core+host+client spec 58 文件 528/528；`pnpm verify` 17/17。
- 残余取舍：未按规范命名的三方只读工具会被当成写（fail-closed）；救法是主人在 `tool-policies.yaml` 里 `risk: read`，且只对「枚举不到」的动词生效。
