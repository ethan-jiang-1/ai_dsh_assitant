---
topic: 261210 后剩余定制面 Gap 与全部 P0/P1/P2 建议的源码级核验（含钉住 vendor/dsh dsh-v0.2.2-rc.5 原生机制实证）
intent: 为 261210-flash-agent-customization-surface 收口卡提供零猜测的一手源码证据，确认每一条改进建议与 DSH 原生能力、Gate 1–16、四份薄合同和已否决路线 100% 兼容
---

# DSH 原生机制 × 定制显性化 Gap 逐条核验报告

> 核验基线：仓库 HEAD `6cf0ef0`（261210 方案乙 S1–S4 与 BUG-615 已落地）；钉住上游 `vendor/dsh` = `dsh-v0.2.2-rc.5`（只读定向查符号，未改任何文件）。
> 所有断言均经真实源码读取或全仓 grep 实证；同时记录了一处**纠偏先前误判的重大 DSH 0.2.2 原生发现**（§二）。

---

## 一、历史 ADR 与已否决路线三步核对（规则 3）

在评估新建议前，已按三步法核对 `docs/contracts/{product,presets,security,data-model}.md`、`notes/implemented/`、`notes/rejected/` 与 `_backlog/triggers.md`：

| 现行红线 / 已否决路线 | 本轮核验结论 |
|---|---|
| 禁碰 `vendor/dsh`（规则 1） | 全部建议 100% 在 `packages/dsh-smart-assistant/`、`tools/`、`docs/`、`tests/` 内完成，零上游改动。 |
| 禁为每个席位动态生成 DSH preset（`2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md` L42） | 严格维持三档静态物理预设（`cabinet-general`/`cabinet-external`/`cabinet-sealed`）与 Gate 4；不动态生成 preset。 |
| 禁重型第三方包与外置服务（`notes/rejected/architecture/2026-11-27-v1-pivot.md`、`thirdparty-plugin-assembly-and-ecosystem-deps.md`） | Schema 校验、Prompt 预览 CLI、协议收拢全部零新增外部运行期依赖（纯 Node + 既有 `yaml`）。 |
| 禁自造平行 UI 壳 / 禁关 `ui-sidebar`（`notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md`、Gate 3） | 仅在既有薄槽位内增量，绝不动 `ui-sidebar`。 |
| `activePack` 不进 DSH 原生 `settings` `volatile`（`notes/implemented/architecture/2026-12-10-single-package-directory-seam.md` L48） | 尊重该产品裁决；但实证查出「幕僚面板显性化」尚未实现（§五），故本轮明确补齐开发态多 Pack 闭环 + 给出运行态面板的清晰边界。 |
| `agent-team` / `workflow` / Creator（`2026-12-10-single-package-directory-seam.md` L49） | Creator 继续否决；`agent-team`/`workflow` 不混入本卡 S1–S5 实施范围，仅在 §六核实 DSH 原生边界作为后续独立议题参考。 |

---

## 二、重大 DSH 0.2.2 原生发现：`disableNativeTools` 不需要上移工具，可直接原生裁剪 Preset 祖先层工具

### 2.1 实证问题（指南 / validate / 宿主 / API 四方打架）

