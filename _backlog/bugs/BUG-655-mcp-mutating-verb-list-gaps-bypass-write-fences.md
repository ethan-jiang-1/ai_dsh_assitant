---
status: 排查中
severity: P1
opened: 2026-12-13
---

# BUG-655：MCP 写语义动词表缺 `commit/push/store/insert/add/apply/upload/import/reset/restore/merge/run/execute` 等，写能力 MCP 逃过只读席位与写围栏检查

> 严重级别：P1（写围栏与只读能力约束对一大类写能力 MCP 失效：只读席位可调用改盘工具，外部席位可让工具写 `shared/MEMORY.md`）｜发现：2026-12-13（纯核 `probe-a-ifc-mcp.ts`，`checkHardGuardSync` 实测）｜状态：排查中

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

## 修复方案（候选，未选定）

- **方案 A**：把判定从「动词白名单」反转为「**读动词白名单**」：只有 action 段命中 `read|get|list|search|query|find|describe|show|inspect|preview|count|status|diff|log|export|download|fetch` 之一（且参数里没有写形键）才视为只读，其余 `mcp__*` 一律按 `isWrite` 保守处理（与 Sentinel 的 fail-closed 口径一致）。（代价：未命名规范的三方 MCP 读工具可能被误判为写，从而在只读席位/外部席位上被拦截；可用 ToolPolicy 的显式 `risk: 'read'` 声明为白名单出口。）
- **方案 B**：保留动词白名单但扩充到覆盖常见写/执行动词，并把 `hasMcpWriteArg` 扩展为「任意键的值是对象/数组且键名匹配 `files?|data|body|query|sql|script|command|args|payload`」+ 对 `risk === 'local-draft' | 'external-approval'` 的既有判据保持。（代价：仍是黑名单式，遇到新动词就会再漏；维护成本转移到未来。）

## 修好定义

<!-- 翻 `修复就绪` 时必填：客观验收判据，不是计划；`排查中` 阶段留空或暂不建此节 -->
