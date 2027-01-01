---
topic: 基于本仓产品性质对 DSH 0.4 推荐的红队复核
intent: 检验「auxiliary-model 接 DREAM 为 P0」是否站得住，并给出与产品性质一致的最可靠优先级
---

# DSH 0.4 产品适配性红队复核

> 标注：`事实`=可从源码/合同/Note 直接核；`推断`=基于事实的产品判断，未经运行验证。本轮只读，只写本文件；不建卡、不改源码、不建议立即实施。
> 路径简写：`dream-coordinator.ts`、`brain-consolidation.ts`、`growth-coordinator.ts`、`routine-coordinator.ts`、`dispatch-coordinator.ts` 指 `packages/dsh-smart-assistant/src/host/`；`session-recall-tool.ts` 指 `.../src/host/tools/`；`routes/brain-routes.ts` 指 `.../src/host/routes/`；`patches/cabinet-core.patch.yml` 指 `packages/dsh-smart-assistant/patches/`；`src/core/...`、`core/...` 指 `packages/dsh-smart-assistant/src/core/`；`2027-...` 指 `notes/implemented/architecture/`；`upgrade-guide/...` 指 `vendor/dsh/docs/upgrade-guide/`。

## 一、裁决摘要

- **前一版 P0 应撤回。** 应撤回的是“auxiliary-model 是本仓第一优先、能真实减薄”的排序与收益表述；其技术事实（默认必须 `primary`、无服务回退 primary、状态机不能删）仍然成立。
- **auxiliary-model 的真实性质是“新增一个可覆盖的任务模型配置面”，不是“删掉一段现有路由代码”。** DREAM 的三级主路由回退链仍需保留来提供 `primary`；最多能替换约 7 行最低推理配置。默认用户看不到任务页，普通用户得到的是“没有变化”，高级用户得到的是“可以把记忆送去另一个提供方”的新信任面。
- **session-search 的 `header`/`bestMatch` 缺口不是不可逾越的障碍。** 可用 `listSessions` header map + `includeSessionIds`/`origins` 过滤器做安全适配；但这不是直接借力，也不是净减重：要换索引、重开 D2、补分类/污点/测试，并接受新的敏感副本。它唯一可能带来的产品价值是**中文管理者跨会话召回质量**。
- **它是唯一值得进一步验证的产品级候选，但验证不等于采用。** 当前应继续默认关闭；先量测真实中文查询的召回缺口，缺口不成立就维持现状。
- **滚动迭代：0.4 给零件，不给循环。** 检索、模型选择、进度叙述各有零件；本仓的状态机与验收门仍由应用层负责（DSH 既有 host-side storage 可用，但不替代策略/事务）。产品循环的瓶颈不是“功能不够”，而是“输入更准、审批更少而准、验证更可信”。
- **如果只能选一个：** 把唯一验证额度给 **session-search 的中文召回**；第一步是量测现状缺口，不是接引擎。`auxiliary-model` 撤回，默认边界不动。
- **代码动作：本轮建议为零。** 不建议改默认、加任务槽、加索引、加 UI，也不建议建卡。

## 二、repo now nature：产品优先，框架是扩展阶梯

### 2.1 产品是什么

- `事实` 产品合同把本仓定义为“面向企业管理者与独立高管的桌面个人代理与隔离幕僚团”（`docs/contracts/product.md:5`）。
- `事实` 产品优先级是：P0 静默运行、零自找授权（`:7-10`）；P1 清爽客厅前台 + 行动看板（`:12-21`）；P2 原生隔离子代理真并行（`:23-26`）；P3 严肃交付、核验与单点记忆（`:28-33`）。
- `事实` 默认产品主动隐藏开发者面：编程 preset 禁用（`:46-50`）、插件管理（`:59`）、终端/轨迹（`:61-62`）、权限切换（`:65-66`）、子智能体模型设置（`:73`）、Team（`:84`）、`session-environment`（`:86`）、`session-search-sqlite`（`:52,102`）。
- `事实` D1/D2/D3 是明确的产品边界：标题固定 `primary`、会话全文索引默认关闭、Workspace 多文件夹写根关闭；共享辅助模型区默认隐藏，任务级模型控制只留给 power-user（`notes/implemented/architecture/2027-01-01-cabinet-040-default-boundaries.md:13-18`；`docs/contracts/product.md:101-104`）。
- `事实` 纯核 `src/core/` 零 `@deepseek-ai/*` 依赖，DSH 能力只从 host/client 适配层进入（`docs/contracts/product.md:36`；`AGENTS.md:50`；`docs/architecture.md:35`）。