- **指南与技能**：`docs/guides/customization.md` L38–39 与 `.agents/skills/cabinet-customization/SKILL.md` L31 把 `disableNativeTools: [schedule_create]` 列为标准示例。
- **核心校验器**：`packages/dsh-smart-assistant/src/core/roster/capabilities.ts` L129–145 只校验工具名正则与非 `run_code`，`pnpm cabinet:validate` 对 `disableNativeTools: [schedule_create]` **放行**（且 `tests/core/roster-and-rotation.spec.ts` L1133/L1182 自己也拿 `schedule_create` 当正例）。
- **宿主挂载**：`packages/dsh-smart-assistant/src/host/verify-tool.ts` L105–108 写了：
  ```ts
  const globalNames = new Set(
    (typeof ctx.tools.schemas === 'function' ? ctx.tools.schemas() : []).map(s => s.name),
  )
  const restrictCandidates = [...denySet].filter(name => globalNames.has(name))
  ```
  因为 `ctx.tools.schemas()`（不传 `scope`）**只返回全局层工具**（`write`/`edit`/`read`/`skill`），导致 `schedule_create` 被直接过滤掉，根本没传给 `agent.ctx.tools.restrict()`，连 L119 的 `system-prompt/assemble` 也只过滤 `restrictCandidates`！结果模型在线缆 schema 和提示词里仍然完整看到 `schedule_create`，直到调用时才被 `checkHardGuardSync`（`src/core/ifc/guard.ts` L229）硬拒。
- **Web API**：`packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts` L504–511、L599、L695 同样查全局 `ctx.tools.schemas()`，保存带 `disableNativeTools: [schedule_create]` 的席位会直接返回 **HTTP 400**（`disableNativeTools cannot remove preset-layer tool(s): schedule_create`）。

### 2.2 钉住 `vendor/dsh`（`dsh-v0.2.2-rc.5`）源码实证（纠偏旧假设！）

定向读取三处钉住源码，证实 DSH 0.2.2 已彻底具备按 Agent 裁剪 Preset 祖先层工具的能力：

1. **Preset 作用域是 Agent 作用域的父层**：`vendor/dsh/packages/preset/agent-preset-registry/src/index.ts` L121 (`createScope(this.owner, key)`) + L282 (`bindScopeParent(key, generation.key)`)。Preset 内部挂的 `tool-schedule`、`tool-fs-search`、`tool-todo`、`tool-present`、`tool-ask-user`、`tool-subagent`、`tool-web` 全部注册在 Preset 作用域层（`generation.key`），而非 Agent 自身 `own` 层。
2. **`tools.restrict()` 裁剪「全局层 ∪ 全部祖先层（含 Preset 层）」**：`vendor/dsh/packages/core/tools/src/index.ts` L199–226 `view(scope)`：
   ```ts
   const layers = this.layers.chainLayers(scope)
   const own = this.layers.peek(scope)
   const inherited = new Map(this.layers.global.tools.entries())
   for (const layer of layers) {
     if (layer === own) continue
     for (const [name, registration] of layer.tools.entries()) inherited.set(name, registration)
   }
   ```
   `restrictableNames` 包含全部 `inherited`（全局 + Preset 祖先层），**唯一豁免的是 Agent 自己的 `own` 层**（即本仓宿主往 `agent.ctx` 注册的 `read_document`/`kb_search`/`cabinet_ask` 等）。上游单测 `vendor/dsh/packages/core/tools/tests/scoped.spec.ts` L218–236（`it('filters tools the child inherits from an ancestor scope, not only global ones')`）已明文锁死这一语义！
3. **工具自带的 `systemPrompt.section` 会自动隐身**：
   - `vendor/dsh/packages/schedule/tool-schedule/src/index.ts` L359–366：`text: ({ scope }) => ctx.tools.get('schedule_create', scope) !== undefined || ctx.tools.get('schedule_edit', scope) !== undefined ? MANAGEMENT_AUTHORIZATION : ''`
   - `vendor/dsh/packages/fs/tool-fs/src/read.ts` L69–75：`text: ({ scope }) => ctx.tools.get('read', scope) === undefined ? '' : ...`
   只要 `agent.ctx.tools.restrict({ deny })` 生效，`ctx.tools.get(name, scope)` 立刻返回 `undefined`，工具线缆 schema、执行分发（`UNKNOWN_TOOL`）与对应提示段三者同步自动消失！

### 2.3 正确且零风险的修法（严格守住 Gate 4）

