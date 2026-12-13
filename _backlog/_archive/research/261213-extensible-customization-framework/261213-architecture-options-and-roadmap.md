---
topic: 显性化与柔韧定制框架四方案比较、Owner 推荐架构定案与分阶段路线图
intent: 收敛面向 Coding Agent 定制者的长期演进蓝图，作为拆立实施 issue 卡的定性依据
---

# 方案比较、Owner 架构定案与分阶段路线图

> 前置现状审计与外部标杆对照见 [261213-audit-and-benchmarks.md](261213-audit-and-benchmarks.md)；DSH 与本仓接缝源码级机制契约见 [261213-mechanism-deep-dive.md](261213-mechanism-deep-dive.md)。

---

## 一、第一定制者画像与 3 条核心收敛

本研究明确锁定后续继承与扩展本仓的**第一定制者画像**：

> **用 Coding Agent 改代码 / 写伴生插件的开发者（仓库 Owner / 团队 / 开源贡献者）**，而非主要依靠纯浏览器表单做复杂编排的普通终端用户。

这一画像直接带来三条决定长期架构走向的收敛：

1. **客户端 UI 坚决做减法，不造重型后台**：不为外部工具策略、触发器或核验器开发图形化配置 IDE，继续守住极简高管桌面壳与 Gate 7b 轻量客户端体量；定制能力全部沉淀在 **Git 可版本化声明 + 标准 TypeScript 伴生插件 + CLI 透视 + 机械门禁** 上（Coding Agent 最稳定、最可验证的主场）。
2. **绝不在 Cordis 之上再造第二套插件系统**：加工具（`ctx.tools`）、加命令（`ctx.commands`）、连外部应用（`ctx.mcpManager` + `${credential:REF}`）、接外部事件（`ctx.webhookRuntime`）、插前端卡片（`ctx.slots` / `tool.call.toolview` / `sidebarRightTabs`）全部直用 DSH 原生机制，只写清接入 Cookbook——让 Fresh Agent 只学一套语法。
3. **只对本仓独有规则开放“自吃狗粮（Dogfooding）”的极薄扩展位**：凡是新建扩展口，本仓自己的内置能力必须先作为第一消费者走同一条口子（消灭“无第二消费者的空壳抽象”）。

---

## 二、四套候选方案对比与“两种长期死法”

从 1–2 年生命周期看，本仓若选错演进重心，容易落入两种截然相反的退化路径：
- **死法一（短视停在方案 A）**：只补文档和现有 Pack 显性化，不解耦壳核、不管控外部 MCP。半年内一旦需要大量连外部应用（邮件/IM/日历/Wiki）或接跟 DSH 上游新能力，就会被迫不停修改核心白名单并在 [`cordis.patch.yml`](../../../packages/dsh-smart-assistant/cordis.patch.yml) 中持续打防御性 `disabled: true`。
- **死法二（重度提前造全套方案 B）**：未出现真实场景前先造一整套私有注册表（自定义 Preset、Trigger、Verifier、UI 路由框架），重演 [单包目录接缝 Note](../../../notes/implemented/architecture/2026-12-10-single-package-directory-seam.md) 中被迫收回的“无消费者抽象维护税”，且迫使 Fresh Agent 同时学习 DSH 与本仓两套插件系统。

| 方案 | 核心主张 | 对 Fresh Agent 上手速度 | 对个人助手长期柔韧度 | 与 DSH 生态协同 | 长期风险与结论 |
|---|---|---|---|---|---|
| **方案 A：显性化与多重消费加固** | 工具清单单源化、源码自动生成图谱、清理空转字段与硬编码话术 | ★★★★★ | ★★ | ★★★ | 仅治“读懂现状”，解决不了 MCP 入网与外壳锁死（**作为 Phase 1 底座必采纳**） |
| **方案 B：全量伴生扩展骨架** | 为策略/蓝图/触发器/核验器/UI 全部先建扩展注册表并放开第 4 档 | ★★★★ | ★★★★★ | ★★★★☆ | 一次性抽象税过高，部分口子缺乏第二真实消费者（**仅取其核心 Sentinel 与 3 个刚需口**） |
| **方案 C：壳核解耦归还原生** | 拆分底座 Patch 与 26 条 UI 隐藏外壳 Patch，默认可释放原生能力 | ★★★☆ | ★★★★ | ★★★★★ | 单做拆壳仍无法解决 MCP 穿透 `cabinet-sealed` 与污点隔离问题（**拆层思想必采纳**） |
| **方案 D：精炼渐进组合（推荐）** | **A 打底 + C 壳核拆层 + Sentinel 通用工具治理 + 3 个自吃狗粮极薄扩展位** | **★★★★★** | **★★★★★** | **★★★★★** | **低风险分段交付、无空壳税、可随 DSH 演进持续吸收红利** |

