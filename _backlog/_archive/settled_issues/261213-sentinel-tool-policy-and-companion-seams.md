---
status: 已结
opened: 2026-12-13
---

# 推敲：Phase 2 — Sentinel ToolPolicy / MCP 四面围堵与三类狗粮伴生扩展位

> 立卡：2026-12-13 ｜ 状态：已结 ｜ 类型：Feature ｜ 可关闭：是 ｜ 毕业：做现在 ｜ 去向：implemented ｜ 审查：agent — S1–S4 代码/测试/图谱/文档与全量门禁复核通过

**问题与期望结果：** 个人助手最核心的定制需求是接入外部 MCP 工具（邮件/日历/Notion/飞书/Linear）与领域蓝图/核验规则。然而 `vendor/dsh` 的 `dsh-mcp-manager` 仅治理 Global 宿主平面，导致新挂接的 MCP 工具、Server 指令与共享资源工具会直接穿透进入断网档 `cabinet-sealed` 且不触发 Lite-IFC 染色或动作审批；同时伴生 Bundle 也缺乏在不修改核心源码前提下扩展蓝图与交付物核验器的受控接口。期望交付：**① Sentinel `ToolPolicy` 策略层与 MCP 四面围堵**，**② 3 个自吃狗粮（Dogfooding）极薄扩展位**（`ToolPolicy`、`PackSource`、`DeliverableVerifier`），**③ 1 个纳入 CI 的 Reference Companion Bundle 实证样本**，证明“零改动 `packages/dsh-smart-assistant/src/` 即可完成深度个人助手定制”。
**当前情况：** S1–S4 已全部落地并完成实证测试与文档/图谱/`implemented` Agent Note 同步，现正式结案归档。前置依赖 Phase 1 卡 [261213-customization-legibility-and-shell-split.md](261213-customization-legibility-and-shell-split.md) 与前置研究 [261213-extensible-customization-framework](../research/261213-extensible-customization-framework/README.md) 均已双双结案归档；完整决策理由归档于 [implemented Note](../../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md)。
**未决问题：** 无（本卡范围全部完成）。
**下一步：** 已结案归档，后续伴生扩展遵循 [`docs/guides/companion-extension-cookbook.md`](../../../docs/guides/companion-extension-cookbook.md) 与 [`docs/reference/customization-atlas.generated.md`](../../../docs/reference/customization-atlas.generated.md)。

## 已知与未决

- **历史 ADR 与否决边界核对**：
  - 已核对 [`docs/contracts/security.md`](../../../docs/contracts/security.md)、[`docs/contracts/presets.md`](../../../docs/contracts/presets.md)、[`docs/contracts/data-model.md`](../../../docs/contracts/data-model.md)、[`docs/testing.md`](../../../docs/testing.md)；
  - 已核对 [`notes/rejected/`](../../../notes/rejected/AGENTS.md) 与 [`_backlog/triggers.md`](../../triggers.md)：核心包继续保持零重型第三方重包（[第三方组装否决 Note](../../../notes/rejected/architecture/2026-11-27-thirdparty-plugin-assembly-and-ecosystem-deps.md)）、零无消费者抽象（[单包目录接缝 Note](../../../notes/implemented/architecture/2026-12-10-single-package-directory-seam.md)）；不提前抽象 `TriggerRegistry`（直接消费 DSH `ctx.webhookRuntime`），暂锁三档物理预设（除非出现真实第 4 物理组合需求）；`vendor/dsh` 保持绝对只读。