### 2.2 “应用框架”是哪一种框架

- `事实` README 的定位是“把 DeepSeek Harness 变成你的桌面个人幕僚团”，并强调 Overlay not a fork、零代码 YAML 蓝图包、面向管理者与知识工作者（`README.md:9,31,57-64`）。
- `事实` 仓内确有五阶定制阶梯：L0 对话养成、L1 声明式蓝图包、L2 开发者/高级用户 Profile Overlay、L3 外部 MCP 与伴生 Cordis 插件、L4 修改本仓核与适配层；该指南明确面向 Coding Agent 与开发者（`docs/guides/companion-extension-cookbook.md:3,9-13`）。
- `事实` L2 的定位写得很清楚：为**开发者/高级用户**恢复原生生态 UI（Agent Teams / 插件管理 / 轨迹 / 终端）；`executive-shell` 只藏开发入口，不混入安全红线（同上`:11,33`）。
- `推断` 所以“应用框架/蓝图包分发”是本仓的**扩展阶梯**：让席位、蓝图包、伴生插件作者能定制；它不是“默认产品要暴露全部 DSH 开发面”的理由。默认产品仍是那个安静、隐私优先、行动看板中心的幕僚台。

### 2.3 由产品性质推出的采用检验

`推断` 一个 0.4 原语要被默认产品采用，至少应同时满足：

1. 默认的安静、隐私、审批与低技术接触面不变；
2. 能力只在 host 适配层接入，领域政策/状态仍留在 core；
3. 要么删掉现有代码，要么改善一个可验证的产品结果；
4. 不新增默认可见的配置/UI/信任面，不把“让用户自己调模型/索引”当成产品价值。

不满足第 3 条的，是框架扩张或 power-user 选项，不是产品优先级。

## 三、auxiliary-model：真实减薄，还是仅新配置面

### 3.1 它到底做了什么

> 本节以下 `src/...` 与 `README.md` 均指 `vendor/dsh/packages/llm/auxiliary-model/`；引用其他包时写全路径。

- `事实` `bindSlot(ctx, task, page='bundle')` 在声明时取 `owner = ctx.fiber.entry.options.id`，`bundle` 页把 `rowId` 设为该 owner，`builtin` 页则不设 `rowId`（`vendor/dsh/packages/llm/auxiliary-model/src/index.ts:132-135`）。
- `事实` 任务描述符包含 `settingsNs`、可选 `rowId`、`defaultModel: 'primary'|'auxiliary'`、`defaultEffort: 'lowest'|'inherit'`（`src/types.ts:17-27`）。
- `事实` 第三方 bundle 必须自己提供 `auxiliary-model-<task>` 偏好行；该行的插件只接受这个 id 前缀并注册 preference（`src/slot.ts:32-39`；`README.md:64`）。缺行或禁用时，slot 只警告并回退到声明默认（`README.md:64`；`src/index.ts:153-155`）。
- `事实` `resolve(primary)` 在没有服务时直接用调用方给的 primary（`src/index.ts:147-150`）；有服务时优先级是：任务偏好 > 任务声明默认 > 共享 `auxiliary`/`automatic`；`automatic` 先查共享候选（默认 DeepSeek Flash），再回退 primary；显式 route 则固定该 route（`src/index.ts:224-245`；`src/index.ts:98-102`；`README.md:12,14`）。
- `事实` 关键限制：**resolver 不能从 Session 推断 primary，调用方必须提供**（`README.md:93`）。
- `事实` 任务设置控件出现在声明 bundle 的 Settings 页；`builtin` 只是给隐藏/独立插件一个内置 Plugins 页（`README.md:62`）。两种页面都注册在 `plugins.bundle.settings` 或 `plugins.item`，也就是插件管理器内（`vendor/dsh/packages/client/ui-settings-models/src/client/PluginModels.tsx:26-30,43,78-98`），而本仓默认关闭 `ui-plugin-manager`（`docs/contracts/product.md:59`）。

