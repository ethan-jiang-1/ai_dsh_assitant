---
topic: DSH 0.4 借力采用策略：按本仓产品性质复核后的结论
intent: 在撤回 auxiliary-model P0 后，给出与高管桌面幕僚产品一致的可靠优先级：先守住默认、唯一中文召回验证候选、长期 native-first
---

# DSH 0.4 借力：按产品性质复核后的结论（修正版）

> 基线：`vendor/dsh` = `dsh-v0.4.0-rc.2`，本仓 `0.6.0`。本稿替代上一版汇总；前一版把 `auxiliary-model` 接 DREAM 排 P0，已由[产品性质红队复核](270101-dsh-040-product-fit-review.md)撤回。本轮仍只做研究，未改源码、未建卡。

## 一、修正后的结论

1. **现在最可靠的做法是：先不动，守住默认。** 这一轮不建议改代码、改默认、加任务槽、加索引或建卡。0.4 没有出现一项应当直接进入默认产品的功能；本仓默认的安静、隐私优先、行动看板中心与 D1–D3 边界应继续。
2. **`auxiliary-model` 从 P0 撤回。** 它不减少 DREAM 的三级主路由链或任何状态机；最多替换约 7 行最低推理配置，却要新增任务声明、偏好行、配置与依赖。它的任务设置页位于默认关闭的插件管理器内；默认 `primary` 时普通用户感觉不到变化，开放其他提供方只新增“把记忆送去别处”的信任面。**它是“框架/power-user 的新配置面”，不是产品减薄。**
3. **唯一值得作为产品级验证候选的是 `session_recall` 的中文召回。** 目标用户是中文管理者，跨会话召回是产品 P1 的明确能力；当前实现为中文维护了一段有界 CJK fallback（最多 48 个候选会话 / 8 秒）。0.4 的 `session-search` 有 trigram + CJK bigram 与高亮，但它**不是直接替换**，也**不是净减代码**：命中缺 `header`，需要 header map + allowlist + 原分类/污点/归档适配；要重开 D2、配置索引字段（`indexThinking`/`indexToolResults`/`warmup`）、处置旧 FTS 与测试。它的价值只在召回质量。**先量测现有真实中文查询的缺口；没有可重复缺口就维持现状。**
4. **滚动迭代：DSH 给零件，不给循环。** `session-search` 是检索；`auxiliary-model` 是任务模型选择；`progress-updates` 是提示词；subagent fork 是上下文分支；`AgentHandle`/`JobRegistry.detach` 是所有权与后台可见性。它们不定义何时迭代、谁批准、状态存哪、如何回滚、如何验收。DREAM、growth、routine、dispatch 与 `checks/eval` 仍是本仓的应用层；产品循环的瓶颈是更准的输入、更少而准的审批、更可信的核验，不是更多功能。
5. **后续扩展的长期原则：产品用户、框架作者、开发/维护者分开。** 产品用户要安静、可信的记忆/核验与少审批；框架作者可以在伴生插件里用任务槽、插件设置座、`code.viewer`、输入触发器；开发/维护者才用插件管理、Workspace、Typert、Team。新产品通用机制优先用 DSH 原生 seam，**只有能删现有代码或改善可验证产品结果时才借**；不能因为“上游有”就接。领域政策/状态留 core，不做大迁移。

## 二、为什么先说产品性质

产品合同把本仓定义为“面向企业管理者与独立高管的桌面个人代理与隔离幕僚团”（`docs/contracts/product.md:5`），P0 静默运行、P1 行动看板、P2 隔离子代理、P3 核验与单点记忆（`:7-33`）。默认产品主动隐藏编程 preset、插件管理、终端/轨迹、权限切换、子智能体模型设置、Team、`session-environment`、`session-search-sqlite`。共享辅助模型区与任务级模型控制只留给 power-user（`notes/implemented/architecture/2027-01-01-cabinet-040-default-boundaries.md:13-18`；`docs/contracts/product.md:101-104`）。这是产品选择，不是“以后再补”的优化。

本仓确有一个应用框架面：L0–L4 定制阶梯（`docs/guides/companion-extension-cookbook.md:9-13`）。但其中 L2 面向开发者/高级用户，L3 是外部 MCP 与伴生插件；它是**扩展阶梯**，不是让默认产品暴露全部 DSH 开发面的理由。把“框架作者能用的能力”当成“产品用户需要的功能”，正是上一版推荐失真的根源。