- **已核实 DSH 源码硬约束（[机制深挖](../research/261213-extensible-customization-framework/261213-mechanism-deep-dive.md)）**：
  1. `tools.restrict()` 仅接受全局 ∪ Preset 祖先中**当前已存在**的工具名，否则抛错（[`vendor/dsh/packages/core/tools/src/index.ts`](../../../vendor/dsh/packages/core/tools/src/index.ts#L179-L183)）；动态 MCP 到达/重连发 `'tools/change'` 事件（[`vendor/dsh/packages/core/tools/src/events.ts`](../../../vendor/dsh/packages/core/tools/src/events.ts#L50-L56)）且 `restrict()` 自身亦触发该事件，必须带签名幂等/防重入。
  2. 全局 MCP 还会通过 [`mcp-client/src/server-context.ts`](../../../vendor/dsh/packages/mcp/mcp-client/src/server-context.ts#L28-L39) 注入 `mcp:<server>` prompt 段，并通过 [`mcp-resources/src/index.ts`](../../../vendor/dsh/packages/mcp/mcp-resources/src/index.ts#L61-L73) 注入 `mcp-resource-servers` 与 `list_mcp_resources` / `list_mcp_resource_templates` / `read_mcp_resource` 三把共享工具。
  3. [`CabinetHostService`](../../../packages/dsh-smart-assistant/src/host/service.ts#L206-L216) 构造期同步执行 `bootstrapCabinetHome()`，早于任何 `inject: ['cabinetHost']` 伴生插件的 `apply()`。
  4. Gate 02 [`pluginEntryExtraExportProblems`](../../../checks/gates/architecture-boundary.ts#L744-L816) 禁止在 [`src/index.ts`](../../../packages/dsh-smart-assistant/src/index.ts) 导出顶层非类/非协议函数；扩展 API 须挂在 `CabinetHostService` 方法上并配 `export type` + JSDoc（兼守 Gate 06 / Gate 12）。

## 方案与取舍

分四片推进，全部遵守“自吃狗粮（内置逻辑优先走同一接口）”原则：

1. **S1 · `ToolPolicy` 策略模型与三源注册（含用户 YAML 与 Host 方法）**：
   - 定义 `ToolPolicyRule`（支持精确名与安全前缀/通配匹配如 `mcp__gmail__*`、以及针对 MCP 资源的 `server` 规则）：`allowedTiers`（`cabinet-general | cabinet-external | cabinet-sealed`）、`taint`（`producesUntrusted` / `readsConfidential` / `requiresCleanOrigin`）、`risk`（`read | local-draft | external-approval | deny`）；
   - 实现三源合并（随包内置默认规则 < 伴生插件经 `CabinetHostService.registerToolPolicy(...)` 注册 < `<cabinetHome>/tool-policies.yaml` 用户覆盖，遵循物理天花板只收紧不放宽）；
   - 将 [`ifc-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts) 与 `guard.ts` 中的硬编码污点/审批判断收口到 `ToolPolicy` 引擎，`risk: 'external-approval'` 自动挂接 DSH 原生 `ctx.approval` 弹窗确认与审计日志，凭据 100% 依赖 [`dsh-mcp-manager`](../../../vendor/dsh/packages/mcp/mcp-manager/README.md) 的 `${credential:REF}`。
2. **S2 · MCP 四面围堵实现**：
   - **可见工具面**：对 `cabinet-sealed` / `cabinet-external` 等受限档优先按 `allow` 白名单做 `agent.ctx.tools.restrict()`（**fail-closed**：未显式允许的 `mcp__*` 工具默认隐藏），并在 `'tools/change'` 事件上以防重入幂等重算 disposer 应对 MCP 延迟挂载/重连；
   - **执行守卫面**：`ctx.tools.guard()` + `'tools/pre-execute'` 同步校核 `ToolPolicy`；
   - **Prompt 指令面**：在席位 `agent.ctx.on('system-prompt/assemble', ...)` 中按策略剔除未授权 `mcp:<server>` 段，并按当前席位可见 server 列表重写或移除 `mcp-resource-servers` 段；
   - **共享资源工具面**：针对 `list_mcp_resources` / `list_mcp_resource_templates` / `read_mcp_resource`，在 `checkHardGuardSync` 按 `arguments.server` 判定可见档位并传导 `untrustedInput` / `confidentialRead` 污点（同时为 `read_mcp_resource` 放行经授权服务自定义 URI scheme 并维持 `file:`/`javascript:`/`data:` 与 `http(s)` SSRF 硬拒）。
3. **S3 · `PackSource` 双路径与 `DeliverableVerifier` 狗粮扩展位**：
   - **`PackSource`**：Day-0 构造期支持 `<dshHome>/packs/<id>` 与 `activePack` 解析已安装包内随附蓝图（如 `<pkgName>` / `<pkgName>:<packId>`，经 `SafeBoundaryFs` 约束）；运行期提供 `CabinetHostService.registerPackSource(...)` 暴露给伴生插件；扩展 Pack/Seat 支持 `recommendedIntegrations`（推荐 MCP + 配套 `ToolPolicy`），`export-seat` 与 `cloneSeatSafe` 强制校验/剥离任何本地路径与真实凭据；
   - **`DeliverableVerifier`**：从 [`verify-tool.ts`](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts) 抽离内置决策备忘录/算术/引文核验注册为默认 Verifier（`cabinet:builtin-deliverable`，`priority: 0`），同时暴露 `CabinetHostService.registerDeliverableVerifier(...)`（按类型/文件特征分发）；
   - **公共类型与 JSDoc 契约**：通过 [`src/index.ts`](../../../packages/dsh-smart-assistant/src/index.ts) `export type` 导出公共扩展契约并全部补齐 JSDoc，同步刷新 `customization-atlas.generated.md` 与伴生开发 Cookbook。
4. **S4 · Reference Companion Bundle 与全链路 Rung 3–4 实证**：
   - 编写 1 个极薄 Reference Companion Bundle（独立 Bundle 测试资产 `tests/fixtures/reference-companion-bundle/`，声明 `dsh.bundle.patch`、注册自定义 `ToolPolicy` + 外部 `PackSource` + `DeliverableVerifier` + 模拟全局 MCP Server 注册）；
   - 按 [`docs/testing.md`](../../../docs/testing.md) 补齐真实 Cordis `boot()` 组合测试、HMR 卸载归零测试与 `NodeNext` `.d.ts` 验证，证明**不改动 `packages/dsh-smart-assistant/src/`** 即可完整定制与清理。

## 验收标准

1. **零内核改动扩展实证**：在不修改 `packages/dsh-smart-assistant/src/` 的前提下，Reference Companion Bundle 与全局模拟 MCP Server 经 DSH `Loader` 组合加载成功。
2. **MCP 四面围堵红绿测试全过**：
   - `cabinet-sealed` 会话的 `tools.schemas()`、`systemPrompt`（`mcp:<server>` 与 `mcp-resource-servers`）完全看不到未授权全局 MCP 工具/指令/资源服务名；
   - 即使绕过前端直接调用未授权 `mcp__*` 工具或 `read_mcp_resource(server)`，`ctx.tools.guard()` 与 `checkHardGuardSync` 仍确定性同步硬拒；
   - 动态触发 `'tools/change'`（模拟 MCP 延迟连接或重连新出工具）时自动完成防重入裁剪且无死循环；
   - 放行进入 `cabinet-external` / `cabinet-general` 的外源读取 MCP 工具自动置位 `untrustedInput`，声明为 `risk: 'external-approval'` 的动作触发原生 `ctx.approval` 并在拒批后阻断执行。
3. **狗粮位与导出安全**：`recommendedIntegrations` 导出测试确认不泄露真实凭据；`PackSource` Day-0 启动路径与运行期注册路径、`DeliverableVerifier` 自定义核验均通过真组合测试且 HMR 卸载归零。
4. **全仓门禁绿**：`pnpm check`（含 Gate 02/06/08/12 与 `NodeNext` `.d.ts` 消费测试）全绿，相关 `tests/checks/` 补齐负例红测。

## 切片台账

| 切片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| S1 | `ToolPolicy` 策略引擎 + `tool-policies.yaml` / `registerToolPolicy` + `ctx.approval` 联动 | 已完成 | `tool-policy.ts` / `tool-policy-store.ts` / `tool-policies.schema.json` / `guard.ts` / `ifc-hooks.ts`；`tests/core/tool-policy.spec.ts`（4 条）与 `schema-sync.spec.ts`（7 条）通过 |
| S2 | MCP 四面围堵（`allow` fail-closed + `'tools/change'` 防重入 + `guard` + Prompt 段与资源工具围堵） | 已完成 | `host/tool-policy-hooks.ts` + `index.ts` 接线 + `guard.ts` URI/SSRF 区分；`DSH_SNAPSHOT=replay` 13/13 逐字节 0 diff、`cabinet-composition.spec.ts` 11/11 与 `companion-and-mcp-containment.spec.ts` 通过 |
| S3 | `PackSource` Day-0/运行期双路径（含 `recommendedIntegrations` 剥离）+ `DeliverableVerifier` + 公共契约导出 | 已完成 | `roster/integrations.ts` / `roster/pack.ts` / `verify/verifier.ts` / `host/service.ts` / `host/verify-tool.ts`（自吃 `cabinet:builtin-deliverable`）+ `src/index.ts` `export type` + JSDoc；Gate 2/6/12 与 `verify` 全绿 |
| S4 | Reference Companion Bundle（含模拟全局 MCP + 组合/HMR/负控测试）+ 文档/图谱/Note 刷新 | 已完成 | `tests/fixtures/reference-companion-bundle/` + `tests/host/companion-and-mcp-containment.spec.ts`（2/2 Rung 3–4）+ `tests/checks/v2-gates.test.ts`（51/51 含真实 `NodeNext` `.d.ts`）+ `docs/reference/customization-atlas.generated.md` + `docs/contracts/security.md` / `docs/guides/companion-extension-cookbook.md` / `implemented Note` |

**阶段收口审查：** S1–S4 已完成全部全量验证（Node v24.23.0）：`pnpm build`、`pnpm docs:atlas:check`（34267 字符）、`pnpm export-dist`（55 entries, skills ×13）、`pnpm check`（5 个 tsconfig 8.49s + `oxlint --type-aware --deny-warnings` 0 告警 + `jscpd` 0% 克隆 [199 files / 71,766 lines] + Vitest 87 文件 696/696 通过 [checks=27, spec=57, e2e=2, live=1 含 `advisor-smoke.live.e2e.ts` 1/1] + `pnpm verify` 17/17）、`DSH_SNAPSHOT=replay`（13/13 逐字节 0 diff）、`pnpm probe:gates`（26/26 负控）、`pnpm dist-freshness` / `pnpm pack-parity` / `pnpm install-parity` / `pnpm release-smoke` / `pnpm upgrade-smoke`、`pnpm e2e`（12/12 冻结 CDP 旅程，0 console/request 异常）与 `pnpm walk:dirty`（walk: green）全绿，`vendor/dsh/` 零改动；决策记录已落盘 [implemented Note](../../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md)。

## 关闭条件

已满足全部验收与文档/图谱/`implemented` Agent Note 同步条件（见 [settled_issues 索引](README.md)），正式翻 `已结` 并归档。
