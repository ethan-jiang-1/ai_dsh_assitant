# Agent Note: Fresh Coding Agent 显性单源图谱与单包内壳核 Patch 拆层

Status: implemented

## Problem

在显性蓝图包与单包目录接缝落地之后，首次继承本仓的 Coding Agent 仍面对四类隐式摩擦：

1. **工具与安全边界多处重复登记**：宿主自带工具、`RESTRICTABLE_NATIVE_TOOLS_BY_TIER`、`WRITE_TOOLS`、`READ_TOOLS`、`RECURSIVE_SEARCH_TOOLS`、`UNTRUSTED_PRODUCER_TOOLS`、`BOUND_ONLY_HOST_TOOLS` 与 Gate 4 禁用原生插件清单分别写在 `capabilities.ts`、`guard.ts`、`budget.ts`、`write-approver.ts`、`ifc-hooks.ts`、`pack.ts` 与 `checks/gates/architecture-boundary.ts` 中，新增或调整任一工具都需要跨多处同步。
2. **`[metadata-only]` 字段口径分散与客厅分流策略硬编码**：`organization.groups`、`routing.cannotHandle`、`routing.typicalOutputs`、`modelProfile.modelHint`、`suggestedRhythm` 虽在 Schema 注释与参考文档中提及不进提示词，但在 `cabinet:inspect` / `cabinet:preview-prompt` 输出中缺少统一标记；同时 `snapshot.ts` 将 `Lobby Multi-Matter Triage` 指导文案及 28 字委派截断常量硬编码在核心函数内部，蓝图包无法在不改源码的前提下调整主理人客厅分流话术。
3. **跨层定制表面缺少机器派生总图**：新接手的 Agent 需分散翻查源码、Schema、YAML 覆写与客户端槽位才能确认“改哪里、走哪一阶扩展、哪些字段真正进入模型请求”。
4. **安全底座与桌面端纯 UI 收口耦合在单体 `cordis.patch.yml`**：`tool-working-directory`、`permission`、`message-feedback`、`skill-office` 等安全/配置红线与 23 条纯零配置高管 UI 降噪行同处一文件，开发者想恢复插件管理、轨迹面板或 Agent Teams 等生态入口时无结构化边界可依。

## Decision

围绕“单源多重消费 + 源码自动派生图谱 + 单包内 DSH 原生 Patch 数组拆层”收敛为四项结构定案：

1. **单一工具与策略真源（[`tool-catalog.ts`](../../../packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts)）**：
   - 在纯核中建立唯一 `TOOL_CATALOG` 与 `TIER_FORBIDDEN_PLUGIN_SLUGS`（严格零 `@deepseek-ai/*`、零 `node:*`、零 TS 参数属性，支持在 bare Node 24 strip-only 模式下被门禁直接导入）；
   - `capabilities.ts`、`pack.ts`、`guard.ts`、`budget.ts`、`write-approver.ts`、`ifc-hooks.ts`（经 `src/core/index.ts` barrel）与 Gate 4（`presetIsolationProblems`）全部由该表派生各自运行时集合，消除手工抄录副本。
2. **诚实 `[metadata-only / not injected]` 统一标记与客厅分流策略可配外置（[`snapshot-defaults.ts`](../../../packages/dsh-smart-assistant/src/core/brain/snapshot-defaults.ts)）**：
   - 将 `PEER_ROUTING_CUE_MAX_CHARS = 28` 与 `DEFAULT_LOBBY_MULTI_MATTER_TRIAGE_GUIDANCE` 抽为纯核常量，并在 `pack.yaml` `organization.lobbyTriageGuidance` 与 `PromptSnapshotInput` 提供可选覆盖；未配置时逐字节回落默认字符串，保持 Rung 5 金样零漂移；
   - 在 `pack.schema.json`、`seat.schema.json`、`formatCabinetInspection` 与 `formatPromptPreviewReport` 中统一使用 `[metadata-only / not injected]` 标记全部 5 个不进提示词字段并显式展示 28 字截断上限。
