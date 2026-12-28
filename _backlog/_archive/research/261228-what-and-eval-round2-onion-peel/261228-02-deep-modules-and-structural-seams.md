---
topic: 深模块与结构接缝审计：复审第一轮拆解、TS 6 桶导出解剖、11 个千行文件定性与 M6/M7/M8/M9 结构病灶
intent: 用 Matt Pocock 02-deep-modules-and-layout 的精确标尺（Leverage / Deletion Test / Public vs Private Seam / Divergent Change / Shotgun Surgery）替代单纯按文件行数判断，给出精准的 L1 深模块重切靶标
---

# 深模块与结构接缝审计

> 快照基准：`HEAD bdae696`（2026-12-28）。所有导出与消费者计数均经 TypeScript 6 Compiler API（`checker.getExportsOfModule` 与 AST 遍历）直接核实。

## 一、对第一轮两项代码改动的诚实复审

| 改动 | 规模 | Matt Pocock 裁决 | 证据 |
|---|---:|---|---|
| **`src/host/memory-llm-seams.ts`** | 161 行 | **真深模块改进（保留范本）** | 2 个 SDK 风格具名函数收口于 1 个真实外部 port `MemoryLlmPort`（生产 `ctx.llm` + 测试内存替身 2 个真实 adapter），近侧解析与超时可毫秒级单测，远侧独立评测。 |
| **`routes/state-and-seat.ts` 三拆** | 1,100 → 1,149 行（`+49`） | **未触及核心复杂度 + 半截 Expand–Contract** | 拆成 3 文件后，`handlePostSeat` 仍是 384 行单体 HTTP 处理器（手握多文件暂存回滚、4 次重试 CAS 回滚循环、直接调 `sessionController`/`workspaceRegistry`，并留 `handleGetState`/`parseAuthorizedDirs` 兼容重导出垫片）；`seat-mutation-policy.ts`（193 行）把 8 个内部函数 100% 导出（7/8 仅 1 个调用方），**未过 Deletion Test**（典型浅 helper 抽屉）；`state-route.ts`（260 行）自称只读投影，每次 `GET` 却触发 **3 处写盘/状态变异**（`reloadMattersAndBindings`、`scanInboxNow`、`reconcileActiveMatters`）。 |

**结论**：事务性席位管理属于领域协调 seam（`SeatLifecycle`），不属于 HTTP 路由处理器；把校验函数搬进同目录浅抽屉并未提升 depth。

## 二、`src/core/index.ts` 巨型 Barrel 精确解剖（TS 6 Compiler API）

`src/core/index.ts` 含 **63 行 `export *`**（覆盖 65 个非 index 文件中的 63 个），共对外暴露 **`752` 个符号**（**`485` 值导出 + `267` 类型导出**；第一轮正则口径 `653` 漏计了部分类型与重导出）。

### 消费者分桶（752 符号）

| 消费桶 | 符号数 | 占比 | 值 / 类型 | 含义 |
|---|---:|---:|---|---|
| `src/host/` + `src/{index,roster}.ts` | **323** | 43.0% | 252 / 71 | 真实生产运行时契约 |
| `src/client/` 仅类型 | **5** | 0.7% | 0 / 5 | 客户端 type-only 引用（Gate 7b） |
| `checks/` + `tools/` + `probes/` 专用 | **16** | 2.1% | 16 / 0 | CLI/门禁专用（如 `portability`、`scaffold`、`buildPromptPreviewReport`） |
| **`tests/` 专用** | **122** | **16.2%** | **113 / 9** | **白盒测试接缝泄露上公开面** |
| **`core` 内部专用** | **70** | **9.3%** | **36 / 34** | **因 `export *` 顺带泄露的内部助手** |
| **零消费者（死导出）** | **216** | **28.7%** | **68 / 148** | **无引用僵尸公开导出** |

> **`408 / 752`（`54.3%`）符号**——以及 **`217 / 485`（`44.7%`）运行时值**——没有任何生产或 CLI 消费者。

### 分域泄露明细

| 域 | 总导出 | 生产 | Client | Infra | TestsOnly | CoreOnly | Dead(0) | 非生产占比 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `roster` | 172 | 82 | 1 | 10 | 17 | 16 | 46 | 45.9% |
| `ifc` | 133 | 55 | 0 | 4 | 27 | 10 | 37 | 55.6% |
| `brain` | 83 | 31 | 0 | 2 | 17 | 6 | 27 | 60.2% |
| `verify` | 80 | 28 | 0 | 0 | 14 | 4 | 34 | 65.0% |
| `dream` | 74 | 35 | 0 | 0 | 5 | 6 | 28 | 52.7% |
| `(root) types.ts` + `shared` | 74 | 38 | 4 | 0 | 5 | 18 | 9 | 43.2% |
| `growth` | 51 | 29 | 0 | 0 | 9 | 1 | 12 | 43.1% |
| `safety` | 49 | 15 | 0 | 0 | 19 | 5 | 10 | **69.4%** |
| `knowledge` | 36 | 10 | 0 | 0 | 9 | 4 | 13 | **72.2%** |

