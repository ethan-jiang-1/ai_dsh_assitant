# Agent Note: Sentinel ToolPolicy、MCP 四面围堵与三类狗粮伴生扩展位

Status: implemented

## Problem

在显性定制图谱与单包内壳核 Patch 拆层落地之后，个人助手面向 Coding Agent 与伴生插件的真实扩展仍卡在两处结构缺口：

1. **Global MCP 工具穿透三档隔离边界**：DSH 的 `dsh-mcp-manager` 将外部 MCP 工具、Server 指令与共享资源服务注册在 Global 宿主平面。在 `cabinet-sealed`（断网）或 `cabinet-external`（无 Shell/无密）预设下，新挂接的 `mcp__*` 工具会绕过预设裁剪，带着 `mcp:<server>` prompt 段、`mcp-resource-servers` 列表以及 `list_mcp_resources` / `list_mcp_resource_templates` / `read_mcp_resource` 三把共享工具同时暴露给模型，且缺乏声明式的外部审批（`external-approval`）与污点策略绑定。
2. **伴生 Bundle 缺少不改核的扩展接口**：即使独立编写 npm Cordis 插件，也缺乏向主仓声明“该伴生包随附哪些蓝图目录（`PackSource`）”“其域内交付物需要什么附加核验规则（`DeliverableVerifier`）”以及“其引入的 MCP 工具分别允许哪些隔离档位与污点级别（`ToolPolicy`）”的统一协议；同时，`CabinetHostService` 构造期早于任何 `inject: ['cabinetHost']` 伴生插件执行 `bootstrapCabinetHome()`，若只提供运行期 `registerPackSource`，新装伴生包的行业蓝图在 Day-0 首启时无法直接种出。

## Decision

沿着“复用 DSH 原生能力、纯核零 `@deepseek-ai/*`、主包与伴生包自吃同一组契约（Dogfooding）”原则，落地四项结构定案：

1. **三源单调合并的 Sentinel `ToolPolicy` 策略引擎（[`tool-policy.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/tool-policy.ts) · [`tool-policy-store.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/tool-policy-store.ts)）**：
   - 确立三源优先级：`BUILTIN_TOOL_POLICY_RULES` < 伴生插件 `ctx.cabinetHost.registerToolPolicy(sourceId, rules)` < 用户本地 `<cabinetHome>/tool-policies.yaml`（[`tool-policies.schema.json`](../../../packages/dsh-smart-assistant/schema/tool-policies.schema.json)，且文件自身纳入 `checkHardGuardSync` 写入保护）；
   - 合并规则采用**只收紧不放宽的单调交集**：Shell/Workflow/`working_directory`/`*run_code_unsafe*` 永远锁定 `deny`；`external-web` 与含 `producesUntrusted` / `risk: 'external-approval'` 的 MCP 规则自动被钳出 `cabinet-sealed`；
   - [`guard.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/guard.ts) 与 [`ifc-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts) 统一消费 `evaluateToolPolicy`：`requiresCleanOrigin: true` 在会话已染 `untrustedInput` 时同步硬拒，`risk: 'external-approval'` 路由至 DSH 原生 `ctx.approval` 并写入 `tool-policy-ask` 审计事件，执行成功后自动传导 `producesUntrusted` / `readsConfidential` 污点；凭据保存与注入完全沿用 DSH 原生 `dsh-mcp-manager` 的 `${credential:REF}`，不在本仓重复存密。
2. **MCP 四面协同围堵（[`tool-policy-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/tool-policy-hooks.ts)）**：
   - **面 A（可见工具 fail-closed 白名单 + 防重入动态追踪）**：对受限席位计算允许进入 `agent.ctx.tools.restrict({ allow })` 的全局/Preset 祖先工具并剔除未授权与未知 `mcp__*` 工具；对可能先于插件连接后到达的动态工具监听 'tools/change' 事件与 `onToolPolicyChange`，采用 `selfEmittingDepth`、`reconcilingAgents` 重入保护与签名去重避免与 DSH 自身发出的 'tools/change' 事件形成死循环；
   - **面 B（Prompt 指令段裁剪）**：在 `agent.ctx.on('system-prompt/assemble')` 过滤未获授权的 `tool:<name>` 与 `mcp:<server>` 段，并由 `filterMcpResourceServersSectionText` 按席位策略重写或摘除 `mcp-resource-servers`；
   - **面 C（双防线同步执行拦截）**：`ctx.tools.guard` 与 `'tools/pre-execute'` 前端同步复核 `evaluateToolPolicy` 与 `requiresCleanOrigin`；
   - **面 D（共享资源工具与 URI 护栏）**：针对 `@deepseek-ai/dsh-mcp-resources` 的 `list_mcp_resources`、`list_mcp_resource_templates`、`read_mcp_resource` 按 `arguments.server` 判定准入并传导污点；同时 [`guard.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/guard.ts) 为 `read_mcp_resource` 放行经策略授权服务器上的自定义资源 URI scheme，仍严格拦截 `file:`/`view-source:`/`javascript:`/`data:`/`vbscript:` 与 `http(s)` SSRF 目标。