### 3.2 对 DREAM 能删什么、不能删什么

- `事实` DREAM 现在自己解析三级主路由：live primary agent → primary seat `modelProfile` → `agentDefaultModel`（`packages/dsh-smart-assistant/src/host/dream-coordinator.ts:3-4,1173-1216`），再把 route 交给 `planDreamConsolidation`（`:704-728`）。
- `事实` 如果改用 slot，调用方仍必须提供 primary。slot 只“选 route”，不“找 primary”。因此 `resolveDreamModelRoute()` 的三级链在不改变现有语义的前提下**不能删**；它正是喂给 `resolve(primary)` 的输入。
- `事实` DREAM 的 lease、stage、校验、staging、回滚、确认仍在协调器与 core 里（`dream-coordinator.ts:3-10,654-663,699-750`）；0.4 没有等价物。
- `事实` 单会话记忆巩固走的是当前 agent 自己的 live model（`packages/dsh-smart-assistant/src/host/brain-consolidation.ts:174-176,225-230`），同样需要调用方提供 primary；改 slot 后这段 route 解析也保留。
- `事实` 真正可能被替换的，只有 `planDreamConsolidation` 里 7 行的 lowest-effort 配置（`packages/dsh-smart-assistant/src/host/memory-llm-seams.ts:148-154`），改用 `defaultEffort: 'lowest'`。代价是新增 `bindSlot` 声明、resolve/configure 透传、测试与文档。
- `事实` 现在并不存在“DREAM 模型设置 UI”可删；前一版所说的“未来不用为 DREAM 单独造模型设置 UI”是未来假设，不是现有代码。`事实` 共享辅助模型区在本仓默认隐藏（`docs/contracts/product.md:104`），任务页又在默认关闭的插件管理器内。

| 现有代码/资产 | 借 auxiliary-model 后 | 判定 |
|---|---|---|
| DREAM 三级主路由链（约 44 行） | 仍需保留，作为 `resolve(primary)` 的输入 | 不能删 |
| 单会话巩固的 agent route（3 行） | 仍需保留 | 不能删 |
| DREAM lowest-effort configure（7 行） | 可改为 `defaultEffort: 'lowest'` | 最多删这 7 行 |
| 状态机/租约/校验/回滚 | 无替代 | 不能删 |
| “未来的任务设置 UI” | 现在不存在，新增的是配置面 | 不是减薄 |

### 3.3 产品契合与信任面

- `事实` D1 把标题固定为 `primary`，理由就是 0.4 默认会把标题交给 DeepSeek Flash，改变提供方/计费（`notes/implemented/architecture/2027-01-01-dsh-040-migration-and-boundaries.md:29`；`docs/contracts/product.md:104`）。`推断` 标题尚且如此，DREAM 输入更敏感。
- `事实` DREAM 提示词包含 `USER.md`、`shared/MEMORY.md`、主理人席位 `MEMORY.md` 与 clean proposals（`dream-coordinator.ts:715-722`）；单会话巩固的提示词包含 `currentMemory`、`currentUser` 与 `transcriptExcerpt`（`brain-consolidation.ts:215-221`）。把这些交给另一个提供方，是实质的数据外送与计费变化（`vendor/dsh/packages/llm/auxiliary-model/README.md:14`）。
- `事实` 默认 `primary` 时不会自动外送；普通用户也看不到任务页，无法选择；只有高级用户能通过 profile patch 改（若随包提供偏好行）。
- `推断` 于是默认用户体验是“什么也没发生”，高级用户得到的是一个新增的、可把记忆送去别处的开关。
- `事实` 本仓对“模型选择”的既有立场是席位模型由 `cabinet.yaml` 管理，子智能体模型设置默认隐藏（`docs/contracts/product.md:73`）；默认边界 Note 明确把任务级模型控制归为 power-user/高级配置（`2027-01-01-cabinet-040-default-boundaries.md:17`）。
- `推断` 因此任务级模型控制不是当前产品需求。
- `推断` 因此它不属于“产品需要但没有”的缺口；它是“框架作者可能想要、产品用户不需要”的能力。若未来产品真的开放任务级模型控制，必须先有显式的 power-user 入口、默认 `primary`、外送说明与审计；现在不具备这些设计条件。

