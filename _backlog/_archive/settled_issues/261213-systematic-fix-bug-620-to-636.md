---
status: 已结
opened: 2026-12-13
---

# 收口：BUG-620–BUG-636 全量安全与运行态缺陷系统性修复

> 立卡：2026-12-13 ｜ 状态：已结 ｜ 类型：Task ｜ 可关闭：是 ｜ 毕业：做现在 ｜ 去向：[2026-12-13-sentinel-tool-policy-and-companion-seams.md](../../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md) ｜ 审查：agent — Node 24 下 pnpm check（704/704 + 17/17 门禁）、pnpm probe:gates（26/26）与 pnpm e2e（12/12）全绿，vendor/dsh 零改动 ｜ 授权：用户 2026-12-13 拍板确认三大策略口径并指令自主推进

**问题与期望结果：** 经 Phase 2–3 端到端排查与实机探测，`_backlog/bugs/` 累积 17 张活跃缺陷卡（`BUG-620`–`BUG-636`，含 5 P0 / 11 P1 / 1 P2），集中在五大系统性根因簇：① Sentinel `ToolPolicy` 与 Lite-IFC 双轨未闭环（致命三角未阻断、宽通配绕过、sealed MCP 四面矛盾、业务伴生 MCP 参数误杀、远端 `isError` 漏标污点）；② 活会话动态绑定与 fail-closed 工具面失步（`verify-tool.ts` 闭包冻结、`tools.restrict` 先拆后装 fail-open、`agentPresetTools` 陈旧快照、提示段与工具可见表对 `MCP_RESOURCE_TOOLS` 判定分叉）；③ `cabinet_calc` 影子权限与污点漏标；④ 蓝图/席位软链逃逸、导包抹除主席位 `routines`、换包污染 `.pack-lock.json`、校验器与热复用漏盯 `tool-policies.yaml`、无作用域伴生包名回落、伴生核验器崩穿 `verify_deliverable`；⑤ `power-user.overlay.yml` 预设选择器静默回弹。期望按 6 个切片系统性修复、补齐五级台阶回归与负控测试、同步合同与图谱、过全仓门禁并全部结案归档。
**当前情况：** S1–S6 全部完成：`pnpm check`（5/5 typecheck、`0` lint、`0` dup、87 文件 704/704 测试、17/17 门禁）、`pnpm probe:gates`（26/26）与 `pnpm e2e`（12/12）全绿，`vendor/dsh/` 零改动；17 张缺陷卡与本收口卡同变更结案归档。
**未决问题：** 无。
**下一步：** 已结案归档，后续按现态安全/数据契约与 owner Note 演进。

## 已知与未决

- **历史 ADR 与否决边界核对**：
  - 已读受影响域合同 [`docs/contracts/security.md`](../../../docs/contracts/security.md)、[`docs/contracts/presets.md`](../../../docs/contracts/presets.md)、[`docs/contracts/data-model.md`](../../../docs/contracts/data-model.md)、[`docs/testing.md`](../../../docs/testing.md)；
  - 已读 [`notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md`](../../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md)、[`notes/rejected/`](../../../notes/rejected/AGENTS.md) 与 [`_backlog/triggers.md`](../../triggers.md)：维持 `vendor/dsh/` 绝对只读铁律、零重型第三方依赖与单包目录接缝，不新增第四档预设。
- **已拍定策略口径（2026-12-13）**：
  1. `BUG-620`：`web_search`/`web_fetch` 回收至 `cabinet-external`；`confidentialRead && untrustedInput` 完整致命三角在 `checkHardGuardSync` 同步硬拒所有外联；仅 `confidentialRead` 时公网/浏览器工具硬拒，伴生外联 MCP / `MCP_RESOURCE_TOOLS` 升为强制原生 `ask`（SHA-256 摘要 + 审计）。
  2. `BUG-626`：`cabinet-sealed` 物理零 MCP（`tool-policy.ts`、`tool-policy-hooks.ts`、`guard.ts` 四面统一拒绝所有 `mcp__*` 与 `MCP_RESOURCE_TOOLS`）。
  3. `BUG-634` / `BUG-635`：伴生 `DeliverableVerifier` 异常或 5s 超时隔离且按 fail-closed 记入阻塞性 `issues`，保留内置结果与 trace；`bootstrapCabinetHome` 遇不同 `packId` 拒写且不改 `.pack-lock.json`。