最严重泄露户：`dream/schema.ts`（12 个内部路径/上限常量 + 3 个守卫，15 个死值）、`ifc/tool-catalog.ts`（15 个纯测试用分类表/helper）、`knowledge/catalog.ts`（树遍历与解析内部函数）、`safety/result.ts`（7 个纯测试用构造子）、`brain/commitments.ts`（5 个无宿主调用函数）、`roster/portability.ts`（0 生产调用、7 死导出）以及 `roster/matters.ts`（死导出 `isMatterAwaitingPrincipal`，已与客户端漂移）。

### 内部环与域纠缠

- **值级文件环 = 0**，但存在 **2 条类型级文件环**（`roster/types.ts ↔ ifc/tool-policy.ts ↔ ifc/tool-catalog.ts`）与 **6 对双向域纠缠**（`roster↔ifc`、`roster↔knowledge`、`roster↔brain`、`brain↔knowledge`、`ifc↔knowledge`、`ifc↔brain`）。
- 根本原因：① 原始领域词表类型住在 `roster/types.ts` 而非零依赖叶模块；② `expandTildePath` / `isProtocolRelativeUrl` 住在 `ifc/paths.ts` 而非 `safety/paths.ts`；③ **Gate 01 强制「全核单一巨型 barrel」恰恰倒转了 Matt 的「多小入口反 Barrel + 路径深度定公私」原则**，把所有域内部 helper 与白盒测试全挤进 752 符号的漏斗。

## 三、11 个超千行文件定性：真深模块 vs 宽接口上帝对象

> **保护原则**：切勿因「超过 1,000 行」盲拆真深模块；应保护高 leverage 窄接口模块，精准重切宽接口上帝对象与多责缝合体。

| 文件 | 行数 | 公开面 | 可变状态 | 定性 | 核心诊断 |
|---|---:|---|---|---|---|
| `host/dream-coordinator.ts` | 1,253 | **9 方法** | 3 字段 | **真深模块（保护）** | 接口窄、崩溃可恢复暂存状态机内聚，写委托 `MemoryWriteFacade`，模型委托 `memory-llm-seams.ts` |
| `host/ifc-hooks.ts` | 1,171 | **1 函数** | 5 私有容器 | **真深模块（保护）** | 高杠杆单一安全流水线；仅末尾 L1116–1170 `sessionReferenceResolver` 略有 UI 泄漏 |
| *(参照标杆)* `host/memory-write-facade.ts` | 883 | **14 方法** | 0 无守卫缓存 | **真深模块标杆** | 启机恢复（`whenReady`）、单锁（`brain:all`）、SHA-256 CAS、写前快照与行级撤销 |
| `host/brain-hooks.ts` | 1,117 | 1 函数 + 2 方法 | 5 私有容器 | **混合 3 生命周期** | 塞入 Stage-2 熔断（应归 IFC）+ 2 个记忆工具（529 行）+ 闲置巩固（205 行） |
| **`host/service.ts`** | 1,733 | **70 方法 + 14 字段** | **23 容器** | **上帝对象 / 服务定位器（重切）** | **8+ 变更轴**：manifest、matters 缓存、会话拓扑、IFC 上下文、3 类扩展注册表、冻结提示缓存、turn intent、读指纹、泛型写锁袋 |
| **`host/dispatch-coordinator.ts`** | 1,782 | 18 方法 | **13 容器/锁** | **纠缠状态机（重切）** | 单个 **684 行** `createDispatchTool` 混杂 schema/IFC/子代理/无锁写 `commitMatter`/手动回滚；复制粘贴写锁 `settlementFlushQueues`；`persistDispatches` **静默吞写盘错误** |
| **`host/verify-tool.ts`** | 1,370 | 1 函数 | 3 disposer Map | **五工具巨型闭包（重切）** | 表面 1 个导出，内部 `bindAgent`（517 行）塞了 5 个无关工具：`read_document`、`kb_search`、`verify_deliverable`、`cabinet_calc`、`session_recall` |
| **`host/roster-bridge.ts`** | 1,193 | **34 方法** | 6 Map + 5 子协 | **浅透传门面 + 外挂混杂（重切）** | **32/34 方法（~330 行）是一行转发器**（未过 Deletion Test）；构造期 4 向循环回调网；另兼管事件复用、`cabinet_open_matter` 工具、effort 同步与 `agentPresets.select` 补丁 |
| **`host/matter-coordinator.ts`** | 1,283 | 24 方法 | 8 容器 | **主权撕裂协调器（高 M7/M9）** | 无法独占 `matters.json`（`service` 持缓存与写、`dispatch-coordinator` 无锁直改、`roster-bridge` 持开立工具、`workflow-routes` 直写 `lastSeenAt`）；`GET` 触发 `reconcileActiveMatters` |
| `host/growth-coordinator.ts` | 1,412 | 16 方法 | 1 Map + hook | **3 子系统合体** | 混装技能、入库（248 行）、遥测与睡眠综合；复用了无关的 `'brain:all'` 锁，并存在未纳入 teardown drain 的悬空 `void withBrainWriteLock(...)` |
| `core/roster/pack.ts` | 1,377 | 18 值 + 10 类型 | 4 Set | **4 关注点混合核** | 混装蓝图编译、`seat.yaml` 读写、诊断格式化与 CLI 专用 prompt-preview/persona 抽取（0 生产调用） |
| `client/panels/cabinet-panel.tsx` | 1,272 | 5 导出 | **20 `useState`** | **单体 UI 上帝组件** | 单个 **968 行** React 组件混装 4 个无关页签，并复制服务端校验规则（`SEAT_ID_RE`、`clampDirsForPreset`、`buildSeatToolsCapabilities`） |