**判定：仅新配置面；不建议现在做。** 前一版把它排 P0，是把这个框架原语的“存在”误当成“本仓产品的优先级”。应撤回 P0 排名与“能真实减薄”的收益表述；保留其技术事实与“默认必须 primary”的约束。

## 四、session-search：不是不可逾越，但也不是净减重

### 4.1 可行性：缺口可以适配，不是死路

- `事实` 新服务命中是 `{ sessionId, title?, cwd?, createdAt, parentSession?, match }`；`match` 有 `field/seq/time/snippet/highlights`，但没有 `header`（`vendor/dsh/packages/session-search/session-search/src/types.ts:70-93`）。`match.seq` 可为空（标题命中）。
- `事实` 查询支持 `includeSessionIds`、`excludeSessionIds`、`origins`、`parentSessions`、`createdAt` 等过滤（同上`:114-120`），allowlist 以 JSON 参数传入（`vendor/dsh/packages/session-search/session-search-sqlite/src/query-plan.ts:211-213`）。
- `事实` 旧服务 `searchSessions` 的命中带 `header` 与 `bestMatch`（`vendor/dsh/packages/session-query/session-query/src/types.ts:302-306`），本仓当前直接拿它们做席位/密级/归档分类（`packages/dsh-smart-assistant/src/host/tools/session-recall-tool.ts:363-432`）。
- `推断` 用 `sessionQuery.listSessions()` 建 header map，再用 `includeSessionIds` 限定可读集合，最后逐条复跑现有 `assessHit`/`allowedForCaller` 分类，是可行适配；`bestMatch.seq/snippet` 可由 `match.seq/snippet` 替代，只需处理 `seq: null` 与失败关闭。`header` 缺失不是不可逾越的障碍，只是额外代码与一次全量会话头读取。
- `事实` 新索引的 tokenizer 是 trigram + CJK bigram（`vendor/dsh/packages/session-search/session-search-sqlite/src/text.ts:171-191`），支持子串与中文；旧 FTS 是 `unicode61` token 匹配，不匹配任意子串（`vendor/dsh/packages/session-query/session-query-sqlite/README.md:63,145`）。这正是本仓要维护约 150 行 CJK fallback 的原因（`session-recall-tool.ts:96-250`；上限 48 个会话、8 秒，`:55-56,170,187`）。

### 4.2 代价：换引擎，不是“白捡 150 行”