因此，0.4 原语进入默认产品前至少要过四关：默认安静/隐私/审批/低技术接触面不变；只在 host 适配层接入；能删现有代码或改善可验证的产品结果；不新增默认可见的配置/UI/信任面。只满足“上游有、技术可控”的，不构成产品优先级。

## 三、0.4 实际给与不能给

| 事实 | 含义 |
|---|---|
| 真正新增的运行时原语只有 `auxiliary-model`、`session-search` + `session-search-sqlite`、`session-environment`、`progress-updates` | 其余多数“新包名”是拆分/抽取；`typert-generator` 在 0.3 已有；`MarkdownText`/`openFile`/`omitHtml`/CJK 标点等也早已存在。 |
| 已借到的原生底座：`ctx.schedule`、skill provider/invalidate、`fs-sandbox`、`present`、`sessionQuery`、`tools.restrict`、`commandUi`/`commands`、客户端槽位 | 本仓并不缺通用底座；剩下的重量主要是自己的政策、状态、安全与核验。没有完整自研域可以整体退回。 |
| `session-environment` 已被 D3 关闭；Team、插件管理、Workspace 编辑、`code.viewer` 默认阅读器、Typert 等不在默认产品 | 这些是框架/高级/开发面。不应以它们为理由改默认产品。 |
| 真正与产品核心相接的是历史召回的中文质量 | 这是 0.4 唯一可能直接改善管理者体验的原语；但它属于产品/安全验证题，不是“减重”题。 |

## 四、修正后的优先级

| 优先级 | 事项 | 判定 | 下一步（研究建议） |
|---|---|---|---|
| **现在（第一优先）** | 守住 D1–D3 与默认产品边界 | **不接 0.4 新功能；本轮零代码动作** | 不改源码/默认/配置，不建卡；把研究留存。等真实用户需求出现，一次只验证一件事。 |
| **唯一产品级验证候选** | `session_recall` 的中文召回 | **验证队列第一，但不是实施项；净代码收益不成立** | 先量测现有中文查询的漏检/截断；有可重复缺口，才评估 `session-search` 的安全适配、D2 重开与索引成本。 |
| **长期原则** | 产品 / 框架作者 / 开发者分开；新代码 native-first | **零迁移的纪律，不产生本轮产品结果** | 新增 DSH settings 页可用 `SettingsForm`，无 citation 的新 Markdown 面可用 `MarkdownText`，全文件代码阅读可用 `code.viewer`，后台任务模型可选 `auxiliary-model`；**仅限未来新面与伴生/power-user**。 |
| **撤回 / 不推荐** | `auxiliary-model` 接 DREAM；`session-search` 当净删 150 行的替换；`MarkdownSafe`/`CodePre` 重写；Typert 重写路由；Workspace 多文件夹；Team；`progress-updates` 默认；`sessionPanelActivities`/plugin-manager 默认；`JobRegistry.detach`/`AgentHandle` 接入 | **现在不借** | 这些或新增配置/敏感面，或与产品隔离模型冲突，或只属于框架/开发工具；理由见下与各材料。 |

## 五、`auxiliary-model` 为什么撤回

- 新服务 `AuxiliaryModel.bindSlot(ctx, task)` 的 `bundle` 页要求任务自己的 `auxiliary-model-<task>` 偏好行；`builtin` 只是内置隐藏页。`resolve(primary)` 的职责是选 route/effort，**不会替调用方找 primary**；DREAM 仍要用自己的三级主路由链提供 primary（`src/host/dream-coordinator.ts:1173-1216`）。
- DREAM 的 lease、staging、校验、回滚、确认与低推理策略不会消失；单会话记忆巩固同样要继续用当前 agent 的 live model。**真正可能替换的只有 `planDreamConsolidation` 里约 7 行最低推理配置**，其余是新增声明、resolve/configure 透传、测试与文档。
- 任务设置页位于默认关闭的 `ui-plugin-manager` 内（`ui-settings-models` 的插件模型页），本仓默认隐藏共享辅助模型区；普通用户在默认 `primary` 下什么也感觉不到。若开放 auxiliary/fixed，DREAM 的 `USER.md`/`MEMORY.md`/主理人席位记忆可能有更多外送与计费路径——D1 连标题都固定 primary，DREAM 输入更敏感。**这不是产品需要，且是新增信任面。**
- 判定：**仅新配置面，不是真实减薄；等产品明确要任务级模型选择时再谈**，届时默认仍应 `primary`，并要有显式 opt-in、外送说明与审计。