## 验收标准

1. `BUG-620`–`BUG-636` 全部满足各自 `## 修好定义`，且均有对应 `tests/core/`、`tests/host/` 或 `tests/checks/` 确定性回归与负控用例覆盖。
2. `docs/contracts/security.md`、`docs/contracts/data-model.md`、owner Note `2026-12-13-sentinel-tool-policy-and-companion-seams.md` 与 `pnpm docs:atlas` 同步刷新。
3. `pnpm check`（`typecheck` + `lint` + `dup` + `test` + `verify` 全 17 项门禁）、`pnpm probe:gates`、`pnpm e2e` 全绿，且 `vendor/dsh/` 零改动。
4. 17 张缺陷卡全部归档进 `_backlog/_archive/fixed_bugs/`，本收口卡结案归档进 `_backlog/_archive/settled_issues/`。

## 切片台账

| 切片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| S1 | Sentinel `ToolPolicy` + Lite-IFC 防线（BUG-621/620/626/627/629） | 已完成 | [`tool-catalog.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts)/[`tool-policy.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/tool-policy.ts)/[`guard.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/guard.ts)/[`ifc-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts)；`tool-policy.spec.ts`、`ifc-and-calc.spec.ts`、`ifc-taint-hardening.spec.ts` 全绿 |
| S2 | 活会话动态绑定与 fail-closed 工具面（BUG-625/623/624/628） | 已完成 | [`service.ts`](../../../packages/dsh-smart-assistant/src/host/service.ts)/[`tool-policy-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/tool-policy-hooks.ts)/[`verify-tool.ts`](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts)/[`dispatch-coordinator.ts`](../../../packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts)；`companion-and-mcp-containment.spec.ts` & `ifc-taint-hardening.spec.ts` 全绿 |
| S3 | `cabinet_calc` 单源围栏与全路径污点闭环（BUG-622） | 已完成 | [`calc.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/calc.ts)/[`verify-tool.ts`](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts)；`ifc-and-calc.spec.ts` & `ifc-taint-hardening.spec.ts` 全绿 |
| S4 | 蓝图/席位软链、导包、换包、校验、伴生验证器与热失效（BUG-633/632/635/630/631/634） | 已完成 | [`pack.ts`](../../../packages/dsh-smart-assistant/src/core/roster/pack.ts)/[`portability.ts`](../../../packages/dsh-smart-assistant/src/core/roster/portability.ts)/[`seed.ts`](../../../packages/dsh-smart-assistant/src/core/brain/seed.ts)/[`diagnostics-command.ts`](../../../packages/dsh-smart-assistant/src/host/diagnostics-command.ts)/[`instance.ts`](../../../tools/dev/instance.ts)；`portability`/`roster-and-rotation`/`dev-instance-registry`/`observability` 全绿 |
| S5 | `power-user.overlay.yml` 预设选择器反馈闭环（BUG-636） | 已完成 | [`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts) `ctx.inject(['agentPresets'])` 守卫 + HMR 卸载还原；`ifc-taint-hardening.spec.ts` 实证拦截并放行合法同步 |
| S6 | 测试、文档与图谱刷新、全量验证地板、17 卡与本卡归档 | 已完成 | `docs/contracts/{security,data-model}.md`、owner Note、`pnpm docs:atlas`（34247 chars）、`pnpm check`（87 文件 704/704 + 17/17 门禁）、`pnpm probe:gates`（26/26）、`pnpm e2e`（12/12）全绿，`vendor/dsh/` 零改动 |

## 关闭条件

全部切片完成且全量验证地板全绿后，17 张缺陷卡与本收口卡同变更结案归档。
