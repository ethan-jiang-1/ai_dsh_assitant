---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-825：`evaluateToolPolicy` 对「已知原生工具、无匹配规则」的默认放行不核对 `TOOL_CATALOG.tiers`：sealed 仍 allowed `browser_navigate`/`schedule_*`/`ask_user_question`

> 严重级别：P2（需把工具挂错档才生效，出厂预设未挂；但 Host 层物理天花板漏了这条轴，Gate 4 也漏 `dsh-tool-ask-user`）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r2-*.spec.ts + tests/checks/round4-r2-gate4-ask-user.test.ts 14/14 绿（修前 11 红） ｜ 去向：none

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

## 修好定义

- **值域**：`matched.length===0` 的 known-native 默认分支查 `TOOL_CATALOG.tiers`：tiers=`'all'` 三档放行；数组只放行所列档位（schedule_* / ask_user_question / cabinet_ask 仅 general）；`'none'` 三档拒绝（browser_*）；catalog 外未知工具仍 fail-closed。→ `tests/core/round4-r2-ifc.spec.ts` 的 `BUG-825 值域: no-rule known natives obey TOOL_CATALOG tiers across the three presets`。
- **表示**：`evaluateToolPolicy` 与 `isToolAllowedInSeatSurface` 对每一条 catalog 条目、三个档位给出与 `TOOL_CATALOG.tiers` 一致的判定（同一语义两个入口不漂移）。→ 同文件 `BUG-825 表示: isToolAllowedInSeatSurface agrees with catalog tiers for every catalog entry`；Gate 4 的 forbidden slug 表补 `dsh-tool-ask-user`（external/sealed），负例 `tests/checks/round4-r2-gate4-ask-user.test.ts` 的 `BUG-825 Gate 4: dsh-tool-ask-user is forbidden on cabinet-external and cabinet-sealed`。显式 user rule 也不能把档位外原生工具放回来（同一 it 内 `widen-ask-user` / `widen-browser` 断言）。矩阵行：能力=schedule_* / ask_user_question / browser_* × 档位=三档 × 能力开关=无规则默认 / 用户显式规则 × 入口=evaluateToolPolicy 与 isToolAllowedInSeatSurface（+ Gate 4）× 参数拼写 → 同一 `TOOL_CATALOG.tiers` 判定。
- **时序**：不适用——`evaluateToolPolicy` 为纯同步无状态函数；`agent/created` 的 reconcile 与 `system-prompt/assemble` 的 tool 段过滤走同一谓词，立即生效。
- **相反证据**：`tests/core/round3-r4-security-neighbors.spec.ts` 的 `BUG-745 unknown native tool is fail-closed on every tier; known native tools stay allowed` 与 `tests/core/tool-catalog.spec.ts` 必须继续绿；新增 `BUG-825 相反证据: unknown native fail-closed and tiers=all natives stay allowed`。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts` 导出 `tierIncludes`，并把 `dsh-tool-ask-user` 加入 `EXTERNAL_FORBIDDEN_PLUGIN_SLUGS`（external / sealed 共用）；`core/ifc/tool-policy.ts` 的 `evaluateToolPolicy` 在 known-native 分支按 `TOOL_CATALOG.tiers` 做物理天花板判定（无规则默认放行与有规则分支都不得越档，`browser_*` 的 `'none'` 三档皆拒），未知工具仍 fail-closed；`docs/reference/customization-atlas.generated.md` 由 `pnpm docs:atlas` 重生成（forbidden slug 表 + 并行 R9 客户端行号漂移）。
- 旧断言改写：`tests/host/prompt-and-schema-snapshot.spec.ts` 的 negative control 原把「`ask_user_question` 泄漏进 sealed」当作 `captureSurface()` 可观测证据（正是 BUG-825 症状）→ 改为断言 `web_search` / `ask_user_question` 都被 Sentinel 挡下且 sealed schema 回到金样；用新增 harness 选项 `toolFsApplyPatch: true`（tier-allowed 的 `apply_patch`）继续证明 captureSurface 仍能抓 bundle-patch drift。
- 回归：`tests/core/round4-r2-ifc.spec.ts` 的 `BUG-825 值域: no-rule known natives obey TOOL_CATALOG tiers across the three presets`、`BUG-825 表示: isToolAllowedInSeatSurface agrees with catalog tiers for every catalog entry`、`BUG-825 相反证据: unknown native fail-closed and tiers=all natives stay allowed`，以及 `tests/checks/round4-r2-gate4-ask-user.test.ts` 的 `BUG-825 Gate 4: dsh-tool-ask-user is forbidden on cabinet-external and cabinet-sealed`。修前 `schedule_create@cabinet-external` allowed=true、`browser_navigate@cabinet-general` allowed=true、Gate 4 的 external 不报 ask-user；修后 14/14 绿。
- 相邻 suite：全量 core 50 files / 347 tests 绿；全量 checks 40 files / 264 tests 绿；host 相关 23 个 suite 全绿（含 `cabinet-composition`、`prompt-and-schema-snapshot` 8/8、`host-tool-contract-inventory`、`surface-declaration-parity`、`cabinet-host-and-roster` 15/15、`ifc-taint-hardening` 16/16）。