---

## 三、Owner 推荐架构定案：三条长期支点

在 **方案 D 精炼版** 下，整个定制框架只押注三条能穿越 DSH `0.2.x → 0.3+` 升级周期的结构性支点：

### 支点 1：用 DSH 原生有序 Patch 实现「壳核组合切缝」

基于 [`vendor/dsh/packages/util/package-manifest/src/types.ts`](../../../vendor/dsh/packages/util/package-manifest/src/types.ts#L71-L78) 对 `dsh.bundle.patch: string[]` 的原生支持（同包内有序拼接，见 [机制深挖 §三](261213-mechanism-deep-dive.md#三壳核拆层的-dsh-真实语义与-26-条-vendor-覆盖逐行审计)；坚决不拆第二个 npm 包以免重走双包锁步发版税），将当前单体 416 行的 [`cordis.patch.yml`](../../../packages/dsh-smart-assistant/cordis.patch.yml) 在单包内切分为有序两层（终端用户默认安装效果 100% 不变）：

1. **底座层（`patches/cabinet-core.patch.yml`）**：持有 `cabinet-host`、`cabinet-roster`、三档物理隔离预设、`tool-working-directory` 禁用、`tool-fs` 全局上移、`session-query-sqlite` 与 `tool-skill` 启用，以及 `permission` / `message-feedback` / `skill-office` 3 条安全隔离硬覆写（不进自由恢复面）。
2. **外壳层（`patches/executive-shell.patch.yml`）**：集中容纳 23 条面向非技术高管的纯 UI / 工程入口收口（`ui-plugin-manager`、`entry-customization`、`ui-agent-team`、`ui-settings-*` 等，与 [`docs/contracts/product.md`](../../../docs/contracts/product.md#L20-L58) 台账一一对应；逐行审计已确认上游原行均无 `config` 与 `!!js`）。
3. **可选开发者 / 高阶叠加层范本（`power-user.overlay.yml`）**：随仓提供可复制的 Profile Overlay 样板，继承者一键以 `disabled: false` 安全恢复开发者 UI、原生插件页与 Agent Teams（显式排除 `permission` / `message-feedback` / `skill-office` 3 条红线行），无需分叉修改核心包。

### 支点 2：把 Lite-IFC 升维为「Sentinel 通用安全策略层」

吸收 Meta Muse（*Computation ≠ Authority to Act* + Auth Daemon 凭据隔离）与 OpenAI Dots（只读探索 vs 动作审批门）精髓，并与 DSH 原生 `ctx.credentials`（`${credential:REF}`）、`agent.ctx.tools.restrict()`、`ctx.approval` 对齐：

- **单源 `ToolPolicy` 策略契约 + MCP 四面围堵（[机制深挖 §一](261213-mechanism-deep-dive.md#一mcp-四面围堵与-toolsrestrict-动态到达机制)）**：用一份结构化策略声明替代目前散落在 `capabilities.ts`、`guard.ts`、`ifc-hooks.ts` 的手抄集合，同时纳管**内置工具 + 外部伴生工具 + `dsh-mcp-manager` 全局 MCP 工具**（含通配符匹配如 `mcp__gmail__*`）：
  - `allowedTiers`（`cabinet-general` / `cabinet-external` / `cabinet-sealed`）：针对 `vendor/dsh` `tools.restrict()` 拒绝未知工具名与 MCP 延迟重连事实，对受限档采用 **fail-closed `allow` 白名单模式**（未知新到达 MCP 工具默认隐身）+ 监听 `tools/change`（防重入重绑）+ `ctx.tools.guard()` 兜底 + 在 `system-prompt/assemble` 作用域过滤 `mcp:<server>`、重写 `mcp-resource-servers` 并按 `server` 参数硬拦 `list_mcp_resources`/`list_mcp_resource_templates`/`read_mcp_resource`；
  - `taint`（`producesUntrusted?: boolean`、`readsConfidential?: boolean`、`requiresCleanOrigin?: boolean`）：把外部读入工具与 MCP 资源自动纳入 Lite-IFC 污点传导链；
  - `risk`（`read` | `local-draft` | `external-approval` | `deny`）：写操作或对外发信/变更状态动作自动挂接 DSH 原生 `ctx.approval` 弹窗确认；
  - **三源装配 + 零明文密钥**：支持“随包内置表 + 伴生插件经 `CabinetHostService` 注册 + `<cabinetHome>/tool-policies.yaml` 用户覆盖 + Pack 推荐连接清单”，所有外部密钥 100% 强制 `${credential:REF}`（由 [`dsh-mcp-manager`](../../../vendor/dsh/packages/mcp/mcp-manager/README.md) 动态解析，模型永不可见）。

### 支点 3：Fresh Agent 零迷雾三件套 + 3 个自吃狗粮极薄扩展位

1. **消隐与单源化（让仓库对 Fresh Coding Agent 天然可读）**：
   - **唯一工具/策略真源**：合并 `HOST_OWN_TOOLS`、`COMMON_RESTRICTABLE_NATIVE_TOOLS`、`guard.ts` 分类集合与 `ifc-hooks.ts` 污点集合，运行时与 Gate 4/8 多重消费同一真源；
   - **清理“伪生效”与隐藏策略（保 Rung 5 金样零 diff，[机制深挖 §五](261213-mechanism-deep-dive.md#五rung-5-金样零漂移分刀与-5-个伪生效字段处置)）**：5 个仅作元数据的字段（`cannotHandle`、`typicalOutputs`、`modelHint`、`suggestedRhythm`、`organization.groups`）保留向后兼容并在 Schema、`cabinet:inspect`/`preview-prompt` 及生成图谱中统一标 `[metadata-only / not injected]`；将 [`snapshot.ts`](../../../packages/dsh-smart-assistant/src/core/brain/snapshot.ts#L121-L123) 硬编码的“客厅多事项分流话术”外置到可配置的编队策略段，且**未覆盖时默认值与现行文本逐字一致（零金样漂移）**；显式暴露 `whenToConsult` 28 字等全部裁剪阈值；
   - **源码派生《定制全景图谱》（`docs/reference/customization-atlas.generated.md` + 新鲜度校验）**：机器直出全部扩展位、真实 Prompt 消费者与预算、工具×档位×风险矩阵、Client `SlotMap` 与 `--dsw-*` 主题变量契约、Vendor Override 影响面；
   - **《五阶定制阶梯与伴生插件 Cookbook》**：按改动半径给出清晰决策树——`L0 对话养成` → `L1 声明式 Pack` → `L2 Profile Overlay` → `L3 接 MCP + ToolPolicy / 伴生 Cordis 插件` → `L4 改本仓内核`，每一阶写清目标文件、DSH 能力复用与最小红绿验证。
2. **3 个自吃狗粮（Dogfooding）的极薄扩展位**（严守 Gate 02 导出闭集，全部方法挂在 `CabinetHostService` 上并辅以 `src/index.ts` 的 `export type` 导出与完整 JSDoc，见 [机制深挖 §四](261213-mechanism-deep-dive.md#四gate-02-导出闭集与伴生插件公共契约落点)）：
   - **`ToolPolicy` 注册位**：内置工具先用它声明策略，外部伴生插件与 MCP 复用同一接口；
   - **`PackSource` 蓝图包位（Day-0 + 运行期双路径，[机制深挖 §二](261213-mechanism-deep-dive.md#二cordis-激活时序与-packsource-双路径)）**：构造期 Day-0 路径支持 `<dshHome>/packs/<id>` 与 `activePack` 按安装包解析随附蓝图，运行期 `registerPackSource` 供目录枚举与切换，并扩展 `recommendedIntegrations`（推荐 MCP + 配套 `ToolPolicy`，`export-seat` 强制剥离凭据与本机路径）；
   - **`DeliverableVerifier` 核验位**：将 [`verify-tool.ts`](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts) 中内置的决策备忘录/算术/引文核验抽为默认 Verifier 注册进去，允许垂直领域伴生包（法务/投研/研发）注册自定义确定性核验逻辑而不改宿主代码。
3. **1 个持续跑在 CI 中的极薄 Reference Companion Bundle 样板**：
   - 在测试/示例层维护一个 ~50–100 行的真实伴生 Bundle（声明 `dsh.bundle.patch`、注册 1 条 `ToolPolicy` + 1 个外部 `PackSource` / 自定义 `DeliverableVerifier` + 可选 `dsh.client` 卡片），由组合测试验证“**零改动主包源码**”完成安装、分档隔离、污点阻断与卸载清理。

---

## 四、边界取舍与明确不做的事（克制清单）

1. **三档物理预设采用稳健路线 A（先锁固定 3 档 + `ToolPolicy` 接入，不提前放开第 4 档）**：
   - 当前 `cabinet-general` / `cabinet-external` / `cabinet-sealed` 三档语义清晰、可审计性最高；绝大多数“连 Gmail / Notion / Linear / 本地只读库”的定制只需通过 `ToolPolicy` 将新工具挂进合适档位即可。
   - **升级触发条件（写死判据）**：只有当未来真实出现“需要新物理组合”的场景（例如“隔离沙箱代码执行档”或“隔离浏览器运营档”）时，才立卡将 Gate 4 与 `types.ts` 从固定 3 档枚举升级为“致命三要素性质校验 + 允许合规新档位”。
2. **暂不提前建设 `TriggerRegistry` 大注册表**：
   - Routine 触发继续维持 `schedule | desk-inbox | manual` 闭集；外部事件驱动先在 Cookbook 中示范如何用 DSH 原生 [`dsh-webhook`](../../../vendor/dsh/packages/experimental/webhook/README.md) 驱动 `cabinetRoster`，待出现第二个真实外部触发源需求再抽统一接口。
3. **门禁膨胀守恒**：
   - 遵循 [`docs/policy.md`](../../../docs/policy.md#L34) 第 5 条，不引入脱离运行时行为的纯文档计数元门禁；`customization-atlas.generated.md` 采用“源码生成 + 差分新鲜度比对”的成熟模式，且任何新安全门禁（如 `ToolPolicy` 覆盖检查）必须配 `tests/checks/` 负例红测。

---

## 五、分阶段落地切片蓝图

| 阶段 | 核心目标 | 关键改动面与协同同步点 | 验收标准（DoD） |
|---|---|---|---|
| **Phase 1：Fresh Agent 零迷雾 + 壳核拆层** | 彻底消除隐性知识税，把纯 UI 外壳从安全底座切开，保持 Rung 5 金样零漂移 | ① 工具与策略清单单源化（收拢 `capabilities.ts` / `guard.ts` / `ifc-hooks.ts`）；<br>② 统一 `[metadata-only]` 诚实标注，外置 `snapshot.ts` 客厅策略话术（默认值逐字不变）；<br>③ 源码生成 `customization-atlas.generated.md` + 新鲜度校验 + 《五阶定制 Cookbook》；<br>④ 单包内拆层为 `patches/cabinet-core.patch.yml` + `patches/executive-shell.patch.yml`（含 `power-user.overlay.yml` 样板，严格排除 `permission` / `message-feedback` / `skill-office` 3 条红线）。<br>**同步改造点（已实证盘点）**：[`checks/gates/architecture-boundary.ts`](../../../checks/gates/architecture-boundary.ts)、[`checks/gates/composition.ts`](../../../checks/gates/composition.ts)、[`checks/gates/self-containment.ts`](../../../checks/gates/self-containment.ts)、[`checks/verify/run.ts`](../../../checks/verify/run.ts)、[`tools/maintenance/cabinet-cli.ts`](../../../tools/maintenance/cabinet-cli.ts)、[`tests/composition/v2-bundle.spec.ts`](../../../tests/composition/v2-bundle.spec.ts)、[`tests/host/cabinet-composition.spec.ts`](../../../tests/host/cabinet-composition.spec.ts)、[`tests/host/helpers/real-cabinet-harness.ts`](../../../tests/host/helpers/real-cabinet-harness.ts)、[`tests/client/helpers/assembled-web-boot.ts`](../../../tests/client/helpers/assembled-web-boot.ts)、[`tests/checks/v2-gates.test.ts`](../../../tests/checks/v2-gates.test.ts)、[`tools/maintenance/probe-gates.ts`](../../../tools/maintenance/probe-gates.ts)、[`packages/dsh-smart-assistant/package.json`](../../../packages/dsh-smart-assistant/package.json)、`checks/release/*`、[`tools/release/export-dist.ts`](../../../tools/release/export-dist.ts)、[`tools/dev/instance.ts`](../../../tools/dev/instance.ts) 中硬编码单文件 `cordis.patch.yml` 的逻辑改为按 `dsh.bundle.patch` 有序数组解析。 | `pnpm check` 与既有 CDP/发布冒烟全绿；Rung 5 金样逐字节零 diff；默认加载 `core + executive-shell` 与拆层前 `--dump-config` 语义等价；叠加 `power-user.overlay.yml` 可安全恢复开发者 UI 且不破红线。 |
| **Phase 2：Sentinel `ToolPolicy` + 3 个狗粮扩展位 + Reference Bundle** | 打通 MCP/外部工具四面围堵治理，证明“零改内核源码即可完成深度定制” | ① 落地 `ToolPolicy` 单源声明、`tool-policies.yaml` 与 `CabinetHostService` 注册方法；<br>② 实现 MCP 四面围堵：`allow` fail-closed + `tools/change` 防重入同步 + `ctx.tools.guard()` + `mcp:<server>` / `mcp-resource-servers` 作用域过滤与三把资源工具按 `server` 守卫 + `ctx.approval` 联动；<br>③ 开放并自吃狗粮的 `PackSource`（Day-0 包解析 + 运行期注册 + `recommendedIntegrations` 零凭据导出）与 `DeliverableVerifier`；<br>④ 经 `src/index.ts` `export type` + JSDoc 固化扩展契约，编写并纳入 CI 的 Reference Companion Bundle（含模拟 MCP/工具、四面围堵与 HMR 卸载测试）。 | 在不改动 `packages/dsh-smart-assistant/src/` 的前提下，Reference Companion Bundle + 全局 MCP Server 安装后在 `cabinet-sealed` 全面隐身（工具、Server instructions、resource server list 与资源调用硬拒）、外部读入正确染色、外发触发审批、卸载零残留；`pnpm check` 全绿。 |
| **Phase 3：触发驱动按需演进**（仅在具体需求出现时立卡） | 按真实场景渐进放开能力上限 | ① 真实新物理组合出现时升级 Gate 4 为“致命三要素性质校验”；<br>② 专事内接入 DSH 原生 `workflow` / `agent-team` 编排；<br>③ 出现第二真实外部事件源时抽象通用 TriggerProvider 或 IM/远程审批桥。 | 由具体业务需求或触发器立卡驱动，不做提前投机抽象。 |

---

## 六、已定性与拆立问题卡

本研究已完成源码级机制核实，相关架构定案已正式拆立为以下两张推敲期问题卡推进落地（需由用户审阅后点名翻为 `待落地` 并授权开工）：

1. **Phase 1 问题卡**：[261213-customization-legibility-and-shell-split.md](../../issues/261213-customization-legibility-and-shell-split.md)（Fresh Agent 显性单源图谱与壳核 Patch 拆层）
2. **Phase 2 问题卡**：[261213-sentinel-tool-policy-and-companion-seams.md](../../issues/261213-sentinel-tool-policy-and-companion-seams.md)（Sentinel `ToolPolicy` / MCP 四面围堵与三类自吃狗粮伴生扩展位，前置依赖 Phase 1）
