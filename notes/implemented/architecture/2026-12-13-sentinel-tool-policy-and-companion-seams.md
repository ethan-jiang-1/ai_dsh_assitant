# Agent Note: Sentinel ToolPolicy、MCP 四面围堵与三类狗粮伴生扩展位

Status: implemented

## Problem

在显性定制图谱与单包内壳核 Patch 拆层落地之后，个人助手面向 Coding Agent 与伴生插件的真实扩展仍卡在两处结构缺口：

1. **Global MCP 工具穿透三档隔离边界**：DSH 的 `dsh-mcp-manager` 将外部 MCP 工具、Server 指令与共享资源服务注册在 Global 宿主平面。在 `cabinet-sealed`（断网）或 `cabinet-external`（无 Shell/无密）预设下，新挂接的 `mcp__*` 工具会绕过预设裁剪，带着 `mcp:<server>` prompt 段、`mcp-resource-servers` 列表以及 `list_mcp_resources` / `list_mcp_resource_templates` / `read_mcp_resource` 三把共享工具同时暴露给模型，且缺乏声明式的外部审批（`external-approval`）与污点策略绑定。
2. **伴生 Bundle 缺少不改核的扩展接口**：即使独立编写 npm Cordis 插件，也缺乏向主仓声明“该伴生包随附哪些蓝图目录（`PackSource`）”“其域内交付物需要什么附加核验规则（`DeliverableVerifier`）”以及“其引入的 MCP 工具分别允许哪些隔离档位与污点级别（`ToolPolicy`）”的统一协议；同时，`CabinetHostService` 构造期早于任何 `inject: ['cabinetHost']` 伴生插件执行 `bootstrapCabinetHome()`，若只提供运行期 `registerPackSource`，新装伴生包的行业蓝图在 Day-0 首启时无法直接种出。

## Decision

沿着“复用 DSH 原生能力、纯核零 `@deepseek-ai/*`、主包与伴生包自吃同一组契约（Dogfooding）”原则，落地四项结构定案：

