---
topic: 双包（cabinet-core / dsh-smart-assistant）物理边界一手证据审计：导入图、镜像厚度、第二消费者、删除测试与五个定制任务触面走查
intent: 为 261210 双包接缝与定制显性化推敲卡提供证据优先的审计材料；只陈述已验证事实与标注的推断，综合裁决留给主 agent
---

# 双包物理分层真实边界审计与定制触面走查

> 审计基线：本仓 HEAD 工作树（2026-12-10 采样）。所有断言引用真实文件路径与行号；**【已验证】**= 本次直接读过实现原文，**【推断】**= 由已验证事实推出、未逐行穷尽。未读 `runtime/`、`lib/`、`_backlog/_archive/`、`notes/archived/`；`vendor/dsh/` 未触碰。
>
> 体量复核（`wc -l` 实测）：core 7 域合计 **13,201 行**（safety 514 / roster 4,011 / knowledge 1,202 / growth 1,112 / brain 1,908 / ifc 2,275 / verify 2,179），加 `src/index.ts` 69 行与 `src/types.ts` 374 行共 **13,644 行 / 52 文件**；host `src/host/` **13,324 行 / 24 文件**；client `src/client/` **12,739 行 / 38 文件**（含 CSS）。与任务给定数字一致（core 13,201 为 7 域口径）。

## ① 导入图与纯度核查

### 1.1 host → core：20 个文件，全部 value 导入

grep `from 'cabinet-core'` 于 `packages/dsh-smart-assistant/src` 全量命中 29 处：host 20 文件 + client 9 文件。host 侧 20 个文件**全部是 value 导入**（部分符号带内联 `type` 修饰，但导入语句本身非 `import type`），无一纯类型导入；插件入口 `src/index.ts` / `src/roster.ts` 不直接导入 core（grep 无命中）。【已验证】

