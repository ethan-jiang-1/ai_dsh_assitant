---
status: 排查中
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-825：`evaluateToolPolicy` 对「已知原生工具、无匹配规则」的默认放行不核对 `TOOL_CATALOG.tiers`：sealed 仍 allowed `browser_navigate`/`schedule_*`/`ask_user_question`

> 严重级别：P2（需把工具挂错档才生效，出厂预设未挂；但 Host 层物理天花板漏了这条轴，Gate 4 也漏 `dsh-tool-ask-user`）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

合同定向：presets.md 三档矩阵说 schedule_* / ask_user_question 只在 general 有，browser_* 三档都无；`evaluateToolPolicy` 的 matched.length===0 分支只判名字在 catalog 里，不读 tiers。直调 evaluateToolPolicy / isToolAllowedInSeatSurface。

```
pnpm exec tsx runtime/tmp/scratch/round4/ifc/probe-tier-mismatch.ts
```

## 现象与现场证据

```
surface cabinet-general ask_user_question true
surface cabinet-external browser_navigate true
surface cabinet-external schedule_create true
surface cabinet-external ask_user_question true
surface cabinet-sealed browser_navigate true
surface cabinet-sealed schedule_create true
surface cabinet-sealed ask_user_question true
surface cabinet-sealed cabinet_ask true
```

- `core/ifc/tool-policy.ts:800-819`：matched.length===0 → `KNOWN_NATIVE_TOOL_NAMES.has(toolName)` 就 `{allowed:true, risk:'read'}`；`:823-833` 的档位 post-check 在 early return 之后，永远到不了。
- `core/ifc/tool-catalog.ts:333-381,437-455`：schedule_*/ask_user_question 的 tiers、browser_* 的 tiers:'none'；`checks/gates/architecture-boundary.ts:260-280` 的 Gate 4 forbidden 表没有 `dsh-tool-ask-user`，且只查 preset 的 plugins 数组。
- 相反证据：`tests/core/round3-r4-security-neighbors.spec.ts` 只断言 unknown→deny / known→allow；没有 catalog tiers ↔ evaluateToolPolicy 对齐断言。

## 根因（读码确认）

- KNOWN_NATIVE_TOOL_NAMES 只看名字是否在 catalog，不读条目的 tiers；tierIncludes 只在 restrictable 集合里用。无 builtin 规则的原生工具在任意 preset 都 allowed。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round4/ifc/probe-tier-mismatch.ts`。
2. 看 `cabinet-sealed browser_navigate / schedule_create / ask_user_question` 的 `catalog=false policy.allowed=true`。
3. 最小调用：`evaluateToolPolicy(compileToolPolicySnapshot(), {id:'x',preset:'cabinet-sealed'}, 'browser_navigate').allowed === true`。
4. 在 profile 把 dsh-tool-ask-user 加进 external preset（Gate 4 不报，policy 放行，guard 也不拦）。

## 修复方案（候选，未选定）

- 方案 A：matched.length===0 分支查 TOOL_CATALOG 条目的 tiers（复用 tierIncludes），不在档位则 allowed:false（代价：新增 catalog 条目必须写对 tiers）。
- 方案 B：为每个档位受限原生工具补 builtin 规则（allowedTiers 来自 catalog），Gate 4 补 `dsh-tool-ask-user`（代价：双写易漂移）。
- 方案 C：只补 Gate 4 + catalog tier ↔ preset 对账测试（代价：Host 层仍可被全局 tool-* 行绕过）。