1. **三源单调合并的 Sentinel `ToolPolicy` 策略引擎（[`tool-policy.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/tool-policy.ts) · [`tool-policy-store.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/tool-policy-store.ts)）**：
   - 确立三源优先级：`BUILTIN_TOOL_POLICY_RULES` < 伴生插件 `ctx.cabinetHost.registerToolPolicy(sourceId, rules)` < 用户本地 `<cabinetHome>/tool-policies.yaml`（[`tool-policies.schema.json`](../../../packages/dsh-smart-assistant/schema/tool-policies.schema.json)，且文件自身纳入 `checkHardGuardSync` 写入保护、`cabinet:validate` 与 dev 实例 mtime 跟踪）；
   - 合并规则采用**只收紧不放宽的单调交集与宽通配符双防线**：`web_search` / `web_fetch` 物理收归 `cabinet-external`，Shell/Workflow/`working_directory`/`*run_code_unsafe*` 永远锁定 `deny`；所有 `mcp__*` 与 `mcp-resource:*` 规则无条件被钳出 `cabinet-sealed`（全四面物理零 MCP），且在校验期与 `compileToolPolicySnapshot` 编译期双层拒绝 `*`/`mcp_*`/`mcp__*`/`mcp-resource:*`/`web*` 等非 `deny` 宽通配符，伴生 MCP 须具备具体服务匹配；支持可选 `pathSemantics?: 'local-fs' | 'remote-route'`（默认 `'local-fs'`，多规则合并只严不松）与 `channelKind?: 'browser' | 'web-fetch' | 'external-api' | 'local'`（单调收紧，不可将已知浏览器/网页工具降级为本地）；
   - **「谁可以放宽」比「放宽什么」更关键（2026-12-14 补，BUG-653/654/655）**：三源合并的单调性只覆盖了「多规则取严」，漏掉了「单条规则本身就比默认更松」这一类。补三条来源分级不变式，并把 `mcp__<server>__<action>` 的语义判定收敛到一个函数 [`classifyMcpToolName`](../../../packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts)（`tool-policy.ts` 与 `guard.ts` 都读它，不再各推一遍）：
     - **`pathSemantics: 'remote-route'` 只能由主人放宽**：它等于关闭 5b/5c/5d 本地路径围栏，是**放宽**而非收紧；被约束方（伴生插件）自证豁免会把 tighten-only 不变式反转成「被监管者自定义监管」，故在 `clampToPhysicalCeiling` 里按 `sourceKind` 分级——只有 `user`（`tool-policies.yaml`）保留，伴生一律钳回 `local-fs`；`guard` 的豁免分支再加 `!isWrite && risk === 'read'` 双条件兜底。
     - **写语义是读动词白名单而不是写动词黑名单**：动作段命中读动词（`read|get|list|search|query|describe|export|download|log|...`）才算只读；命中写动词（含 `commit|push|apply|run|execute|store|...`）一律按写；**枚举不到的动词按写处理**（fail-closed），因此新增动词永远不会像 `commit`/`push` 那样漏过只读能力检查与写围栏。
     - **放宽的唯一出口是主人显式声明**：`resolveProposal` 级别的 `readOnlyIntent`（决策字段）= 生效 `risk` 为 `read` 且命中的规则里有一条来自 `user` 层。它只影响「枚举不到的动词」，已知写动词任何层都改不成读——所以主人能救「误判的只读工具」，不能把 `mcp__git__commit` 声明成读。
   - **名称分类按服务段而非整名关键词**：`mcp__<server>__<action>` 的 `<server>` 段决定它是不是浏览器/抓取服务（`fetch|chrome|playwright|brave|tavily|...`，整 token 匹配），动作段只有整词等于 `fetch|fetch_url|web_search|navigate|goto` 才升级。`search_deals` 这类业务动作不再被当成公网工具而撞 URL 白名单 / `confidentialRead` 硬拒 / 浏览器上传围栏，`edge_case_reader` 也不再因为名字里有 `edge` 被判成浏览器。业务工具仍受危险 scheme 与 SSRF 检查。
   - [`guard.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/guard.ts) 与 [`ifc-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts) 统一消费 `evaluateToolPolicy` 与即时 `buildHardGuardContext`（无跨审批 TOCTOU 缓存）：`requiresCleanOrigin: true` 在会话已染 `untrustedInput` 时同步硬拒；持有 `confidentialRead` 时扩展公网/浏览器工具（含 `mcp__fetch__*`/`mcp__chrome__*` 等网页/浏览器 MCP 与 `channelKind: 'browser' | 'web-fetch'`，Layer 2 DNS SSRF 同步覆盖）及携带 `http(s)://` URL 参数的任意 `mcp__*` 工具同步硬拒，调用其他已授权 `mcp__*`/`MCP_RESOURCE_TOOLS` 必走带 SHA-256 哈希的原生活审；若 `confidentialRead && untrustedInput` 同步成立（致命三角），`checkHardGuardSync` 同步硬拒全部外联；真实分发后返回 `result.isError: true`（排除 `ToolNotFoundError`/`ABORTED`）仍按策略传导污点；凭据保存与注入完全沿用 DSH 原生 `dsh-mcp-manager` 的 `${credential:REF}`，不在本仓重复存密。