- `事实` 启用新索引要重开 D2 的默认关闭决定（`docs/contracts/product.md:52,102`；`2027-01-01-cabinet-040-default-boundaries.md:15`）。本仓当前没有任何 `ctx.sessionSearch` 消费者；若迁 `session_recall`，它才会成为真实消费者。
- `事实` 新索引默认 `indexThinking: true`、`indexToolResults: false`、`warmup: true`（`vendor/dsh/packages/session-search/session-search-sqlite/src/index.ts:179-184,208`；`README.md:41-42,56`）。Web 组合会继承 `warmup: true`（`vendor/dsh/packages/bundle/web-app/cordis.patch.yml:31-33`）。
- `事实` 旧 FTS 的提取包含 `tool/result`，但不包含 reasoning（`vendor/dsh/packages/session-query/session-query/src/extraction.ts:19-31,74-75`）。因此若按新索引默认值直接切换，会**新增 thinking 入索引**（新的敏感副本）并**丢掉 tool-result 召回**。要维持现有召回范围，必须显式 `indexThinking: false`、`indexToolResults: true`，并按需调整 `defaultFields`；要维持“首查才建索引”，还要把 `warmup` 改回 false。这是配置与隐私决策，不是零成本替换。
- `事实` 新服务是 Host 信任能力，没有内建调用方授权；API/模型工具必须自己用查询过滤与结果检查落实 principal、workspace、archive 可见性（`vendor/dsh/packages/session-search/session-search/README.md:85`）。本仓必须保留 `allowedForCaller` 与污点传播（`session-recall-tool.ts:347-363,427-432,487-491`）。
- `事实` 本仓只有 `session_recall` 调用 `sessionQuery.searchSessions`（`session-recall-tool.ts:363`）；其余 `sessionQuery` 用法是 `observeSession` 等精确读取（`routes/brain-routes.ts:724-730`）。若迁移，可把 `session-query-sqlite` 从 `openAt: first-search` 改回 `never`（现覆盖见 `patches/cabinet-core.patch.yml:293-298`），避免两份索引并存；但新索引会替代旧索引，净索引数不一定减少。
- `事实` 约 150 行 fallback 可以删，但 `core/brain/recall.ts` 的 CJK tokenizer 仍被知识索引与 growth 使用（`packages/dsh-smart-assistant/src/core/knowledge/index-engine.ts:21`；`src/core/growth/sleep.ts:20`），不能一起删。新增的是 header map、allowlist、分类/污点适配、索引配置与测试。`推断` **净代码收益大概率不是正数；真正的收益只能是召回质量。**
- `推断` 因此它不应再被当作“轻量化最大潜在删码项”；那是上一版研究自己的误读。它是“产品/安全题”，不是“减重顺手题”。

### 4.3 产品契合：唯一值得验证的产品级候选

- `事实` 目标用户是中文管理者（`docs/contracts/product.md:5`；`README.md:59`）；跨会话召回是产品 P1 的明确能力，要求污点隔离、外源包裹、事项/专席/归档语义富化（`docs/contracts/product.md:20`）。
- `事实` 当前中文召回依赖有界 fallback：最多扫描 48 个候选会话、8 秒预算；候选被截断时只记 warning（`session-recall-tool.ts:55-56,170-174`）。`推断` 会话数增长后，旧的中文命中可能落在窗口外。
- `推断` 新引擎对会话建 CJK 索引（按新到旧逐步覆盖），可能改善“中文、较早、非最近”的召回；这是直接作用在管理者核心能力上的改进，也是 0.4 里唯一具备这种产品相关性的原语。`auxiliary-model` 不改善召回，`progress-updates` 不改善状态，`code.viewer` 不改善核验，Team/Workspace 不进入默认产品。
- `推断` 但它不是“必须现在做”：当前 fallback 已在工作，且产品已有“默认不建额外敏感副本”的明确选择。若没有真实召回失败证据，启用新索引只是增加磁盘、CPU、隐私与维护成本。
- **判定：唯一值得进一步验证的产品级候选；验证前继续默认关闭，不立即实现。** 它不是 P0 实施项，而是 P1 验证项；优先级应从上一版的 P2 上升到“验证队列第一”，但不是“默认启用”。

**最小验证条件（满足才继续，不满足即停止）：**

1. `事实` 先量测现状缺口：用真实中文查询集对比当前 `session_recall` 的命中/漏检/截断，而不是只用合成查询。没有可重复的缺口，结论就是维持现状。
2. `事实` 产品 owner 明确接受“为召回启用一份本地派生索引”，并重开 D2；接受显式配置（`indexThinking: false`、`indexToolResults: true`、`warmup: false`）以及旧 FTS 退役。若不接受，停止。
3. `事实` 安全等价：header map + allowlist 失败关闭，保留密级/污点/归档过滤与污点传播，不引入绕过调用方授权的路径；用现有安全用例与新增中文用例验证。做不到，停止。
4. `事实` 单索引：确认没有第二消费者后，把旧 `session-query-sqlite` 的 `openAt` 改回 `never`，避免两份敏感副本。做不到，停止。
5. `事实` 产品收益：在同一查询集上，召回质量显著优于现状，且不新增默认 UI/审批负担；否则不采用。

## 五、其他 0.4 扩展面：产品用户、框架作者、开发工具要分开