| host 消费方（行数） | 导入块位置 | 消费的 core 域（按符号归属） |
|---|---|---|
| `host/service.ts`（1,082） | L21-54 | roster/store（manifest 加载/保存、`resolvePrimarySeat`、`validateDeskDir`、`isForbiddenAuthorizedDir`）、roster/matters、roster/dispatches、brain/seed（`bootstrapCabinetHome`）、ifc（`TaintTracker`/`WriteApproverState`/`TurnWriteBudget`）、knowledge（`CabinetKnowledgeIndex`、`resolveSeatKnowledgeCollections`）、safety（`isInsideDir`/`resolveCanonicalSync`） |
| `host/dispatch-coordinator.ts`（1,614） | L16-32 | roster/dispatches（load/save/trim/appendStep/markInterrupted）、roster/matters（`resolveDeliveredStatus`）、roster/capabilities、ifc/taint（`wrapUntrustedExternalContent`）、roster/sources |
| `host/matter-coordinator.ts`（1,031） | L15-36 | roster/matters、roster/deliverable-contract（`classifyDeliverableTexts`/`extractPendingItems` 等）、verify/reader（`readDeliverableBundle`）、brain/seed（`ensureDeskBoundaryMarker`）、safety |
| `host/roster-bridge.ts`（1,022） | L21-28 | roster/capabilities（`resolveEffectiveCapabilities`）+ 类型（Dispatch/Matter/Routine/Rotation） |
| `host/growth-coordinator.ts`（1,069） | L29-66 | growth/proposals（lint/patch/apply/revert/slugify）、growth/telemetry、growth/sleep（`runSleepSynthesis`）、knowledge（readability/superseded）、roster |
| `host/seat-lifecycle.ts`（648） | L13-22 | roster/rotation（`executeSeatRotation`/`executeDeskRelocation`）、roster/store（`RevisionConflictError`）、brain/seed、safety |
| `host/routine-coordinator.ts`（496） | L16-25 | roster/routines（parse/load/save/`toRoutineSchedulePayload`）、roster/store |
| `host/ifc-hooks.ts`（751） | L24-37 | ifc/guard（`checkHardGuardSync`）、ifc/taint（`evaluateCrossSeatTransfer`）、ifc/paths、ifc/ssrf、ifc/audit、roster/sources |
| `host/brain-hooks.ts`（692） | L26-51 | brain/proposals、brain/conflicts、brain/consolidate、brain/memory-guard、brain/snapshot、safety（atomicWrite）、ifc/audit |
| `host/verify-tool.ts`（653） | L22-44 | verify/*（算术/引用/备忘录/新鲜度/文档提取）、ifc/calc（`runOfflineCalc`）、ifc/guard、knowledge、roster/capabilities |
| `host/skill-provider.ts`（272） | L27-32 | roster/capabilities（`effectiveToolSetForSeat`/`parseSkillFrontmatterMeta`/`resolveEffectiveCapabilities`） |
| `host/host-fs-gateway.ts`（396） | L18 | **仅 2 个 safety 符号**：`isInsideDir`、`resolveCanonicalSync` |
| `host/diagnostics-command.ts`（246） | L13-20 | roster/pack（`inspectCabinetWorkspace`/`formatCabinetInspection`）、brain/conflicts、brain/proposals |
| `host/roster-shared.ts`（63） | L7 | roster/sources（`TURN_INITIATING_SOURCE_KINDS`） |
| `host/routes/state-and-seat.ts`（887） | L14-45 | roster/store（clone/serialize/writeSeatYaml/validate）、roster/pack、knowledge/catalog、brain、ifc/audit、safety |
| `host/routes/brain-routes.ts`（446） | L11-29 | brain/conflicts、brain/proposals、brain/commitments、brain/memory-guard |
| `host/routes/deliverable-routes.ts`（365） | L10-25 | verify/reader、verify/arithmetic-gate、verify/citations、verify/verification-trust |
| `host/routes/growth-routes.ts`（244） | L11-19 | growth/proposals、roster/capabilities（`SKILL_NAME_RE`） |
| `host/routes/workflow-routes.ts`（300） | L13 | safety + roster/store（`resolvePrimarySeat`） |
| `host/routes/shared.ts`（156） | L7-14 | safety（`SafeBoundaryFs`/`asRelativePath`）、roster/store（`SEAT_ID_RE`）、brain/proposals |

符号→文件归属抽查已验证：`TaintTracker`=`ifc/taint.ts:130`、`WriteApproverState`=`ifc/write-approver.ts:38`、`TurnWriteBudget`=`ifc/budget.ts:38`、`bootstrapCabinetHome`/`ensureDeskBoundaryMarker`=`brain/seed.ts:163/31`、`SafeBoundaryFs`=`safety/fs.ts:28`、`CabinetKnowledgeIndex`=`knowledge/index-engine.ts:355`、`SEAT_ID_RE`/`isForbiddenAuthorizedDir`/`RevisionConflictError`/`cloneSeatSafe`/`validateDeskDir`=`roster/store.ts:39/76/409/454/556`、`serializeSeatYaml`/`writeSeatYaml`=`roster/pack.ts:330/350`、`resolveDeliveredStatus`=`roster/matters.ts:192`、`wrapUntrustedExternalContent`=`ifc/taint.ts:371`、`parseSkillFrontmatterMeta`=`roster/capabilities.ts:310`。

### 1.2 client → core：9 个文件，全部 `import type`（编译期擦除）

`client/contract/api.ts:17`、`contract/cards.tsx:2`、`contract/navigation.ts:5`、`panels/cabinet-panel.tsx:6`、`panels/memory-hub-panel.tsx:2`、`board/action-board.tsx:8`、`conversation/growth-slots.tsx:2`、`conversation/session-views.tsx:2`、`reader/reader-model.ts:2` 全部 `import type ... from 'cabinet-core/types'`。`types.ts` 自述为「Zero-Node shared domain types barrel」（`cabinet-core/src/types.ts:1-9`）。Gate 7b 机械强制 type-only（`checks/gates/build-freshness.ts:250-255`），浏览器构建 `tsdown.config.ts:149-152` 的 `alwaysBundle` 对非平台模块全内联、类型导入自然擦除。**client 不构成运行时消费者。**【已验证】

### 1.3 Gate 01 纯度：导入级为零，成立

- `packages/cabinet-core/package.json:17-19` 运行期依赖仅 `yaml`；devDeps 仅 `@types/node` + `typescript`。
- grep `@deepseek-ai` 于整包命中 15 处，**全部在注释/README**，无任何导入语句。【已验证】
- 门禁实现：`checks/gates/architecture-boundary.ts:23-58`（`corePurityAndSeatHardcodingProblems`）对 core `package.json` 四个依赖段 + core 源码去注释后正则扫 `@deepseek-ai/` 字面量；收集器 `checks/verify/run.ts:154-169` 按目录 `walk(coreDir/src)` 供料。

### 1.4 但「不认识 DSH」言过其实：概念渗漏清单（全部已验证）

`packages/README.md:3` 把边界判据定义为「是否需要认识 DSH（`import '@deepseek-ai/...'`）」——按此**导入级**定义 core 合格；但 `packages/cabinet-core/README.md:5` 的「不认识 DSH 的纯业务规则」是更强表述，与下列事实不符：

| 渗漏点 | 证据 | 性质 |
|---|---|---|
| 三档 preset ID 烤进纯核类型 | `roster/types.ts:11-16` `CabinetPresetId = 'cabinet-general' \| 'cabinet-external' \| 'cabinet-sealed'` | DSH agent-preset 名字成为核数据结构字面量 |
| DSH 原生工具名烤进纯核算法 | `roster/capabilities.ts:245-285` `effectiveToolSetForSeat` 硬编码 `read/write/edit/glob/grep/todo_write/present/skill/subagent/schedule_create/schedule_list/schedule_view/schedule_edit/ask_user_question/web_search/web_fetch` | 核内重建了一张 DSH 工具名表 |
| 硬守卫按 preset+工具名分支 | `ifc/guard.ts:205-218`（`cabinet-sealed`/`cabinet-external` 拒绝文案直接点名 `tool-web`、`cabinet_calc`） | 安全策略与 DSH 工具面耦合 |
| DSH 0.2.2 schedule 线格式烤进纯核 | `roster/rotation.ts:13-37` 镜像 `ScheduleRecordInput` 联合 + snake_case `ScheduleTimingPayload`（`every_seconds`/`time_zone`），注释自认「accepted by DSH 0.2.2 `ctx.schedule.create`」 | 核内编码上游 API wire shape |
| ports 接口含 DSH 会话概念 | `roster/rotation.ts:117-140` `RotationPorts.createSession({ workspaceId, agentPreset, seatId })`；`roster/types.ts:139` `SeatSpec.currentSessionId?: string` | workspace/session/preset 概念进入纯核签名 |
| 消息源常量专为 DSH 模块增广设计 | `roster/sources.ts:2-18` 注释明言「registered via `declare module '@deepseek-ai/dsh-llm'`」，值为耐久会话日志标识符（`系统通知`/`派单回传`） | 核常量是 DSH `MessageSourceMap` 的键 |
| 时间格式为上游规范化 | `roster/routines.ts:39` `HH:mm`→`HH:mm:ss`「required by `@deepseek-ai/dsh-schedule`」 | 上游格式知识入核 |
| 索引引擎镜像上游行为 | `knowledge/index-engine.ts:4`「Mirrors `@deepseek-ai/dsh-session-query-sqlite` (`openAt: 'first-search'`)」 | 行为级镜像 |

**结论**：core 是「零 DSH **导入**」而非「零 DSH **知识**」。它通过字符串、镜像类型与 ports 签名认识 DSH 的 preset 体系、工具名表、schedule 线格式与会话模型。第二个适配器若要复用 core，仍须满足这些 DSH 形状契约——接缝的「平台无关」成色打折。【已验证事实 + 该句推断】

另注：core 并非无 IO 纯函数包——`safety/fs.ts`、`roster/store.ts` 的 load/save、`brain/seed.ts` 的 bootstrap 都做真实 `node:fs` 落盘；「纯」的准确含义是「零 DSH 依赖、纯 Node 可测」。【已验证】

## ② 镜像对厚度分类表

`packages/README.md:28-38` 声称「纯逻辑 ↔ DSH 接线一一对应镜像」。逐对采样判定（厚度假说：host 侧只做接线/声明/易失状态 = 薄；host 侧持有可移植领域决策 = 实质逻辑）：

| core 域（行数） | host 消费方（行数） | 判定 | 采样证据 |
|---|---|---|---|
| safety（514） | `host-fs-gateway.ts`（396） | **实质逻辑（host 自持）** | 网关只从 core 拿 2 个路径符号（L18），其余 396 行是自建的软链分段拒绝、SHA-256 核验收据、隔离草稿追加（L1-18 头注 + L16 裸 `node:fs` 全家桶）。`SafeBoundaryFs` 反而主要被 `routes/shared.ts` 消费。「safety↔网关」镜像名不副实：网关不是 safety 的薄接线，是平行实现。【已验证】 |
| ifc（2,275） | `ifc-hooks.ts`（751） | **薄～中（接线为主）** | 决策全在 core（`checkHardGuardSync`/`evaluateCrossSeatTransfer`/预算 evaluate）；host 做双防线挂载、审计落盘、ask 对话框与异步 DNS SSRF 层（L258-308）。SSRF 编排约 50 行可带 lookup port 入核，其余是 DSH 事件胶水。【已验证】 |
| verify（2,179） | `verify-tool.ts`（653） | **薄委托 +  bulky 工具声明** | `read_document` execute 仅 17 行委托（L161-177）；`kb_search` 约 55 行胶水 + 污点传播（L202-257）；体量大头是 `defineTool` 的模型可见 schema 与英文描述（如 `verify_deliverable` 单段描述 L263 数百词）——属 DSH 接口声明，合法住 host。【已验证】 |
| brain（1,908） | `brain-hooks.ts`（692） | **中（决策策略在 host）** | `remember_preference` execute（L277-399）实现「冲突→冻结队列 / 污点→待确认 / 干净→原子落盘」三分支策略约 120 行，全部调用 core 原语但**分支策略本身**住 host；可仿 `rotation.ts` ports 模式入核。另有 systemPrompt 冻结头、pre-step 增量、后台巩固时机等真 DSH 接线。【已验证】 |
| roster（4,011） | `roster-bridge.ts`（1,022）+ 4 协调器（1,614+1,031+648+496）+ `roster-shared`（63）+ `schedule-helpers`（130）+ `inbox-watcher`（277）+ `routes/state-and-seat`（887）+ `routes/workflow-routes`（300）≈ **6,468** | **分层混合：门面薄、协调器中～厚** | ① `roster-bridge` 确为薄门面：L200-286 纯事件路由分发、L329 起 100% 委托转发（与 `docs/architecture.md:53` 声称一致）。② core 已持有 ports 状态机先例：`rotation.ts:1-6` 自述「Pure port-based state machine…unit-tested in cabinet-core」，575 行 6 步轮转全在核内。③ 但 host 协调器仍持有可移植领域逻辑：`matter-coordinator.ts:210-283` `dirOwners` 交付目录所有权仲裁（约 75 行纯算法，只需 matters/dispatches/日期数据）；`seat-lifecycle.ts:243-304` 懒唤醒 + 乐观锁 4 次重试环；`dispatch-coordinator.ts:380-539` 审批 unwind/结算/污点判定策略；`growth-coordinator.ts:382-449` scope 仲裁。这些均可按 rotation ports 模式入核而未入。【已验证】 |
| knowledge（1,202） | `verify-tool.ts` kb_search + `service.ts` resolve + routes | **薄** | catalog/index-engine 承担全部重活。**文档漂移**：`packages/README.md:37` 指 `cabinet-routes.ts` 为 knowledge 消费方，但该文件（62 行）零 core 导入，只是路由注册表（L13-23 全引 host routes/*）；真实消费在 `verify-tool.ts`/`service.ts`/`routes/state-and-seat.ts`。【已验证】 |
| growth（1,112） | `growth-coordinator.ts`（1,069）+ `routes/growth-routes.ts`（244）= 1,313 | **中** | lint/patch/提案/遥测/睡眠综合在 core；host 持工具生命周期、`tools/result` 确定性遥测观测、scope 仲裁与 taint 读取组装（L382-449）。host 侧 ≈ 1.18× core 侧。【已验证】 |

**「极薄适配层」叙述裁决**：分层看成立（门面/路由/工具委托确实薄），总量看不成立——host 13,324 行 ≈ core 13,201 行，roster 镜像 host 侧 ≈ 1.6× core 侧；且存在明确可入核而未入的领域算法（`dirOwners`、记忆三分支策略、轮转重试环、scope 仲裁）。仓内自己的 `rotation.ts` 证明 ports 模式可行，故「这些逻辑必须住 host」不成立。注意区分：`notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md:19-21` 的「薄宿主」指**host 内部**单责协调器拆分（相对旧上帝对象），不是「host 相对 core 极薄」；该 note 的「真接缝」（L29-32）指**测试反循环自证**（真实 composition/CDP），与「第二适配器」无关。【已验证 + 判定为推断】

## ③ 第二消费者核查

**今天运行时消费 `cabinet-core` 的只有 `dsh-smart-assistant` 一个适配器。**【已验证】

| 消费者 | 性质 | 证据 |
|---|---|---|
| `dsh-smart-assistant/src/host/` 20 文件 | **唯一运行时适配器** | §1.1 导入图 |
| `src/client/` 9 文件 | 编译期 type-only，运行时擦除 | §1.2 |
| `tools/maintenance/cabinet-cli.ts` | 维护 CLI（`pnpm cabinet:validate/inspect/export-seat/import-seat/upgrade-preview`），**开发期第二代码消费者，非运行时适配器**；且走相对路径 `../../packages/cabinet-core/src/index.ts`（L15-23），绕开包说明符，连包接缝都不经过 | 根 `package.json:59-63` |
| `tests/core/`、`tests/host/` | 测试消费者；经 vitest alias 或相对路径解析（见 §④） | `vitest.config.ts:180-181` |
| `checks/gates/*`、`checks/verify/run.ts` | 门禁扫描 core 路径，非消费 | `checks/verify/run.ts:100` |
| `probes/diagnose/diagnose-core.ts` | **镜像常量而非导入**（L204-206 注释自认），由 `tests/host/session-diagnose.spec.ts:566` 钉住防漂移 | grep 命中 |

**V2 承诺的「IM 渠道 / 独立控制面」第二消费者：零代码落地。**全仓 notes 范围 grep `IM 渠道|独立控制面|control-plane|第二消费者` 仅命中 1 处——`notes/implemented/architecture/2026-11-28-v2-cabinet-epoch-cutover.md:12`，且是 **Problem 段的动机句**（「阻塞未来 IM 渠道或独立控制面复用」），不是 Decision 段的交付承诺。`notes/proposed/` 目录只有 `AGENTS.md`，无任何相关提案。packages 内无 IM/channel/控制面适配代码。【已验证】

**codebase-design 判据裁决**：「一个适配器 = 假想接缝，两个适配器 = 真接缝」。
- **包级物理接缝（双包）= 假想接缝**：唯一运行时适配器 + 一个绕开包说明符的维护 CLI；为第二消费者预留的复用价值从未被任何代码行使。【已验证事实 + 判据应用】
- **模块级接缝（core 的接口）= 真实且深**：core 不是浅数据结构包，而是持有状态机与算法的深模块（rotation ports、pack 编译校验、IFC 决策、核验算法），`tests/core/` 直接通过其接口测试（如 `tests/core/roster-and-rotation.spec.ts:352` 6 步轮转描述块）。测试是真实消费者但**不是第二产品适配器**——它验证同一接口，不跨接缝提供替代实现。【已验证 + 推断】

## ④ 删除测试：合并为单包（目录接缝 `src/core/` vs `src/host/`）逐项清单

假想操作：删除 `packages/cabinet-core/` 包边界，源码并入 `dsh-smart-assistant/src/core/`，host 改相对导入。逐项读真实实现判定：

### 4.1 Gate 01（纯核纯度）——**目录级门禁可保留**

实现 `checks/gates/architecture-boundary.ts:23-58` 是纯文本扫描：输入 `corePkgText` + `coreSources` + `runtimeSources`，不依赖包解析。收集器 `checks/verify/run.ts:100,154-169` 按**目录** `walk(join(coreDir,'src'))` 供料。合并后 `coreDir` 与收集器路径表达式须一并改写（`walk(join(coreDir,'src'))` 在 `coreDir=src/core/` 时会变成 `src/core/src` 空语料触发 `nonEmptyCorpusProblems` 红、`corePkgText` 读取落空），方可保留导入扫描与席位 ID 硬编码扫描（`SHOWCASE_SEAT_LITERAL` L17）。**真实损失（小）**：L31-43 对 core 独立 `package.json` 四依赖段的扫描失去对象——「core 不得**声明** `@deepseek-ai/*` 依赖」这一层没了机械守卫（导入层仍在）；合并包的 manifest 声明不再能区分 core/host 用途。需改写门禁负例 `tests/checks/v2-gates.test.ts:121-126`。【已验证】

### 4.2 Gate 12（lib/ 零残留 cabinet-core 导入）——**机制可删，条款空转，无真实属性损失**

实现 `checks/gates/self-containment.ts:14`（`CORE_SPECIFIER` 正则）+ L50-55（扫 libFiles）。合并后不存在 `cabinet-core` 说明符，条款**恒真空转**；其守护的底层属性「tarball 自闭」仍由同文件 `publishedClosureProblems`（L102-144，相对导入闭合 + files[] 覆盖）、`builtEsmExportProblems`（L63-95）、`checks/release/release-smoke.ts:67-78`、`tools/release/export-dist.ts:152-161` 守住。L36-49 的「src 相对导入不得逃出 packageDir」条款合并后**语义变化**：今天它物理禁止 host 相对引用 core（必须走包说明符→被内联），合并后 `../core/` 是合法内部导入。【已验证】

### 4.3 tsdown alwaysBundle + dts.resolve 内联机制——**可删（简化），非损失**

`packages/dsh-smart-assistant/tsdown.node.config.ts:19-28`：`dts.resolve:['cabinet-core']` + `deps.alwaysBundle:['cabinet-core']` 存在的唯一原因是 core 为 workspace 包、经 node_modules 解析；目录接缝下相对导入被 tsdown 默认打包，两项配置均不再需要。`docs/architecture.md:33-36` 的「发包自闭契约」整段随之简化。注意负知识：V2 note L50 记录 `dts eager:true` 曾致 4GB OOM、`resolve` 是修复——合并后类型图更大，dts 仍需共享程序模式（此为【推断】，未实测合并构建）。浏览器端 `tsdown.config.ts` 不受影响（client 类型导入本就擦除）。【已验证配置 + 推断构建行为】

### 4.4 workspace devDependency + private:true ——**可删；真实损失 = exports 接口纪律**

- `packages/dsh-smart-assistant/package.json:97` `"cabinet-core": "workspace:*"`（devDep）与 `packages/cabinet-core/package.json:5` `private:true` 随包消失。
- Gate 6a 三处条款空转/需改写：`checks/gates/vendor-release.ts:140-141`（cabinet-core 禁入任何依赖段）、L163-164（根 typecheck 脚本必须含 `cabinet-core` 字样——根 `package.json:16` 脚本需重写）、L174（双包版本锁步 0.3.1）。
- **真实损失**：core 今天 `exports` 仅 `'.'`→`src/index.ts` 与 `'./types'`→`src/types.ts`（core package.json L10-13），host 只能走 barrel，**无法合法触达 core 内部文件**（相对越界被 Gate 12 src 条款拦截）。合并后任何 host 文件可 `../../core/roster/store.ts` 直插内部——barrel 纪律从「机械强制」降级为「约定」，除非新写目录级门禁补位。这是删除测试中唯一需要**新增**守卫才能保住的属性。【已验证】

### 4.5 tests/core 纯 Node 测试道——**可保留，几乎零成本**

关键事实：测试道解析 core **不靠 workspace 包边界**，靠 vitest alias 直指源文件——`vitest.config.ts:180-181` 把 `cabinet-core`/`cabinet-core/types` alias 到 `packages/cabinet-core/src/{index,types}.ts`。车道语法按后缀/目录（`checks/test/lanes.ts:26-58`，spec 道 = `*.spec.ts` 无 child_process），`tests/core` 只是路径过滤器。`tests/tsconfig.json:7` include core src；`tests/core/calc-unhandled-rejection.e2e.ts:28` 按 `process.cwd()` 相对路径定位 core 入口。合并后**保留 alias 名指向 `src/core/index.ts` 可令 alias 解析的测试文件零改**；但 8 个经相对路径导入 core 的测试（route-invariants-matrix / security-tool-matrix / cabinet-routes-real-http / cabinet-routes / ifc-taint-hardening / v6-slice3-sleep-and-hub / executive-corpus-invariants / calc-unhandled-rejection.e2e）+ `tests/tsconfig.json` include 仍需有界路径改写。core 独立严格 tsconfig（`packages/cabinet-core/tsconfig.json`，strict + noUncheckedIndexedAccess + exactOptionalPropertyTypes）可以 `tsconfig.core.json` 形式保留独立 typecheck 程序。【已验证】

### 4.6 其余必须改的机械触点（路径常量改写，无概念损失）

| 文件 | 触点 |
|---|---|
| `packages/dsh-smart-assistant/tsconfig.host.json:10-13` | paths 映射改相对或保留 alias |
| `checks/gates/build-freshness.ts:250-255` | Gate 7b client 白名单 `cabinet-core/types` 改为目录级 type-only 规则 |
| `checks/test/run.ts:292-295` | `BUILT_INPUT_DIRS` 路径 |
| `vitest.config.ts:160` | coverage include 路径 |
| `checks/verify/run.ts:100,473` | coreDir 与 README 语料清单 |
| `checks/gates/notes.ts:227` | packageRoots |
| `tools/maintenance/cabinet-cli.ts:23` | 相对导入路径 |
| `checks/gates/vendor-release.ts:140-174` | 三条款改写 |
| `tests/checks/v2-gates.test.ts`（多处） | 门禁负例夹具路径 |
| `checks/gates/unknown-casts.baseline.json` | 基线键路径 |
| `checks/gates/deprecated-suppressions.baseline.json` | 基线键路径 |
| `tsconfig.base.json` / `tsconfig.test.json` | paths/include 键控 `cabinet-core` 路径 |

**删除测试小结**：合并的代价是约 30+ 个门禁/配置/测试文件的**有界路径改写**（头条原估 10-15 已被主 agent 实测取代，见收口卡执行判断）+ 一条需新增的目录级 barrel 守卫；换来的是删掉内联机制、版本锁步、workspace/private 簿记与 Gate 12 空转条款。「第二消费者就绪」的期权价值今天为零（§③）。唯一不可白拿的损失是 exports 接口纪律（4.4）。【已验证清单 + 推断总量】

## ⑤ 五个定制任务触面走查（核心交付）

口径：**读** = 正确完成任务所需的最小阅读面（happy path，不含排障）；**改** = 实际写入文件；每步标注「声明式数据」或「代码改动」。依据 `docs/guides/customization.md`、`packs/executive-cabinet/*` 实例、`tools/maintenance/cabinet-cli.ts` 与 core/host 实现。

### a. 给默认编队新增一名幕僚席位（legal）

| 步骤 | 文件 | 性质 |
|---|---|---|
| 读 | `docs/guides/customization.md` §一/§四（L63-79） | 治理文档 |
| 读 | `packs/executive-cabinet/pack.yaml`（28 行）、`advisors/chief/seat.yaml`（canConsult L8-11）、任一现有 `advisors/<id>/seat.yaml` + `SOUL.md` 作模板 | 声明式数据 |
| 改 1 | 新建 `advisors/legal/seat.yaml`（id/displayName/preset/clearance/routing/skills） | 声明式数据 |
| 改 2 | 新建 `advisors/legal/SOUL.md`（缺失仅警告：`pack.ts:553`） | 声明式数据（Markdown） |
| 改 3 | 新建 `advisors/legal/MEMORY.md`（初始席位记忆模板，见 pack 目录树） | 声明式数据 |
| 改 4 | `pack.yaml` `seats:` + `organization.groups:` 登记 legal（未登记磁盘目录会报警告，`pack.ts:446-451`） | 声明式数据 |
| 改 5 | `advisors/chief/seat.yaml` `canConsult` 追加 legal（`autoConnectNewSeatsToPrimary` 仅运行态 UI/API 路径生效，蓝图包路径需手写，customization.md L74） | 声明式数据 |
| 验 | `pnpm cabinet:validate`（零成本，走 core `pack.ts:275-327` 编译校验） | 命令 |

**触面：改 5（3 新 + 2 编辑），读 ≈5，全部声明式，零代码改动，零跨包写入**（全在 `dsh-smart-assistant/packs/`）。治理注意：改蓝图包只影响**新种子**；已存在的运行态 `<cabinetHome>` 受 `.pack-lock.json` 保护永不覆盖（customization.md L25），需 `cabinet:upgrade-preview` 或 Web UI 路径。规则 6（≥3 文件先立卡）是否覆盖纯 YAML 数据编辑存在措辞歧义（「动第一行源码前」），见 §⑥。【已验证】

### b. 某席设为只读 + 禁用一个原生工具 + 设推理档位

| 步骤 | 文件 | 性质 |
|---|---|---|
| 读 | `docs/guides/customization.md` §二 YAML 片段（L32-45）；档位天花板查 `docs/contracts/presets.md` 矩阵 | 治理文档 |
| 改 1 | `advisors/<id>/seat.yaml` `capabilities:` 块：`tools.fsMode: read-only` + `tools.disableNativeTools: [schedule_create]` + `modelProfile.reasoningEffort: high` | 声明式数据 |
| 验 | `pnpm cabinet:validate`；运行态下一轮生效（B8 增量通知） | 命令 |

**触面：改 1，读 1-2，全部声明式。** 执行机制（仅排障才需读）：校验在 core `capabilities.ts:83-134`（`validateSeatCapabilities`）；`disableNativeTools` 经 `verify-tool.ts:96-116` 原生 `agent.ctx.tools.restrict` + assemble + hard guard；`reasoningEffort` 经 `roster-bridge.ts:889-973` `agent.model.select`；子代理档位经 `dispatch-coordinator.ts:1028-1035`。实例参照 `finance/seat.yaml:13-20`。**零跨包。**【已验证】

### c. 为某席挂载只读知识集合（internal 密级）

两种形态，均声明式：

| 形态 | 改 | 依据 |
|---|---|---|
| 席位本地库（推荐） | 新建 `advisors/<id>/knowledge/index.yaml`（`id/title/description/classification: internal/trust: curated`）+ 放入文档文件 | 自动收编：core `knowledge/catalog.ts:359-443` 解析 `advisors/<id>/knowledge/`；实例 `shared/knowledge/index.yaml:1-5` 正是 internal |
| 本机目录挂载 | `advisors/<id>/seat.yaml` 增 `knowledge:` 块（`scope: mount` + 绝对路径 + classification/trust） | 校验 core `catalog.ts:113-149`（mount 必须绝对路径）+ `store.ts:293-305`（禁目录拦截） |

读：`customization.md` §三（L49-61）+ 一个 index.yaml 实例。**触面：改 1-2，全部声明式。** 密级交互：`internal` 全档可读；`cabinet-external`/`internal` clearance 席硬拒 `confidential`（`catalog.ts:129`）；只读库禁 write/edit 由 IFC 守卫。检索统一走 `kb_search`（`verify-tool.ts:180-258`）。**零跨包。**【已验证】

### d. 给某席加一条每周例程

| 步骤 | 文件 | 性质 |
|---|---|---|
| 读 | `customization.md` §四 step 2（routines 提及）；实例 `advisors/chief/seat.yaml:33-50`（`trigger: schedule` + `schedule.kind: weekly` + `time: 08:30:00.000` + `weekdays: [1..5]` + `timeZone: Asia/Shanghai` + `prompt` + `enabled`） | 声明式数据 |
| 改 1 | 目标 `advisors/<id>/seat.yaml` `routines:` 追加同构条目 | 声明式数据 |
| 验 | `pnpm cabinet:validate`（routines 随 seat.yaml 一体校验，`pack.ts:245` 注释「including cohesive routines」） | 命令 |

**触面：改 1，读 1-2，全部声明式。** 格式细节：`HH:mm` 会被 core 规范化为 `HH:mm:ss`（`routines.ts:39`）；运行态投影到原生 `ctx.schedule` 由 `routine-coordinator.ts` 负责（仅排障需读）。**零跨包。**【已验证】

### e. 新增一个仅某档位可见的策展技能

| 步骤 | 文件 | 性质 |
|---|---|---|
| 读 | `customization.md` §二（技能真隔离 L47）/§六（纯英文约定 L101）；实例 `presets/assistant/skills/project-economics/SKILL.md:1-7`（frontmatter `metadata.tiers: [cabinet-general, cabinet-sealed]`） | 治理文档 + 数据 |
| 改 1 | 新建 `presets/assistant/skills/<slug>/SKILL.md`：**英文**正文 + frontmatter `name/description/whenToUse/metadata.tiers: [目标档位]`（可选 `requires-tools`/`seats`） | 声明式数据（Markdown+frontmatter，模型可见 prose） |
| 改 2 | 目标席 `advisors/<id>/seat.yaml` `skills:` 追加 slug（`mode: scoped` 席必须列名才可见；`mode: all` 席按 tiers 自动过滤） | 声明式数据 |
| 验 | `pnpm verify` Gate 16 纯英文 + frontmatter 校验（`checks/gates/docs-collab.ts:301-302` CJK 即红）；运行态 `agent/pre-step` 热刷新 | 命令 |

**触面：改 2（1 新 + 1 编辑），读 ≈3-4。** 过滤机制（仅排障需读）：`skill-provider.ts:126-134` 按 `tiers`/`requires-tools`/`seats` 过滤，三层根（席位私有 rank 260 / 共享 300 / 策展 600，L164-199）；frontmatter 解析在 core `capabilities.ts:310`。**零跨包写入**，但治理负载最高：英文硬门禁 + 模型可见语言分工（根 AGENTS.md）。注意用户自定义技能走 `<cabinetHome>/skills/` 不受英文限（customization.md L101）。【已验证】

### 走查汇总

| 任务 | 改文件数 | 代码改动 | 跨包写入 | 必读治理文档 |
|---|---|---|---|---|
| a 新增席位 | 5 | 0 | 无 | customization.md（+presets.md 选档） |
| b 只读+禁工具+档位 | 1 | 0 | 无 | customization.md §二 |
| c internal 知识集合 | 1-2 | 0 | 无 | customization.md §三 |
| d 每周例程 | 1 | 0 | 无 | customization.md §四 + 实例 |
| e 档位策展技能 | 2 | 0 | 无 | customization.md §二/§六 + Gate 16 |

**五个任务 100% 声明式数据编辑，全部落在 `dsh-smart-assistant` 的 `packs/` 与 `presets/`，零 core 改动、零 host 代码改动、零跨包边界穿越。** core/host 代码只在理解 schema 或排障时才进入阅读面；happy path 靠指南 + 同构实例 + `cabinet:validate` 闭环。定制显性度对 AI Coding Agent 是高的。【已验证】

## ⑥ 入口链可发现性与治理负载

### 6.1 到达声明式定制面的跳数

- **最短路径（数据编辑）**：仓根 `AGENTS.md`（86 行）在「这是什么」段直链 `docs/guides/customization.md`（「定制手册见」）→ 指南（101 行，自带 YAML 片段与 CLI）→ `packs/executive-cabinet/*`。**2 跳文档即达数据面**，无需经过 architecture/contracts。【已验证】
- **代码改动路径（AGENTS.md「3 步最小路径」）**：`docs/architecture.md`（74）+ `docs/README.md`（48）→ `packages/README.md`（44）+ 包 `AGENTS.md`（10）+ 4 份薄合同（product 65 / presets 38 / security 35 / data-model 52 = 190）→ `docs/testing.md`（130）+ `docs/policy.md`（39）。**10 份文档 / 535 行**才到第一行代码；改架构另加 ADR 三步找法（`docs/README.md:14-17`：域合同直链 notes → 扫 `notes/rejected/` + `_backlog/triggers.md` → 活跃 notes 检索）。【已验证行数】

### 6.2 治理负载相对数据编辑简单度是否过重

- 治理总量：11 条硬规则（AGENTS.md）、16 门禁 + wiring 元门禁（`docs/policy.md:5`）、五级测试台阶（testing.md）、note 生命周期四态。
- **但对纯数据编辑，实际机械触面很轻**：Gate 01 席位硬编码只扫运行时源码，示范 ID 本来就合法住 packs（`architecture-boundary.ts:21`）；真正相关的只有 Gate 8 蓝图单源校验（经 `cabinet-cli validate --json`，`checks/gates/composition.ts:390`）与 Gate 16 技能英文/frontmatter。任务 b/c/d 单文件编辑甚至不触发 `pnpm check` 全量地板的必要性（指南只推两条零成本 CLI）。**治理重量集中在代码改动面，定制面被设计刻意豁免——「过重」对数据编辑不成立。**【已验证 + 判定】
- 两个真实的摩擦点：① 规则 6「预计修改 >= 3 个文件…动第一行源码前必须先建卡」——任务 a（5 文件）若按字面覆盖 YAML 编辑，则最常见的「加一席」要先走立卡流程；措辞「源码」是否含声明式数据存在歧义，AI agent 保守执行时会多付一张卡的成本。【已验证规则原文 + 歧义推断】② 遵循通用「改代码先读 8 份文档」的 agent 可能对 1 文件 YAML 编辑过度阅读——但 AGENTS.md 已把定制手册单独直链，路由本身给了捷径，属 agent 执行问题而非文档结构问题。【推断】

## ⑦ 证据小结

**双包接缝今天换来了什么（已验证）**：
1. 导入级纯度的机械证明（Gate 01）+ 核心零示范席位硬编码；
2. 发包自闭的机械证明链（tsdown 内联 + Gate 12 + release-smoke + export-dist）；
3. 纯 Node core 测试道与独立严格 typecheck 程序（alias 支撑，不依赖 DSH Harness）；
4. 一个真实的**深模块**接口：ports 状态机（rotation）、pack 编译校验、IFC 决策、核验算法，可脱离 DSH 单测；
5. 维护者落点路由（packages/README 镜像表，虽有一处 knowledge 行漂移）。

**代价（已验证）**：
1. 内联构建机制 + 版本锁步 + workspace/private 簿记 + 约 30+ 个按包路径键控的门禁/配置/测试文件（实测，原估 10-15 偏低）；
2. 「零 DSH 依赖」只是导入级真实——preset ID、原生工具名表、schedule 线格式、session/workspace 概念已烤进纯核（§1.4），第二适配器仍须满足 DSH 形状契约；
3. 「极薄适配层」总量不成立：host ≈ core 体量，roster 镜像 host 侧 1.6×，且 `dirOwners`、记忆三分支策略等可移植算法仍住 host（§②）；
4. 承诺的第二消费者（IM/控制面）零代码、零提案，包级接缝按 codebase-design 判据是**假想接缝**（§③）；
5. 文档漂移实例：`packages/README.md:37` knowledge 消费方指错文件。

**合并会损失什么（删除测试裁决）**：几乎全部机械保证可经有界路径改写保留（Gate 01 目录化、Gate 12 条款退役、测试道 alias 原样）；唯一真实损失是 **exports/barrel 接口纪律**从机械强制降为约定，需新增目录级门禁补位；「第二消费者就绪」期权今天价值为零。内联机制、锁步与簿记是纯简化收益。【已验证清单 + 推断】

**定制显性度**：五个典型任务全部 1-5 文件纯声明式编辑、零跨包、2 跳入口、零成本 CLI 校验——**写触面**对 AI Coding Agent 高度声明式（字段知识机器可读性待 S2 schema 补，2 跳是导航跳数非字段可达性）；治理重量正确地压在代码面而非数据面，唯一歧义是规则 6 对 ≥3 文件数据编辑的立卡要求。【已验证】

> 本材料不做方案辩护：双包保留、目录合并或第三条路的取舍，由主 agent 结合 `261210-dsh-native-capability-map.md` 与推敲卡综合裁决。