- **绝不上移 `tool-schedule` 到全局层**（上移会让 `cabinet-external`/`cabinet-sealed` 继承日程工具，直接违背 Gate 4 物理隔离）。
- 在 `core/roster/capabilities.ts` 显式导出**按档位可裁剪的原生继承工具集**（单一事实源，与 `effectiveToolSetForSeat` 同源，排除宿主 `own` 层工具 `read_document`/`kb_search`/`verify_deliverable`/`cabinet_calc`/`session_recall`/`propose_skill`/`ingest_knowledge`/`remember_preference`/`cabinet_ask`/`cabinet_open_matter` 与保留名 `run_code`）：
  - 全档全局继承：`read`, `write`, `edit`, `skill`
  - 全档 preset 继承：`glob`, `grep`, `todo_write`, `present`, `subagent`（以及 `subagent-control` 工具）
  - `cabinet-general` preset 额外继承：`schedule_create`, `schedule_list`, `schedule_view`, `schedule_edit`, `ask_user_question`
  - `cabinet-external` preset 额外继承：`web_search`, `web_fetch`
- `verify-tool.ts` L105–115 改用 `ctx.tools.schemas(agent)` 并剔除宿主 `own` 层工具（或与 `restrictableNativeToolsForPreset(seat.preset)` 求交）后调用 `agent.ctx.tools.restrict({ deny })`；`state-and-seat.ts` L504–511 改用同一单一事实源校验；同时在 `2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md` 就地更新这条历史认知。
- **测试证明**：在 Rung 4 REAL composition 测里新增一条「某 `cabinet-general` 席位配 `disableNativeTools: ['schedule_create']`」用例，验证 `ctx.tools.schemas(agent)` 不含 `schedule_create`、调用返回未知/拒绝、不影响同档其他席位，且 HMR 卸载干净复原。

---

## 三、S2 JSON Schema 与同步契约测试核验（空壳与必填项漂移）

逐字段比对 `packages/dsh-smart-assistant/schema/*.schema.json` 与 `src/core/roster/{store,pack,capabilities,routines}.ts` + `src/core/knowledge/catalog.ts`：

| 检查项 | 现状（已核实） | 缺陷 | 修复要求 |
|---|---|---|---|
| `seat.schema.json` `required` | 仅 `["id", "displayName", "roleSummary", "preset", "clearance"]`（L8） | `store.ts` L241/L257/L260 强制校验 `canDispatch`（boolean）、`badge`（non-empty）、`color`（hex `^#[0-9a-fA-F]{3,8}$`）必填！ | `required` 补齐 `canDispatch`、`badge`、`color`，并补 `pattern` |
| `seat.schema.json` `capabilities` | `tools/skills/modelProfile` 全为空 `{ "type": "object" }`（L47–51） | 与 `capabilities.ts` L37–40（`TOOLS_CAP_KEYS`/`SKILLS_CAP_KEYS`/`MODEL_CAP_KEYS`）脱节 | 补齐全部嵌套属性、`additionalProperties: false`、枚举与整数范围（`maxTokens: 64..262144`） |
| `seat.schema.json` `routines` | `items: { "type": "object" }`（L59） | 与 `routines.ts` L97–136 完全脱节 | 补齐 `id`/`title`/`description`/`trigger`（`schedule\|desk-inbox\|manual`）/`triggerLabel`/`schedule`（`daily\|weekly\|cron` 分支）/`prompt`/`enabled` |
| `seat.schema.json` `knowledge` & `pack.schema.json` `knowledge` | `items: { "type": "object" }`（`seat` L53 / `pack` L39） | 未复用 `knowledge-index.schema.json` 且缺 `scope`/`path`/`classification`/`trust`/`readOnly: true` | 用 `$defs` 或 `$ref: "./knowledge-index.schema.json#/$defs/collection"` 统一 |
| `seat.schema.json` `authorizedDirs[]` | `mode: { "type": "string" }`、无 `required`（L24–28） | `store.ts` L136–141 强制 `path`（绝对路径）、`mode`（`enum: ["read", "read-write"]`）必填 | 补 `required: ["path", "mode"]` 与 `mode` enum |
| 示范包 `$schema` 覆盖 | 仅 `chief/seat.yaml` 挂了 `$schema` | `secretary`/`research`/`finance` 的 `seat.yaml` 及 `advisors/finance/knowledge/index.yaml` 未挂 | 全部示范 YAML 挂齐 `$schema`，测试覆盖全 4 席 + 全 knowledge index |
| `tests/core/schema-sync.spec.ts` | 只正则比对顶层 key Set + 只测 `chief` | 漏子对象 key Set、漏 `required`、漏负例（非法字段/缺必填项） | 同步比对 `CAPABILITY_KEYS`/`TOOLS_CAP_KEYS`/`SKILLS_CAP_KEYS`/`MODEL_CAP_KEYS`/`ROUTING_KEYS`/`AUTH_DIR_KEYS` + 全 4 席 round-trip + 结构化校验断言 |