| 0.4 面 | 它是什么（事实） | 对默认产品的意义（推断） | 归类 |
|---|---|---|---|
| `progress-updates` | 只注册 `behavior:progress-updates` 提示词段，让模型说 1–2 句进度；无工具、无状态（`vendor/dsh/packages/context/progress-updates/README.md:26-36`；`src/index.ts` 的 `apply`）。未挂入 Cabinet 预设，默认边界列为第二波（`2027-01-01-cabinet-040-default-boundaries.md:35`）。 | 只能让长例程“说人话”；不是状态/重试/回滚。可能与 L0 的 250 字上限与反问卷纪律冲突（`docs/contracts/agent-behavior.md:12,18-22`），需实测 token 与噪音。 | 伴生/power-user 的长例程 UX 增强；不进默认 |
| plugin-manager 新座 | `plugins.bundle.settings`、`plugins.section.detail` 等（`vendor/dsh/packages/client/ui-plugin-manager/src/client/slot-contract.ts:304,339`；`README.md:104`）。 | 默认 `ui-plugin-manager` 关闭（`docs/contracts/product.md:59`）；动作还要 `danger-full-access`/审批（`AGENTS.md:42`；`docs/architecture.md:74`），不是无人值守安装通道。 | 开发/power-user 工具；不进默认 |
| `input-trigger` / `client-commands` | 0.4 主要是把服务拆包；语义 0.3 已有，新增 `refreshAfter` 等小 API（`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.2/input-trigger/guide.md:8-16`；`client-commands/guide.md:8-14`）。本仓已用 `commandUi` 做 `/ask`、`/routine`（`packages/dsh-smart-assistant/src/client/conversation/composer-controls.tsx:3,360,397-402`）。 | 人工入口，不是后台循环；没有 0.4 新杠杆。 | 框架/伴生；不进默认 |
| `code.viewer` | 只读 CodeMirror 工厂：行号、搜索、复制、diff、增量追加（`vendor/dsh/packages/client/ui-code-viewer/README.md:12,28-30`）。 | 适合纯代码文件预览；本仓 `SourceLinkedReader` 需要逐行高亮/双栏/核验语义（`packages/dsh-smart-assistant/src/client/reader/source-linked-reader.tsx:1-31`），不能直接替换（推断）。 | 伴生/开发；不进默认阅读器 |
| `session-environment` / Workspace 新 UI | 记录 Session 环境、把附加目录加入 `workspace-write` 写根并列入模型上下文（`vendor/dsh/packages/session/session-environment/README.md:12`）。 | 本仓 D3 已关闭；多文件夹自动写根绕过逐席授权，必须先固化 Workspace ID、设计逐席 `authorizedDirs` 与 external 读写策略（`docs/contracts/product.md:86`；`2027-01-01-cabinet-040-default-boundaries.md:18`）。 | power-user/高级配置；不进默认 |
| `team` | 持久共享任务板 + compare-and-set 任务所有权；不创建隔离目录、不跨进程协调、不自动释放 owner（`vendor/dsh/packages/team/agent-team/README.md:12,38`）。 | 不是调度器/审批器；默认隐藏（`docs/contracts/product.md:84`），且与“事项 + 隔离子代理”心智冲突。0.4 还让菜单选择保存为新根会话默认（`upgrade-guide/v0.4.0-alpha.2/team-menu-default/guide.md:12`），更不应默认开。 | power-user/实验；不进默认 |
| Typert / api-extractor | 构建期类型分析与 Typert 产物；生成只在 build time，不在 live session（`vendor/dsh/packages/typert/generator/README.md:12`）；api-extractor 不注册 Cordis 插件（`vendor/dsh/packages/typert/api-extractor/README.md:28`）。 | 给 DSH 包/仓库维护者；本仓 client 是手写 type-only 镜像，替换要先改依赖面（`notes/implemented/architecture/2026-12-08-client-contract-mirror-boundary.md:13-18`）。 | 框架工具链；与默认产品无关 |
| `auxiliary-model` | 任务模型路由槽（见第三节）。 | 框架作者可用于自己的伴生任务；默认产品没有任务级模型控制需求。 | 框架/ power-user；不进默认 |
| `session-search` | 新检索服务与可配 SQLite 索引（见第四节）。 | 唯一产品级候选，但需先量测中文召回缺口；默认关闭。 | 产品级验证候选（条件性） |
| `session-log-deepseek` / 产品遥测 / CUA | 隐私红线与已否决路线（`docs/contracts/product.md:81-83,88-89,103,111`）。 | 不是“可借力”，默认必须继续关闭。 | 不借 |