## 四、仍在运行的结构性缺陷制造机（M6 / M8 / M7 / M9）

### A. M6（ParseGap）：7 族解析器仍处于多头重复状态

`src/shared/markdown-scan.ts` 已收编 5 处消费，但以下 **7 族解析器仍未统一且存在真实行为分歧**：

1. **6 套独立代码围栏扫描器**：除 `shared/markdown-scan.ts` 外，`core/safety/parse.ts`（手写两套循环）、`core/dream/clean-and-patch.ts`、`client/panels/memory-parse.ts`、`client/contract/markdown-fence.ts` + `markdown-safe.tsx`、`client/conversation/session-views.tsx`（朴素反引号正则）均遗漏容器块或缩进代码块。
2. **2 套 HTML 注释剥离器**：`client/reader/reader-model.ts:77-143` 用 66 行重写了 `shared/markdown-scan.ts:407-473` 的 `stripHtmlCommentsFromLines`（而前者早已间接导入后者）。
3. **6 套不兼容 YAML Frontmatter 解析器**：`deliverable-contract.ts`（支持 BOM + 空块 + 行尾空格）、`capabilities.ts`（拒 BOM 与空块）、`growth/proposals.ts`（拒 BOM/尾空/空块）、`growth-coordinator.ts`、`skill-provider.ts`、`reader-model.ts`。
4. **4 套引用与链接提取器**：`verify/reader.ts:60-75` 的 `extractLocalCitations` **完全不跳过代码围栏与 HTML 注释**，却直接喂入 `bundle.citations`！其余分散在 `verify/citations.ts`、`reader-model.ts`、`markdown-safe.tsx` 与零散正则。
5. **3 套 `~/` 展开器**：`ifc/paths.ts`（不 `.trim()`）、`roster/store.ts`（`.trim()`）、`knowledge/catalog.ts`（`.trim()` + 默认 `homedir()`）。
6. **4 套 URL/scheme 守卫**：`ifc/{guard,paths,ssrf}.ts`、`brain/proposals.ts`、`reader-model.ts` + `markdown-safe.tsx`、`ifc-hooks.ts`。
7. **2 套承诺账本解析器**：`core/brain/commitments.ts` 与 `client/contract/cards.tsx`（遗留「browser-safe mirror」注释）。

### B. M8（双投影 / SSOT 漂移）：2 处已实证活漂移 + 7 对潜伏双生