3. **源码派生《定制全景图谱》与五阶定制 Cookbook**：
   - 由 [`gen-customization-atlas.ts`](../../../tools/build/gen-customization-atlas.ts) 从 `TOOL_CATALOG`、`snapshot-defaults.ts`、`schema/*.schema.json`、Split Bundle Patches、`product.md` 覆写台账及客户端 `SlotMap` / `--dsw-*` AST 扫描自动生成 [`customization-atlas.generated.md`](../../../docs/reference/customization-atlas.generated.md)；
   - 将新鲜度检查 `customizationAtlasFreshnessProblems` 直接并入既有 Gate 8（配 `tests/checks/v2-gates.test.ts` 与 `tools/maintenance/probe-gates.ts` 负控探针），无需另立纯文档元门禁；同步提供 [`companion-extension-cookbook.md`](../../../docs/guides/companion-extension-cookbook.md) 明确 L0–L4 扩展阶梯。
4. **单包内有序 `dsh.bundle.patch` 拆层与 Overlay 安全边界**：
   - 保持 [单包目录接缝](2026-12-10-single-package-directory-seam.md) 不拆第二 npm 包，利用 DSH 原生 `dsh.bundle.patch: string[]` 将组合拆为 [`cabinet-core.patch.yml`](../../../packages/dsh-smart-assistant/patches/cabinet-core.patch.yml)（宿主节点、3 档预设、core 覆写与 4 条安全/配置红线 `tool-working-directory` / `permission` / `message-feedback` / `skill-office`）与 [`executive-shell.patch.yml`](../../../packages/dsh-smart-assistant/patches/executive-shell.patch.yml)（23 条纯零配置高管 UI 降噪行）；
   - 提供可选 [`power-user.overlay.yml`](../../../tools/dev/overlays/power-user.overlay.yml) 仅恢复零配置开发者 UI，并通过 Gate 8 `powerUserOverlaySafetyProblems` 机械阻止触及 4 条安全红线、`ui-sidebar` 或写入裸 `config:` 覆写块。

## Alternatives considered

- **拆出第二个独立外壳 npm 包（如 `dsh-executive-shell`）**：否决。会重新引入双包发版锁步、exports 对账与安装路径同步税，违背 [单包目录接缝](2026-12-10-single-package-directory-seam.md)；DSH `dsh.bundle.patch: string[]` 已在单包内原生支持有序多层 Patch 串联。
- **把 `cannotHandle` / `typicalOutputs` / `modelHint` / `suggestedRhythm` / `groups` 全部塞进系统提示词**：否决。无谓放大冻结热记忆头 token 占用的同时破坏 Rung 5 提示词金样基线；`SOUL.md` 与 `capabilities` 才是模型行为约束的明确宿主。
- **在 `power-user.overlay.yml` 顺带重新打开 `/permission` 或 `skill-office`**：否决。`permission` 与 `skill-office` 在上游 `vendor/dsh` 中携带 `config.presets` / `!!js` `pythonEnvironment` 且直接削弱物理三档隔离与无 Shell 预设诚实度，且 `message-feedback` 涉及离线/机密会话遥测外泄风险，均锁定在 `cabinet-core.patch.yml`。
- **单设脱离运行面的纯文档存在/字数门禁校验图谱**：否决（遵循 [词数/存在性门禁否决 Note](../../rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md)）；图谱新鲜度校验与源码派生函数共用同一渲染内核并挂载于既有 Gate 8。

## Consequences

- **收益**：工具清单、Schema `[metadata-only / not injected]` 口径、Patch 红线与客户端扩展点全部实现单源受控与机器可核；Coding Agent 可从一张派生图谱直接定位任意扩展层；高管默认桌面与 Rung 5 回放金样逐字节保持不变，同时开发者可通过 `--patch` 安全叠加生态 UI。
- **维护约束**：增改工具须落 `tool-catalog.ts` 并执行 `pnpm docs:atlas`；Gate 导入的纯核常量模块（`tool-catalog.ts`、`snapshot-defaults.ts`）必须继续避免 TS 参数属性与非 erasable 语法，以兼容 bare Node 24 下直接执行的门禁入口与负控探针。
