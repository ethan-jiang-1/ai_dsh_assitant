---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-745：未列入策略的原生工具默认放行（含 cabinet-sealed）：DSH 升级新增的工具直接穿透物理天花板

> 严重级别：P1（Sentinel ToolPolicy 只对 MCP 未知工具 fail-closed；原生工具 matched.length===0 时直接 allowed:true，三档（含封密档）都放行）｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/core/round3-r4-security-neighbors.spec.ts` 4/4 绿（修前 4/4 红）· `tool-policy` 5/5 · `round1-s6-mcp-policy` 2/2 · `ifc-taint-hardening` 16/16 · `round1-s3-taint` 5/5 绿 ｜ 去向：none

## 抓法

合同定向探索：对三档席位调用 `evaluateToolPolicy(snapshot, seat, 'dsh_unknown_new_tool')` 与 `checkHardGuardSync`，看未列入任何规则的未知原生工具判定。探针：`runtime/tmp/scratch/round3/security-audit/probe.ts` 第 3 段。

## 现象与现场证据

- 实跑：
  ```
  cabinet-general evaluateToolPolicy(unknown native) -> {"allowed":true,"risk":"read"} guard -> ALLOWED
  cabinet-external evaluateToolPolicy(unknown native) -> {"allowed":true,"risk":"read"} guard -> ALLOWED
  cabinet-sealed evaluateToolPolicy(unknown native) -> {"allowed":true,"risk":"read"} guard -> ALLOWED
  ```
- 读码 `core/ifc/tool-policy.ts:796-803`：`if (matched.length === 0) return { allowed: true, risk: 'read', … }`（MCP 分支在它之前已单独 fail-closed）；`core/ifc/guard.ts:283-290` 只在 `!policyDecision.allowed || risk==='deny'` 时拒绝。
- 现网依赖硬编码的 `SHELL/WORKFLOW/EXTERNAL_WEB_TOOLS` 等集合 + Gate 4 预设插件清单兜底；DSH 升级新增的原生工具不在这些名单里。

## 根因（读码确认）

- `docs/contracts/presets.md:33`：「物理天花板由 Host + Gate 4 双重保证」。但原生工具的物理上限来自「黑名单式的已知危险集合」，未知原生工具默认被当作 `risk:'read'` 的普通工具；Gate 4 的插件清单也不会检查「新原生工具」的存在（它只查已有预设行）。
- 与 MCP 分支（未知 → fail-closed）形成明显不对称。

## 复现

1. `node --import tsx/esm runtime/tmp/scratch/round3/security-audit/probe.ts`（第 3 段）
2. 看三档 `allowed:true` + `guard -> ALLOWED`。
3. 最小调用：`evaluateToolPolicy(compileToolPolicySnapshot({}), seatSealed, 'dsh_unknown_new_tool')`。

## 修复方案（候选，未选定）

- 方案 A：未知原生工具默认 fail-closed（三档），只有 `tool-policies.yaml` 显式声明或已知安全名单才放行（代价：DSH 升级时新工具默认不可用，要补规则）。
- 方案 B：至少在 `cabinet-sealed` 对「不在白名单的原生工具」拒绝（代价：要维护白名单）。
- 方案 C：加一道 Gate/自检：把「DSH 实际工具目录」与策略清单对账，出现未分类工具即红（代价：依赖上游目录）。

## 修好定义

- 值域：未知原生工具（不在 `TOOL_CATALOG` 且无匹配规则）在 `cabinet-general` / `cabinet-external` / `cabinet-sealed` 三档均 `allowed:false`；已知原生工具（`read`/`write` 等，无显式规则）仍默认允许；MCP 路径既有 fail-closed 不变。`tests/core/round3-r4-security-neighbors.spec.ts` 的 `it('BUG-745 unknown native tool is fail-closed on every tier; known native tools stay allowed')`。
- 表示：工具名任意大小写/拼写都查同一 `TOOL_CATALOG` 集合；未知 → deny，不再按 `risk: read` 放行。
- 时序：纯同步策略求值、无状态；DSH 升级新增的工具在首个调用即被拒（fail-closed），直到主人显式加规则。
- 相反证据：`tests/core/tool-policy.spec.ts` 5/5、`tests/core/round1-s6-mcp-policy.spec.ts` 2/2、`tests/host/ifc-taint-hardening.spec.ts` 16/16 继续绿。

## 修复落地（2026-12-21）

- 变更：`core/ifc/tool-policy.ts` 在 `matched.length === 0` 时先查 `TOOL_CATALOG` 名字集合；未知原生工具返回 `allowed:false, risk:deny` 中文原因；已知原生工具保持原默认。
- 回归：`tests/core/round3-r4-security-neighbors.spec.ts` 的 BUG-745 it（修前红 → 修后绿）。