`推断` 一句话区分：**产品用户**要的是安静的行动看板、可信的记忆/核验、少而准的审批；**应用框架作者**可以在自己的伴生插件里用任务槽、插件设置座、代码查看器、输入触发器；**开发/维护者**才用插件管理、Workspace 编辑、Typert、Team、session-environment。把三者混在一起，就会把“框架能力”误当“产品功能”。

## 六、滚动迭代：缺的不是更多功能，是更准的输入与验证

- `事实` DREAM 依赖 DSH 的 LLM/主路由、agent、文件系统与自身 JSON 状态；它自己拥有 lease、stage、校验、staging、回滚（`dream-coordinator.ts:3-10,654-663,699-750`）。本复核未发现 0.4 有跨会话维护循环的替代物。
- `事实` growth 的睡眠综合是确定性分析，不调用模型（`packages/dsh-smart-assistant/src/core/growth/sleep.ts:301`）；提案状态、lint、遥测、确认/撤回/回滚仍在协调器（`growth-coordinator.ts:1-14`）。`auxiliary-model` 对它没有直接作用。
- `事实` routine 已投影到原生 `ctx.schedule`，但 `routines.json`、cron 规范化、单飞、回滚、inbox 触发、run 跟踪仍由本仓负责（`routine-coordinator.ts:1-5`）。
- `事实` dispatch 已用原生 subagent spawn，但 `dispatches.json`、审批/提问、防抖合并、防自激、污点传播、结算仍由本仓负责（`dispatch-coordinator.ts:1-5`）。
- `事实` 0.4 没有新增/替代本仓状态机的跨会话协调原语；但 DSH 并非没有状态存储：`dsh-storage` 提供 host-side 的 `ctx.storageDomain`，可持久化非会话应用数据且不进入会话历史（`vendor/dsh/packages/storage/storage/README.md:12,28`）。本仓当前仍用自己的 JSON 状态与 CAS/回滚/审计；`appendPluginRecord` 只对 experimental 包开放（`vendor/dsh/packages/core/session-store/README.md:138-140`），不能当通用替代。
- `事实` 前一版说“0.4 没有提供跨会话的应用状态存储”不准确（`_backlog/research/270101-dsh-040-lightening-leverage/270101-dsh-040-extension-and-iteration.md:123`）；准确说法是：0.4 没有新增替代本仓状态机的协调层，DSH 既有 storage 是通用持久化底座，不是 DREAM/growth/routine/dispatch 的策略与事务替代。
- `事实` 验收门仍是本仓的 `checks/eval`（`checks/eval/README.md:1-10`）；在已核的 0.4 包面中，本复核未发现跨会话“自我改进”验收服务。DSH 提供零件，不提供适应度函数。
- `推断` 在上述五个维度里，0.4 对现有循环最相关的新零件是三类：`session-search` 的检索（若产品验证通过）、`auxiliary-model` 的模型路由（power-user 可选）、`progress-updates` 的进度叙述（仅提示词）。它们分别改善“找得到”“选哪个模型”“说得清楚”，但都不改善“候选是否正确、审批是否值得、交付是否可信”。
- `事实` 0.4 还有 `AgentHandle`、`JobRegistry.detach`、subagent fork 等所有权/清理/分支零件：`ctx.agents.create()` 返回可精确 `dispose()` 的 handle（`vendor/dsh/packages/core/agent/README.md:32,142`）；`JobRegistry.detach` 把前台 job 转后台（`vendor/dsh/packages/jobs/jobs/README.md:90`）；fork 继承到调用时的历史且不能随意换 preset，换 preset 要用 spawn（`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.2/subagent-fork-step/guide.md:12-19`）。本仓当前没有 job 生产者，dispatch 已用 spawn；这些零件不改变四个循环的策略与验收。
- `推断` 对这个产品，答案是后者：需要**更少而更准的输入、审批与验证**，不是更多功能。管理者的信任来自“记忆不乱、召回有据、数字可复算、审批不打扰”；更多模型选择/索引/任务板会增加认知与信任面，未必增加价值。0.4 的采用策略应服务于这条主线，而不是反过来让产品去适配 0.4 的新原语。