---

## 四、声明式“死字段”与行业硬编码逐条核验

全仓 `packages/dsh-smart-assistant/src/` grep 实证结果：

### 4.1 4 组运行时未真正生效的声明字段

| 字段 | 声明位置 | 运行时真实消费情况（已核实） | 处置建议 |
|---|---|---|---|
| `routing.cannotHandle` & `routing.typicalOutputs` | `seat.yaml`（4 席全写） | **运行时零消费**（仅 `store.ts` 解析与 `state-and-seat.ts` 透传）；`snapshot.ts` L46–54 只读 `whenToConsult` 且**截断到 28 字**（`cueChars.length > 28`） | **S3（模型可见切片）**：将 `whenToConsult` 上限放宽至合理长度（如 64 字）并把精炼的 `cannotHandle` 边界注进 Peer Roster（严控总 token 预算），`typicalOutputs` 在 schema 中诚实标为目录/UI/inspect 提示或精简输出 |
| `capabilities.modelProfile.modelHint` | `capabilities.ts` L40/L182/L239 | **从未驱动 `agent.model.select()`**（仅在 `state-and-seat.ts:698` 参与变更检测 hash） | DSH 0.2.2 允许 `agent.model.select({ provider, model })`，但跨部署 provider 名不固定；短期在 schema & docs 诚实标为 `advisory/reserved（未自动切模型）`，不误导 Flash Agent |
| `pack.yaml` `organization.groups` | `pack.ts` L46–50/L188–222 | 只在 `cabinet:inspect` CLI 打印，**Web UI 幕僚面板与主理人 prompt 均不消费** | 在 schema/docs 诚实标明用途（`inspect` 与组织分组元数据），后续 UI 按需消费 |
| `seat.yaml` `suggestedRhythm` | `store.ts` L57/L263/L511 | 仅在克隆时复制，运行时不建日程、不入 prompt | 在 schema 诚实标明 `human-readable suggestion only (does not create a live schedule; use routines[] for executable schedules)` |

### 4.2 藏在宿主代码中的行业硬编码（换行业编队立刻穿帮）

| 文件与行号 | 硬编码原文 | 为什么是真缺陷 | 修法 |
|---|---|---|---|
| `src/host/matter-coordinator.ts:871` | `需要公网调研或离线财务算账时调用 cabinet_ask` | 把高管示范编队的「公网调研/财务算账」写死了进通用运行时代码 | 改为从当前启用同伴摘要/通用语生成（`需要后台专席协助时调用 cabinet_ask`） |
| `src/host/matter-coordinator.ts:949` | `【从私人主理人转来的补充要求】` | 写死主理人称谓 | 改读 `primary?.displayName ?? '主理人'` |
| `src/host/dispatch-coordinator.ts:104` | `{ label: '幕僚长派发任务', status: 'done', at: now }` | 写死旧称谓「幕僚长」 | 改读发送席 `displayName` 或通用「发起委派」 |
| `src/core/brain/snapshot.ts:84,117` | 写死 `"← 回到私人助理"` / `"私人助理"` | 与主理人可定制 `displayName`（如「私人主理人」或自定义名）脱节 | 保留兼容或参数化（注意影响金样，归入 S3 显性审 diff） |
| `src/client/conversation/sidebar-slots.tsx:263–296` | `HERO_STARTERS` 与按 preset 写死的 `SPECIALIST_STARTERS`（如「做一版预算敏感性测算」） | 换行业 Pack 后，空白专席引导卡仍是高管财务文案 | S4 允许 `seat.yaml` 或 `pack.yaml` 声明可选 `starters`（无声明时优雅回退现有默认，零破坏） |

