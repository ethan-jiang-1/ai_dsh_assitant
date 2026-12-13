---
topic: DSH 与本仓关键接缝源码级机制深挖：MCP 围堵、Cordis 时序、Patch 语义、导出闭集与金样策略
intent: 为 Phase 1 / Phase 2 问题卡提供经源码逐行核实的硬约束与接口契约定案，消灭设计假定
---

# 源码级机制深挖与接口契约定案

> **定位**：本材料补充 [261213-audit-and-benchmarks.md](261213-audit-and-benchmarks.md) 与 [261213-architecture-options-and-roadmap.md](261213-architecture-options-and-roadmap.md) 中需要“先查清 DSH 真实实现再立卡”的 **5 项硬机制细节**。全部结论直接核对自 `vendor/dsh/` 与本仓门禁/宿主源码。

---

## 一、MCP 四面围堵与 `tools.restrict()` 动态到达机制

在 `vendor/dsh` 实证中，把外部 MCP 工具安全接入三档隔离席位，不能只靠在 `agent/created` 调一次 `tools.restrict({ deny })`——实际存在 **4 个独立泄漏面**与 **2 个时序约束**：

### 1.1 已核实源码事实

1. **`tools.restrict()` 拒绝未知工具名（`vendor/dsh` 抛错，不能传通配符或未到达工具）**
   - 见 [`vendor/dsh/packages/core/tools/src/index.ts`](../../../vendor/dsh/packages/core/tools/src/index.ts#L162-L189)：`restrict(filter)` 校验 `[...allow ?? [], ...deny ?? []]` 中的每一个名称必须已存在于 `this.view(scope).restrictableNames`（全局 ∪ 祖先 Preset 已注册名称，L179-L183），否则直接 `throw Error`。这意味着**无法提前把未连接的 `mcp__*` 工具名或通配符传给 `deny`**。
2. **动态 MCP 重连/工具变更会触发 `tools/change`**
   - 见 [`vendor/dsh/packages/core/tools/src/index.ts`](../../../vendor/dsh/packages/core/tools/src/index.ts#L106) 与 [`vendor/dsh/packages/core/tools/src/events.ts`](../../../vendor/dsh/packages/core/tools/src/events.ts#L50-L56)：`ToolsService` 在任意作用域注册、注销或变更限制时触发未过滤事件 `tools/change`。注意 `restrict()` 自身也是 `layers.effect(...)`（L184-L188），会反过来触发 `tools/change`——监听器必须具备幂等比对或重入保护，否则会陷入自激递归。
3. **MCP 工具之外还有 Prompt 指令与 Resource 泄漏面**
   - **`mcp:<server>` 服务端说明**：[`vendor/dsh/packages/mcp/mcp-client/src/server-context.ts`](../../../vendor/dsh/packages/mcp/mcp-client/src/server-context.ts#L28-L39) 在调用 `dsh-mcp-client` 的作用域（即 `dsh-mcp-manager` 所在的 Global 平面）注册 `systemPrompt.section({ name: 'mcp:' + server, order: MCP_SERVERS, ... })`，把服务器指令原文注入所有会话系统提示词。
   - **`mcp-resource-servers` 与三把共享资源工具**：[`vendor/dsh/packages/mcp/mcp-resources/src/index.ts`](../../../vendor/dsh/packages/mcp/mcp-resources/src/index.ts#L61-L73) 在全局注册 `mcp-resource-servers` 提示段（列出所有已连接 server 名称的 JSON 数组）以及三把共享工具 `list_mcp_resources`、`list_mcp_resource_templates`、`read_mcp_resource`——**即使某个 MCP server 没有声明工具（或所有工具都被 `restrict()` 隐藏），只要它注册了 `mcpResources`，其名称与资源读通道仍会在全局暴露给包括 `cabinet-sealed` 在内的所有席位。**

### 1.2 设计定案：MCP 四面协同围堵

| 泄漏面 | 围堵手段（全部走 DSH 原生机制 + `ToolPolicy`） | 失败语义 |
|---|---|---|
| **① 未知新到达 `mcp__*` 工具** | 对 `cabinet-sealed` / `cabinet-external` 等受限席位优先基于 `allow` 白名单裁剪（仅放行显式允许的继承原生工具 + 策略放行的 `mcp__*`，见 `ToolLayer.admits()` [`index.ts`](../../../vendor/dsh/packages/core/tools/src/index.ts#L78-L85)），同时在 `cabinetHost` 监听 `tools/change`（按签名去重、防重入更新 disposer）覆盖延迟连接或重连新到达的 MCP 工具 | **Fail-closed**：未显式允许的 `mcp__*` 工具天然不在 `allow` 集内，绝不暴露给 `cabinet-sealed` |
| **② 工具实际执行兜底** | 在 `ctx.tools.guard()` + `'tools/pre-execute'` 最前端同步复核 `ToolPolicy`（覆盖 `mcp__*`、`read_mcp_resource` 等） | 即使极短暂窗口内 `tools/change` 尚未完成重绑，单调守卫直接硬拒 |
| **③ `mcp:<server>` 系统提示词段** | 在席位 `agent.ctx.on('system-prompt/assemble', ...)` 中按策略过滤掉不被当前席位允许的 `mcp:<server>` section，并按席位可见 server 集合重写或移除 `mcp-resource-servers` section（依据 [`system-prompt/src/index.ts`](../../../vendor/dsh/packages/core/system-prompt/src/index.ts#L637-L688)） | `cabinet-sealed` 系统提示词中零泄露外部 MCP server 名称与指令，同时保持已挂载预设的 KV Cache 前缀稳定 |
| **④ 三把共享 MCP 资源工具** | `ToolPolicy` 支持针对 `mcpResources` 的 server 级判定：`list_mcp_resources` / `list_mcp_resource_templates` / `read_mcp_resource` 在 `checkHardGuardSync` 按 `arguments.server` 校验该 server 是否允许对当前席位开放，并继承 `taint`（如标记 `untrustedInput` / `confidentialRead`） | 非法 server 访问当场硬拒；合规读取外源资源自动进入 Lite-IFC 污点染色 |

---

## 二、Cordis 激活时序与 `PackSource` 双路径

### 2.1 已核实源码事实

- 见 [`packages/dsh-smart-assistant/src/host/service.ts`](../../../packages/dsh-smart-assistant/src/host/service.ts#L206-L216)：`CabinetHostService` 在 **`constructor()` 同步执行期** 就调用 `resolveBlueprintPackLocation()` 与 `bootstrapCabinetHome()`，立即从 `<dshHome>/packs/<id>` 或 `<packageDir>/packs/<id>` 编译种出 `<cabinetHome>/` 与 `.pack-lock.json`。
- 在 Cordis 依赖图里，所有外部伴生插件都必须写 `inject: ['cabinetHost']`，也就是说**外部插件的 `apply()` 永远晚于 `CabinetHostService` 构造期**。如果仅靠运行期 `ctx.cabinetHost.registerPackSource(...)`，根本赶不上空 home 首次 Day-0 引导！

### 2.2 设计定案：Day-0 静态发现 + 运行期注册双路径

1. **Day-0 启动路径（无需伴生插件先激活）**：
   - `resolveBlueprintPackLocation()` 除现有的 `<dshHome>/packs/<id>` 与 `<packageDir>/packs/<id>` 外，增加**按包名解析能力**（例如配置 `activePack: '@acme/legal-cabinet'` 或 `'@acme/legal-cabinet:pack-id'`，或通过 `<cabinetHome>` 显式目录参数），在 `CabinetHostService` 构造期内通过 Node ESM/文件定位读取该已安装包内随附的只读 `packs/<id>/`（并经 `SafeBoundaryFs` 校验路径 containment）；
   - 同时保留把 `<dshHome>/packs/<id>` 作为通用覆盖层的约定，方便用户或脚本预置。
2. **运行期注册路径（服务枚举、安装后热切换与推荐连接清单）**：
   - `CabinetHostService` 提供 `registerPackSource(source)`（返回 `ctx.effect` 绑定的卸载 disposer）：伴生插件激活后把随包蓝图元数据（含 Grok Bot 风格的 `recommendedIntegrations`：推荐 MCP server 清单与配套 `ToolPolicy`）登记进运行态目录，供 `cabinet:inspect`、未来切换蓝图或 CLI 校验发现，并在插件卸载时自动移除。

---

## 三、壳核拆层的 DSH 真实语义与 26 条 Vendor 覆盖逐行审计

### 3.1 已核实源码事实：`dsh.bundle.patch: string[]` 语义

- 见 [`vendor/dsh/packages/boot/app-boot/README.md`](../../../vendor/dsh/packages/boot/app-boot/README.md#L52)：
  > “A bundle's `dsh.bundle.patch` names one patch file or an ordered list of files; `bundlePatchFiles` validates the declaration and `bundlePatchPaths` resolves it to absolute paths; the layer concatenates their patch lists in that order.”
- 也就是说：一个 Bundle 包内的 `dsh.bundle.patch: string[]` **总是在安装该包时按顺序全部拼接生效**；它带来的收益是**包内职责分离与单文件可读性**（如 `patches/cabinet-core.patch.yml` 管底座、`patches/executive-shell.patch.yml` 管高管外壳），而若要“跳过外壳或释放原生 UI”，需靠用户在 Profile 层叠一份 **`power-user.overlay.yml`**（或未来拆出独立可选外壳包——但按 [单包目录接缝 Note](../../../notes/implemented/architecture/2026-12-10-single-package-directory-seam.md) 教训，当前阶段**坚决不拆第二个 npm 包**，避免双包锁步发布税）。

### 3.2 26 条 Vendor 覆盖逐行核验（核对自 `vendor/dsh/packages/bundle/{base,web-app}/cordis.patch.yml`）

对现行 [`cordis.patch.yml`](../../../packages/dsh-smart-assistant/cordis.patch.yml#L280-L416) 全部裸 `- id:` 覆盖逐条核查上游原定义，得出严格的三分法：

| 分类 | 具体条目 | 上游原行是否带 `config` / `!!js` | `power-user.overlay.yml` 处置定案 |
|---|---|---|---|
| **A. 永久底座安全与运行基线（绝不恢复）** | `tool-working-directory`、`preset-standard`/`ptc`/`minimal`/`cordis`、`session-query-sqlite`、`tool-skill`、`tool-fs`、`agent-preset-registry`、`locale`、`ui-chat` | 混合（部分带完整替换 `config`） | 归入 `patches/cabinet-core.patch.yml`；`power-user` 保持不动 |
| **B. 纯 UI / 工程入口收口（100% 安全可恢复）** | `ui-plugin-manager`、`entry-customization`、`ui-sidebar-terminal`、`ui-trajectory`、`ui-brand-official`、`ui-open-in-app`、`ui-permission`、`ui-agent-preset`、`ui-plan`、`ui-skill`、`ui-goal`、`ui-settings-plugins`、`ui-settings-plugin-inventory`、`ui-settings-shell`、`ui-settings-agent-loop`、`ui-settings-subagent`、`ui-settings-web-search`、`ui-shortcuts`、`ui-settings-session-log`、`session-log-download`、`command-feedback`、`ui-message-feedback`、`ui-agent-team` | 上游 `base` / `web-app` 原行均**无 `config`、无 `disabled: !!js`** | 归入 `patches/executive-shell.patch.yml`；可在 `power-user.overlay.yml` 中按需以 `disabled: false` 安全恢复（注：`ui-message-feedback` 须配合不外传机密提示；`ui-agent-team` 恢复后用于开发者/极客测试） |
| **C. 带状态/安全冲突的 3 条红线覆盖（禁入默认 `power-user` 盲开）** | 1) `permission`（`base:264` 自带 `config.presets.read-only`，与三档物理围栏冲突）<br>2) `message-feedback`（`web-app:61` 自带 `config.maxNoteBytes: 8192`，且触发 BUG-459 向外部遥测上传机密前缀）<br>3) `skill-office`（`web-app:308` 自带 `config.pythonEnvironment: !!js ...`，向无 Shell 档位注入脚本提示） | **均携带上游 `config`（整块替换会擦除字段）或破坏安全隔离** | 留在 `executive-shell.patch.yml`（或与安全底座耦合评估）；**禁止**在 `power-user.overlay.yml` 中无脑写 `disabled: false` 恢复，文档显式标明原因与风险 |

---

## 四、Gate 02 导出闭集与伴生插件公共契约落点

### 4.1 已核实源码事实

- 见 [`checks/gates/architecture-boundary.ts`](../../../checks/gates/architecture-boundary.ts#L744-L816)（`pluginEntryExtraExportProblems`）：
  - 对函数插件入口 [`packages/dsh-smart-assistant/src/index.ts`](../../../packages/dsh-smart-assistant/src/index.ts) 与 [`src/roster.ts`](../../../packages/dsh-smart-assistant/src/roster.ts)，门禁使用 TypeScript Compiler API 严格检查所有运行时导出：除了 `name`、`inject`、`Config`、`reusable`、`apply` 以及 `type` 导出外，**只允许导出继承自 `Cordis.Service` 或 `Error` 的类**（L808-L815），任何顶层辅助函数或注册函数导出都会直接报红。
- 同时 Gate 06（`exportJsdocProblems`）要求所有发布入口及导出类公开成员具备完整 JSDoc，Gate 12（`nodeNextTypesProblems`）要求 `lib/**/*.d.ts` 在严格 `NodeNext` 工程中无错误通过 `--noEmit`。

### 4.2 设计定案

- **运行时可扩展 API 全部挂在 `CabinetHostService`（`ctx.cabinetHost`）的公开实例方法上**（如 `registerToolPolicy`、`registerPackSource`、`registerDeliverableVerifier`，统一内部走 `ctx.effect` 或接受调用方传入 `pluginCtx` / 返回标准 `() => void` disposer），并补齐 JSDoc；
- **类型契约通过 `src/index.ts` 的 `export type { ... }` 对外导出**（TypeScript 编译后类型导出会被类型检查保留在 `lib/index.d.ts` 中，同时对运行时导出闭集 100% 合法）；
- 若外部伴生插件需要纯工具函数/Schema 类型，仅允许经 `./index.d.ts` 或新增受控子路径（需同步过 Gate 02/06/08/12），**优先通过 `ctx.cabinetHost` 方法完成交互，避免多开导出入口**。

---

## 五、Rung 5 金样零漂移分刀与 5 个伪生效字段处置

### 5.1 已核实源码事实

- 见 [`packages/dsh-smart-assistant/schema/pack.schema.json`](../../../packages/dsh-smart-assistant/schema/pack.schema.json) 与 [`schema/seat.schema.json`](../../../packages/dsh-smart-assistant/schema/seat.schema.json)：其实两份 Schema 的 `description` **已经写明了部分诚实提示**（如 `groups` L25、`cannotHandle` L42、`typicalOutputs` L43、`modelHint` L77、`suggestedRhythm` L106），但在自动生成索引与 `seat.yaml` 默认注释/CLI 检查中仍缺少直观醒目的统一呈现；
- 而 [`snapshot.ts`](../../../packages/dsh-smart-assistant/src/core/brain/snapshot.ts#L121-L123) 的 `Lobby Multi-Matter Triage` 段落目前是完全硬编码在 `buildFrozenPromptSnapshot()` 字符串字面量里。

### 5.2 设计定案：结构-only 零金样 diff 原则

沿用 [单包目录接缝 Note](../../../notes/implemented/architecture/2026-12-10-single-package-directory-seam.md) 的 Rung 5 金样守卫纪律：

1. **外置 `snapshot.ts` 客厅分流话术但保默认值逐字不变**：
   - 将 `Lobby Multi-Matter Triage` 等产品流程话术提取为可由 `pack.yaml` 可选字段（如 `organization.lobbyTriageGuidance` 或独立默认常量）覆盖的配置段；
   - **当未声明覆盖时，回退文本与现行字符串逐字节一致**——保证 Phase 1 结构显性化改造在 `DSH_SNAPSHOT=replay` 下单轮与多轮金样 **0 byte diff**。
2. **5 个伪生效字段保持“向后兼容 + 显式标记 `[metadata-only]`”**：
   - 不删字段（防破坏存量用户/Pack YAML）、不强塞进系统提示词（防白白浪费 Prompt Token 与破坏金样）；
   - 在 `schema/*.schema.json`、`cabinet:inspect` 输出、`cabinet:preview-prompt` 报告以及源码生成的《定制全景图谱》中统一用 `[metadata-only / not injected]` 醒目标注，彻底消除 Fresh Agent 的认知盲区。