| 概念 | 副本 A（Core/Host） | 副本 B（Client/Other） | 状态 |
|---|---|---|---|
| **事项待拍板判定** | `core/roster/matters.ts:232` `isMatterAwaitingPrincipal`（含 `pending_confirm`） | `client/contract/cards.tsx:75` `matterView`（**排除 `pending_confirm`**） | **已活漂移** |
| **记忆条目小标题正则** | `core/brain/proposals.ts:51` `BULLET_HEADING_RE`（`{1,24}`，允许 `/`） | `client/panels/memory-parse.ts:78` `TOPIC_HEADING_RE`（`{2,24}`，禁 `/`） | **已活漂移** |
| **出厂占位符集合** | `core/dream/clean-and-patch.ts:16-36` | `client/panels/memory-parse.ts:81-94` | 双生复制（应归 `src/shared/`） |
| **记忆行 ↔ 提案溯源匹配** | `core/brain/proposals.ts:494`（仅匹配中文 `｜原话`） | `client/contract/cards.tsx:153`（漏英式 `| Quote:`） | 双生复制且英式漏判 |
| **承诺账本解析** | `core/brain/commitments.ts:60` | `client/contract/cards.tsx:109` | 双生复制（应归 `src/shared/`） |
| **预设能力 / 目录钳位** | `core/roster/capabilities.ts` + `seat-mutation-policy.ts:142` | `client/panels/cabinet-panel.tsx:206-231` + `SEAT_ID_RE` | 三份拷贝 |
| **会话角色分类** | `service.ts:754` + `state-route.ts:90-131` | `client/contract/api.ts:662` `scopeSessionContext` | 三方投影 |
| **主入口席位解析** | `core/roster/store.ts:471` `resolvePrimarySeat` | `client/contract/api.ts:584` `findPrimarySeat` | 双份回退链 |
| **专席 ↔ 事项关联连接** | `client/contract/role-projection.ts:162` | `client/contract/api.ts:608-622` | Client 层内重复 |

### C. M7/M9（并发 / 生命周期 / 半写回滚）：缺失共享事务存储原语

- **6 套各自为政的串行锁**：`service.ts` `withBrainWriteLock`（`'brain:all'` 被无关 `growth-proposals.json` / `growth-telemetry.json` 过载共享）、`dispatch-coordinator.ts:640` 复制粘贴版 `settlementFlushQueues`、`matter-coordinator.ts:157` `archiveSyncTail`、`seat-lifecycle.ts:57-60` 4 枚独立状态锁、`workflow-routes.ts:25` 模块级 `WeakMap`（被 `growth-routes.ts` 侧向导入）、`routine-coordinator.ts:115` 外置 `queuedRoutineSync`。且 `growth-coordinator`、`matter-coordinator`、`routine-coordinator` 的异步写未接入 `inFlightWrites` 卸载排水。
- **活结构缺陷 —— 10/17 处 `commitMatter` 无锁全量覆盖写**：`service.ts:596` `commitMatter(matter)` 无内部锁、无 CAS。`matter-coordinator.ts` 有 8 处无锁调用（L472/697/739/759/815/830/838/847，含 `GET /api/cabinet.state` 触发的 `reconcileActiveMatters`），`dispatch-coordinator.ts` 有 2 处跨协无锁调用（L1100/1350）；因无单一领域守卫，`status !== 'archived'` 不变量被迫散落重复 **7 次**。
- **5 处手搓半写回滚**：`state-and-seat.ts`（`syncSeatYamlIfTracked(updatedPrimary)` 抛错时已提交 manifest 不会回滚）、`dispatch-coordinator.ts`（无锁回滚 + `persistDispatches` 吞异常）、`routine-coordinator.ts`（~80 行）、`matter-coordinator.ts`、`growth-coordinator.ts`。

## 五、L1 深模块重切候选排序（按消灭缺陷类杠杆）

1. **[Strong · 首选]** **`KeyedSerialQueue` + 事务 `LedgerStore<T>` + 独占 `MatterStore` / `SeatLifecycle` 领域接缝**（根治 M7/M9、`commitMatter` 无锁、`state-and-seat.ts` 事务逻辑与 `seat-mutation-policy.ts` 浅抽屉）。先走 `Design It Twice` 拍板接口。
2. **[Strong]** **按真职责拆分 `service.ts`、`verify-tool.ts`（5 工具拆独立模块）与 `roster-bridge.ts`（去 32 透传转发、迁回 `openMatter` 工具与 effort 同步、解 4 向循环回调）**。
3. **[Strong]** **完成 `src/shared/` 单源解析与投影收口**（一次性消灭 7 族 M6 解析分歧与 9 处 M8 镜像/活漂移，删死 `isMatterAwaitingPrincipal`）。
4. **[Strong]** **`Expand–Contract` 将 `src/core/index.ts` 演进为 8 个按域小入口 + 私有实现 + `core/cli.ts`**（公开面 `752 → ~330`，断 2 条类型环与 6 对域纠缠，同步更新 Gate 01 并跑 `Pass → Fail → Pass`）。
5. **[Worth exploring]** **拆分 `dispatch-coordinator.ts` 的 684 行 `createDispatchTool` 与 `cabinet-panel.tsx` 的 968 行 4 页签组件**。