## 六、`session-search` 中文召回的条件

可行性上，`header`/`bestMatch` 缺口不是死路：可用 `sessionQuery.listSessions()` 建 header map，用 `session-search` 的 `includeSessionIds`/`origins` 等过滤器收窄，再逐条跑现有 `assessHit`/`allowedForCaller` 分类；`match.seq/snippet` 可替代 `bestMatch`，并处理标题命中的 `seq: null` 与失败关闭。**但这只是“可做适配”，不是“可直接借力”。**

代价是实打实的：重开 D2（`session-search-sqlite` 默认关闭）、决定 `indexThinking`/`indexToolResults`/`warmup`；新索引默认 thinking 入索引、tool-result 不入，若要维持现有召回范围需显式配置（thinking false、toolResults true、warmup false，或按产品决定）；旧 `session-query-sqlite` 只有 `session_recall` 使用 `searchSessions`，迁移后应改回 `openAt: never` 以避免双索引，但新索引会替代旧索引、净副本数不一定减少；新增 header map/allowlist/分类/污点适配与测试，可能抵消可删的 fallback 行数。**唯一可验证的产品收益是召回质量。**

继续验证必须同时满足五点：① 真实中文查询集能重复证明现状缺口；② 产品 owner 明确接受“为召回启用本地派生索引”并重开 D2；③ header map + allowlist 失败关闭，密级/污点/归档过滤与污点传播不丢；④ 旧 FTS 能退役，只有一份敏感索引；⑤ 同查询集召回显著优于现状。缺一即停。

## 七、对“应用层变轻”和“滚动迭代”的真正含义

- **应用层变轻不是把现有域重写掉。** `src/core` 零 `@deepseek-ai/*`；席位/蓝图包、事项/派单、记忆/DREAM、知识分级、成长、Lite-IFC、交付核验、受控文件网关是产品价值。DSH 0.4 没有等价物；不要为了“用平台”而引入第二套通用底座或大迁移。
- **0.4 给零件，不给循环。** DREAM/growth/routine/dispatch 的跨会话状态、租约、审批、原子回滚与 `checks/eval` 都还在本仓；0.4 没有新增可替代本仓状态机的跨会话协调原语。DSH 有 host-side `storageDomain` 等非会话应用存储，但本仓仍用自己的 JSON 状态与 CAS/回滚/审计；也没有自我改进评测服务。growth 的睡眠综合是确定性分析，不调用模型；`auxiliary-model` 对它也没有直接作用。
- **这个产品的迭代瓶颈不是“功能不够”。** 对管理者来说，信任来自记忆不乱、召回有据、数字可复算、审批不打扰。0.4 的采用应服务这条主线，而不是让产品去适配新原语。再多的模型选择/索引/任务板会增加认知与信任面，未必增加价值。
- **长期真正的轻盈**：新产品先问是通用机制还是领域政策；通用机制用 DSH 原生 seam，领域政策/状态留 core；但只有能删现有代码或改善可验证产品结果时才借。**不能因为“上游有”就接。**

## 八、如果只能选一个

**先不动。** 这一轮不为 0.4 新功能改产品默认。若一定要给一个验证额度，给 `session_recall` 的中文召回；第一步是量测现有缺口，不是接引擎。`auxiliary-model` 已撤回；UI 重写、Typert、Workspace 多文件夹、Team、`progress-updates` 默认启用现在都不是减薄，而是新的风险/信任面。

## 取证

- [产品性质红队复核](270101-dsh-040-product-fit-review.md)：上一版推荐的裁决、产品性质、`auxiliary-model`/`session-search` 细算与修正优先级。
- [功能增量](270101-dsh-040-feature-delta.md)：0.3 → 0.4 真新增/拆包/迁移。
- [自研重叠审计](270101-dsh-040-borrow-map.md)：逐域判定与已借底座。
- [扩展与迭代](270101-dsh-040-extension-and-iteration.md)：扩展面、滚动迭代零件、四套协调器。
- [UI 原语专项](270101-dsh-040-ui-primitive-borrow.md)：MarkdownSafe/CodePre 与原生 UI 的替换边界。