## 七、修正版优先级

### (a) 现在不做 / 守住边界

- 守住 D1–D3：标题 `primary`、`session-search-sqlite` 默认关闭、`session-environment` 关闭；共享辅助模型区与任务级模型设置继续只对 power-user 开放（`docs/contracts/product.md:101-104`；`2027-01-01-cabinet-040-default-boundaries.md:13-18`）。
- 不把 `auxiliary-model` 接入 DREAM/记忆巩固；不新增任务槽、偏好行或任务设置页。
- 不把 `progress-updates` 挂进默认预设；不启用 Team、插件管理、Workspace 编辑、多文件夹；不把 Typert、`code.viewer` 默认化。
- 不新建索引、不改 `session-search-sqlite` 的默认关闭状态；本轮不建卡、不改源码、不改配置。

### (b) 只有满足具体产品条件才验证的候选

- **session-search 作为 `session_recall` 引擎（验证队列第一）**：只有满足第四节五项最小验证条件才继续；否则维持现状。即使验证通过，也应作为独立的产品/安全项目，而不是“借 0.4 减重”的顺手项。
- **auxiliary-model 作为 power-user 任务模型控制**：只有当产品明确要开放“任务级模型选择”时才验证；默认必须 `primary`，必须显式 opt-in、外送说明与审计；现在不是产品需求。
- **progress-updates**：只有出现专门的“长例程/维护会话”预设时才验证；要量 token 与噪音，不得替代状态机。
- **code.viewer**：只有新增“纯代码文件预览”表面时才考虑；不得替换带逐行核验语义的阅读器。
- **session-environment/Workspace 编辑**：只有先固化 Workspace ID、完成逐席 `authorizedDirs` 与 external 读写策略后才评估；当前不满足。
- **plugin-manager 新座 / Team / Typert**：只有在伴生插件开发工具或专门高级 profile 中验证；不进默认产品。

### (c) 长期框架原则

- 产品优先：默认 Cabinet 的安静、隐私、审批与低技术接触面是硬约束，不是“以后再补”的优化。
- 通用机制用 DSH 原生接口，领域政策/状态留 core；但“通用机制”只有在能删现有代码或改善可验证产品结果时才借，不能因为“上游有”就接。
- 不造第二套通用底座；不在默认产品里暴露 DSH 的开发面；不把“更多配置”当成“更强能力”。
- 每个新增原语都要有产品 owner、默认边界与验收指标；没有验收指标的接入，是框架扩张，不是产品迭代。

### (d) 明确撤回 / 不借

- **撤回**：`auxiliary-model` 作为 P0 的排名，以及“能减少模型路由/未来设置 UI 胶水、是最直接减薄点”的收益表述（对应上一版汇总/HTML 的 P0；v2 已改写并撤回该排序）。保留其技术事实与“默认必须 primary”的约束。
- **撤回**：把 `session-search` 当“可删约 150 行 CJK fallback”的轻量化候选；它是换引擎，净代码收益不成立，唯一价值是召回质量（对应上一版汇总/HTML 的“删 150 行”表述；v2 已改写）。
- **不借**：把 `progress-updates` 当状态机；把 Team 当调度/审批；把插件管理当无人值守安装器；把 Workspace 多文件夹当默认写根；把 Typert 当客户端契约捷径；把 session-log/产品遥测/CUA 当可借力。
- **不采用**：任何会默认新增敏感副本、默认改变提供方/计费、默认新增开发者 UI、默认增加审批噪音的 0.4 能力。

**如果只能选一个：** 选 **session-search 的中文召回验证**，而不是 `auxiliary-model`；但第一步是量测现状缺口，不是接引擎。若量测不成立，答案就是继续维持现状，不接任何 0.4 原语。**本轮不建议任何代码动作。**