---

## 五、多蓝图包（`activePack`）断链核验

对照代码核实：
1. `packages/dsh-smart-assistant/package.json` L57：`files[]` 只写了 `"packs/executive-cabinet"`，如果新增第二个内置 Pack（如 `packs/<custom>/`）不会自动随包发出。
2. `packages/dsh-smart-assistant/src/host/service.ts` L94–104：`resolveBlueprintPackDir` 只查 `join(packageDir, 'packs', packId)`，且找不到时**静默回退**到 `executive-cabinet`（不报错、不支持外部 pack 目录路径或 `<dshHome>/packs/<packId>`）。
3. `packages/dsh-smart-assistant/src/client/`：全目录 grep `activePack` **零命中**——261210 收口卡 L33 称「`activePack` 选择在幕僚面板显性化」实际尚未落地。
4. **生命周期关键约束（`.pack-lock.json`）**：`src/core/brain/seed.ts` L190–263 决定 `activePack` 仅在 `<cabinetHome>` 首次初始化时生效；对已有 `<cabinetHome>` 切换 Pack 必须经过显式预览/导入（不能静默覆盖用户档案）。
5. **与 DSH 原生的干净结合**：
   - 不违背 261210 裁决（不把 `activePack` 放进 DSH 原生 Settings `volatile`）；
   - 先补齐开发态与运行态只读可见性：`package.json` `files[]` 支持 `packs/`（含 Gate 8 遍历校验所有 `packs/*`）、`resolveBlueprintPackDir` 支持 `<dshHome>/packs/<id>` 与明确告警（不再静默吞掉拼错的 `activePack`）、`cabinet-cli.ts` 补 `init-seat` / `init-pack` 脚手架 + `preview-prompt` 透视、并在幕僚面板只读展示当前 `activePack`（避免给已初始化 home 制造破坏性“一键覆盖切换”的误区）。

---

## 六、P2 方向核验（不混入本卡 S1–S5，留作清晰边界）

对 P2 提到的两项重演进，经 `vendor/dsh` 实证核验结论如下：
1. **单专事内多专席协同 / 非 `hub-and-spoke` 编排**：`vendor/dsh/packages/subagent/subagent/README.md` L68–79 与 `vendor/dsh/packages/team/agent-team/README.md` L12–78 证明 DSH 原生已经具备 `name` 寻址、`sendMessage` 树内互通、`agentPreset` 跨预设派生与 CAS 共享任务板；但启用跨专席直连或 `agent-team` 会引入**跨密级污点传播边**（`external` ↔ `sealed` 直连违背三档隔离！），必须设计严格的 Lite-IFC 边策略，**绝不能草率放开**。应保持延后、有真实业务需求再单独立卡。
2. **改造 `matter-coordinator.ts:869–872`（由 prompt 恳求 `cabinet_ask` 改为确定性直派）**：虽技术上可行（`openMatter` L864 已拿到 `resolved.agent`），但会改变 `tests/host/scenario-transcript.spec.ts` 中 `open-matter-ask-sealed` 的多轮会话流形状，且需要重新验证首次转交时的对话体验与 Lite-IFC 审批卡时机——列为独立后续评估项，不与本次显性化切片捆绑。