3. **双路径 `PackSource`、集成推荐脱敏与狗粮 `DeliverableVerifier`**：
   - **`PackSource` 双路径（[`pack.ts`](../../../packages/dsh-smart-assistant/src/core/roster/pack.ts) · [`service.ts`](../../../packages/dsh-smart-assistant/src/host/service.ts)）**：Day-0 构造期支持 `cabinet-host.activePack: "<pkg>[:<pack-id>]"` 经 `resolveFromDirs` 与 `SafeBoundaryFs` 解析已安装 npm 包内随附蓝图，解决“插件 `apply()` 晚于宿主首启种子”的时序约束；运行期同步向伴生插件暴露 `registerPackSource` / `listPackSources`；`PackManifest` / `SeatSpec` 新增可选 `recommendedIntegrations`（[`integrations.ts`](../../../packages/dsh-smart-assistant/src/core/roster/integrations.ts)），在校验期拒绝明文 Secret 与本机路径，并在 `cloneSeatSafe` 与 `export-seat` 中强制过滤剥离任何不安全凭据/本机路径（仅保留可移植符号 `credentialRefs`，同时剔除私密运行态字段）；
   - **狗粮 `DeliverableVerifier`（[`verifier.ts`](../../../packages/dsh-smart-assistant/src/core/verify/verifier.ts) · [`verify-tool.ts`](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts)）**：内置算术、引文、决议备忘录与新鲜度检查以 `id: 'cabinet:builtin-deliverable'`（`priority: 0`）通过 `host.registerDeliverableVerifier(...)` 挂载，伴生插件通过同一接口附加领域核验规则（仅同步/结构核验，绝不执行席位提供脚本）；
   - **公共 API 收敛**：所有扩展入口继续挂在 [`CabinetHostService`](../../../packages/dsh-smart-assistant/src/host/service.ts) 实例方法，公共契约仅经 [`src/index.ts`](../../../packages/dsh-smart-assistant/src/index.ts) `export type` + 完整 JSDoc 暴露，满足 Gate 02 导出闭集、Gate 06 与 `NodeNext` `.d.ts`（Gate 12）要求。
4. **可执行 CI 样本（[`tests/fixtures/reference-companion-bundle/`](../../../tests/fixtures/reference-companion-bundle/index.ts)）**：
   - 在真实 Cordis `boot()` 组合下以独立伴生包 `@cabinet-test/reference-companion` 零改动覆盖内置主包 `src/`，同时挂载模拟全局 MCP server（含工具、`mcp:<server>` 与 `@deepseek-ai/dsh-mcp-resources`），端到端验证四面围堵、`approval/request` 审批、污点传导、Day-0 `activePack` 与 HMR `dispose()` 归零。

## Alternatives considered

- **在 `dsh-smart-assistant` 内部自建第二套插件注册表 / 动态加载器**：否决（遵守 [第三方组装否决 Note](../../rejected/architecture/2026-11-27-thirdparty-plugin-assembly-and-ecosystem-deps.md) 与 [单包目录接缝 Note](2026-12-10-single-package-directory-seam.md)）；Cordis `Loader` + `inject: ['cabinetHost']` + `ctx.effect` 已提供完备的生命周期与 HMR 卸载语义。
- **仅靠 `tools.restrict({ deny })` 黑名单屏蔽已知坏工具**：否决。Global MCP server 的工具名在配置时才确定（甚至延迟连接时才注册），黑名单无法拦住未知新工具在至少一轮推理中泄露，必须按 `allowedTiers` 做 fail-closed 白名单并与 'tools/change' 事件联动。
- **要求用户手工复制伴生包 `packs/` 到 `<dshHome>/packs/` 代替构造期包解析**：否决。`CabinetHostService` 构造期已执行首启引导，`activePack: '<pkg>[:<pack-id>]'` 让纯依赖安装 + profile 配置的 Day-0 启动即可直接种出伴生行业编队。
- **提前抽象独立 `TriggerRegistry` 与第四档物理预设**：否决。触发能力直接复用 DSH `ctx.webhookRuntime` / `ScheduleService`，三档物理预设仍完整覆盖通用、外网只读与断网机密三类隔离边界，避免无第二消费方的过早抽象。

## Consequences

- **收益**：伴生插件与本地策略在不接触主包源码的前提下获得安全可控的 MCP 工具准入、行业蓝图首启与交付核验扩展能力；受限隔离档（尤其 `cabinet-sealed`）面对全球注册 MCP 工具与共享资源达到 fail-closed 零泄漏。
- **维护约束**：任何新增原生高危/外源工具仍先入 [`tool-catalog.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts)，涉及全域默认档位与污点语义时同步更新 `BUILTIN_TOOL_POLICY_RULES` 并运行 `pnpm docs:atlas`；公共类型导出改动须同步保障 `NodeNext` `.d.ts` 与 JSDoc 门禁通过。