2. **MCP 四面协同围堵与动态席位/工具收敛（[`tool-policy-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/tool-policy-hooks.ts) · [`verify-tool.ts`](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts) · [`calc.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/calc.ts)）**：
   - **面 A（可见工具 fail-closed 事务性白名单 + Preset 范围刷新）**：由 `isToolAllowedInSeatSurface` 统一面 A/面 B 准入，通过 `presetToolsByPreset` + `acquireScope(preset)` 与 `'agent-preset/selected'`/`'tools/change'` 刷新预设切换后的真实工具集；`agent.ctx.tools.restrict({ allow })` 采用**先安装新限制层再释放旧层**的无空窗切换，若初始绑定失败则立即启用 `allow: []` + `restrictionFailed` 同步硬拒兜底锁死非宿主工具；
   - **面 B（Prompt 指令段裁剪）**：在 `agent.ctx.on('system-prompt/assemble')` 以同一 `isToolAllowedInSeatSurface` 过滤未获授权的 `tool:<name>` 与 `mcp:<server>` 段，并由 `filterMcpResourceServersSectionText` 按席位策略重写或摘除 `mcp-resource-servers`；
   - **面 C（双防线同步执行拦截 & 精细路径分流）**：`ctx.tools.guard` 与 `'tools/pre-execute'` 前端每次现场构建 `HardGuardContext`；所有非浏览器 MCP 均强制经过凭据/波浪号、控制面目标（`cabinet.yaml`/`seat.yaml`/`tool-policies.yaml`/`shared/*.json`/`audit/`）与 `read-only` 写入参数拦截，仅当规则显式声明 `pathSemantics: 'remote-route'`、路径不在宿主/数据/工作台/授权根下且磁盘不存在该本地文件时跳过 `5c/5d` 跨密级本地目录围栏；`cabinet_calc` 经 `ignoreToolDenyList` 独立运行 `checkPath` 路径与 `shared/knowledge/` 机密拦截（不被 `disableNativeTools: ['read']` 误杀）并按全部 `filesRead`（无论成功报错）传导污点与不可信包裹；`verify-tool.ts` 与 `dispatch-coordinator.ts` 均改在 `execute` 现场动态解析 `seat`/`cwd` 并支持 `cabinet_calc`/`session_recall` 热插拔；
   - **面 D（共享资源工具、URI 护栏与原生选择器锁）**：针对 `@deepseek-ai/dsh-mcp-resources` 按 `arguments.server` 判定准入并传导污点（`cabinet-sealed` 物理全拒）；[`roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts) 在 `ctx.effect` 内以保持 `(agent, agentPreset)` 签名的方式包装 `agentPresets.select`，基于 `classifySessionRole` 与 `resolveEffectiveSeat` 拒绝绑定席位、专事、`primary-topic` 主场话题会话及宿主绑定的专席子代理跨预设越权切档（放行 `ephemeral` 会话与同预设同步），并随 HMR 卸载还原。
3. **双路径 `PackSource`、符号链接防线、不毁锁种子与隔离 `DeliverableVerifier`**：
   - **`PackSource` 双路径（[`pack.ts`](../../../packages/dsh-smart-assistant/src/core/roster/pack.ts) · [`service.ts`](../../../packages/dsh-smart-assistant/src/host/service.ts)）**：Day-0 `activePack` 支持未加作用域 npm 包并阻断 `<dshHome>/packs/<id>` 符号链接；`loadEffectiveCabinetManifest` 与 `writeSeatYaml` 经 `SafeBoundaryFs`/`lstat` 严拒 `advisors/<id>` 与 `seat.yaml` 符号链接提权；`importSeat` 回连主席经 `writeSeatYaml` 保留主席 `routines`；`bootstrapCabinetHome` 在 `<cabinetHome>` 已由异包初始化时跳过播种且绝不改写 `.pack-lock.json` 仅返明确告警；`/cabinet-diagnostics status` 回显全部已注册扩展源；
   - **狗粮及隔离 `DeliverableVerifier`（[`verifier.ts`](../../../packages/dsh-smart-assistant/src/core/verify/verifier.ts) · [`verify-tool.ts`](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts)）**：内置检查以 `id: 'cabinet:builtin-deliverable'`（`priority: 0`）挂载；所有非内置伴生 `DeliverableVerifier`（`match` 与 `verify`）均被独立 `try/catch` + 5s 超时 fail-closed 隔离——异常或超时转记阻塞 `issues`（不落绿标收据、不崩掉内置检查与其余核验器）；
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
- **改动 `classifyMcpToolName` 前先问一句「这个判定还能不能被单条规则放宽」**：能放宽的只允许 `sourceKind === 'user'`，且只能放宽「枚举不到」，不能放宽「已知写」。往 `MCP_READ_VERBS` 加词等于放宽一类工具（任何带该动词的 MCP 都变成只读），必须同时确认它不可能是写操作；漏加只会更严，不会泄漏。
