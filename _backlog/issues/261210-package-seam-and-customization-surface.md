---
status: 待落地
opened: 2026-12-10
---

# 收口：packages/ 单包合并 + 定制显性化补强（方案乙）

> 立卡：2026-12-10 ｜ 状态：待落地 ｜ 毕业：做现在 ｜ 去向：implemented ｜ 可关闭：否 ｜ 审查：agent — 独立质量评审（findings 见 `## 评审记录`，已修订）；待维护者独立 Review Agent 评估

**问题与期望结果：** 双包物理接缝是假想接缝（唯一运行时消费者），「极薄/千行级/不认识 DSH」叙述过时，代码导航重、声明面无机器可读 schema。期望：收敛为单包 + 目录接缝（保留真且深的 core 模块接口），定制面对 AI Coding Agent 显性、少触面、机器可读，且重构以金样零 diff 兜底回归。

**当前情况：** 研究已定性（[研究题](../research/261210-customization-and-package-seam/README.md)，四材料）。维护者拍板方向 = 方案乙，并把原生条件项判断委托 Owner。七域 4 部分等价 / 3 已证缺口，「自研过多」不成立；合并几乎不损失机械保证（审计估计约 10–15 文件、**实测 blast radius 约 30+**，见 `## 执行判断`；+ 1 条新目录门禁），alias 解析的测试零改、8 个相对导入测试需有界改写。**研究/推敲阶段变动只住 `_backlog`**；活仓库资产（技能/规则6/schema/单包合并）均待实施期生产，草稿已备。

**未决问题：** 无方向性未决；执行期风险住 `## 切片台账` 与 `## 仍未取`。

**下一步：** S0 基线已绿；agent 独立质量评审已完成并修订（见 `## 评审记录`）；S1 合并已精确到文件（首步变体 spike）、S2 资产草稿已备（均住 backlog）。**实施前静候维护者安排的独立 Review Agent 评估**（见 `## 评审交接`），据意见再修订后专注执行生产；每片跑满台阶 + 金样零 diff 落提交锚点。

## 执行判断（Owner，2026-12-10）

- **S0 基线全绿**：`pnpm typecheck && pnpm build && pnpm test && pnpm verify` → 625 测试 / 74 文件 + 17 门禁全过。表征网（台阶5金样 + 台阶4 composition + 23 负控探针）已确立且绿，结构重构的零 diff 判据有基准。
- **合并 blast radius 实测约 30+ 文件**（大于审计估计的 10–15）：门禁 6a/7b/12/01 + `verify/run.ts` coreDir 与收集器路径表达式 + 路径键控指纹基线（`unknown-casts.baseline.json` / `deprecated-suppressions.baseline.json`）+ 负控夹具（`v2-gates.test.ts` / `probe-gates.ts` / `install-hooks` / `test-runner`）+ ~8 个相对导入测试 + 根 `tsconfig.base.json` / `tsconfig.test.json` + `gen-paths` / `release-smoke` / `export-dist` / `notes.ts` packageRoots。
- **执行变体未定（H1，S1 首步必须解决）**：审计 §④ 删除测试按「host 改相对导入」推导；「保留 `cabinet-core` 内部别名重指 `src/core/`」变体可令 host/client 29 处导入零改，但其 tsdown/dts 别名解析、Gate 12 lib 扫描语义（src 说明符仍在）、barrel 深插封锁面（exports 映射消失后别名子路径深插可能重新可解析）**均未验证**。**S1 第一步 = 变体 spike**：实测别名变体构建/dts 解析与 Gate 12 语义、重推 §④ 后选定；若选相对导入变体则把 29 处导入改写计入 blast radius。barrel 新门禁负例须**同时覆盖相对深插与别名子路径深插**。
- **判断**：此规模的结构合并应在专注上下文里专项执行，不在漫长研究会话尾部仓促收尾（原则③：拒「随便重构」）。显性化首片（定制技能 + 规则6豁免）草稿已备于 [backlog 材料](../research/261210-customization-and-package-seam/261210-explicitness-assets-draft.md)，按维护者指示研究阶段不落地活仓库，留待实施期生产；合并备妥待执行。

## 外部结果三要素

- **触发：** 维护者拍板方案乙（2026-12-10），委托 Owner 裁决原生条件项。
- **用户得到：** 单包 `dsh-smart-assistant`（`src/core/` 目录接缝守纯核）+ 机器可读定制 schema + 一跳定制技能 + 现态化文档；定制触面不增、代码导航变简单；行为与持久态合同零变化。
- **完成条件：** 全量 `pnpm check` + 发包地板绿；台阶 5 金样逐字节零 diff；负控仍红；新 implemented note 取代 V2 双包 aspect 并互链；卡归档。

## Owner 裁决（原生条件项，价值尺子：长期对 + 显性化）

- **settings volatile（activePack 进原生 Settings）：不采纳（纯产品裁决）。** 理由收敛为「单一定制入口」产品取舍：定制面收敛到 pack + schema + 技能 + 幕僚面板一条显性主线，不再开第二条配置通道。**更正先前不实前提（M3）**：原生 Settings 并未整体隐藏（product.md 台账：`selectedDefault`/`locale`/`transcriptView` 用户仍可改，被禁的只是开发者 Tab/行），故不是「重开一扇关着的门」；volatile 亦是 `configEditor.edit` 机器可编辑通道，其 AI-Agent 显性化价值与桌面 UI 曝光可分离。已考虑并否决「volatile + `settings.configure({auto})` 关自动页」替代形态——仍引入第二配置心智，与单一入口取舍冲突。activePack 选择在幕僚面板显性化。
- **team / workflow / Creator：不采纳。** 与「物理隔离席位 + 声明式 pack」主线竞争的编排/自助定制面；0.2.2 笔记禁用 ui-agent-team 同理。守单一显性主线，具体需求出现再另立卡。
- **fs-observation-policy / compaction-image-offload：延后独立卡。** 方向对齐但改模型可见行为，不属结构-only 金样零 diff 合并批次，避免污染回归判据。

## 已知与未决

- 历史 ADR 与否决边界核对：已查 `docs/architecture.md` 直链 notes 与 `notes/rejected/`（V1 外置服务/工单/自绘外壳；第三方重包拼装）+ `triggers.md`。本卡不复活任何 rejected 路线；合并取代的是 V2 切代 note 的「双包物理分层」aspect（动机「IM/控制面复用」实证未兑现），落地后新 note 互链、就地更新 V2 note 事实。
- 显性蓝图笔记已否决「每席动态生成 preset」——本卡不触碰三档静态 preset 与物理隔离。

## 方案与取舍

三档候选详证见 [综合材料](../research/261210-customization-and-package-seam/261210-synthesis-and-options.md)。选定**乙**：甲显性化补强 + 单包合并（目录接缝替代包接缝）。丙镜像净化（host 算法入核）延后按需逐片，不与本卡同批。

## 切片台账

| 片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| S0 | 环境就绪 + 基线绿（typecheck/build + 台阶5金样 + composition + release-smoke/built-esm 基线） | 已完成 | 625 测试/74 文件 + 17 门禁全绿（2026-12-10） |
| S1 | 单包合并：**首步变体 spike**（别名 vs 相对导入，见执行判断 H1）→ `cabinet-core`→`src/core/` + Gate 01 目录化（coreDir 与收集器表达式一并改）+ 新增 barrel 目录守卫（负例覆盖相对/别名子路径深插）+ 退役 Gate 12 空转条款/tsdown 内联/版本锁步/workspace 簿记（实测约 30+ 文件，含门禁/负控/指纹基线） | 待执行 | 金样逐字节零 diff + 负控仍红 + 棘轮基线纯前缀替换 + core typecheck 道存续 + release-smoke/built-esm 绿 |
| S2 | 显性化资产（**待生产**，草稿见 [材料](../research/261210-customization-and-package-seam/261210-explicitness-assets-draft.md)）：① `cabinet-customization` 一跳技能 + 规则6数据编辑豁免；② seat/pack/index JSON Schema（core 单一真源 + 同步契约测试）+ `$schema` 解析放行 | 待生产 | 落地后 tests/core + verify + 技能可加载 |
| S3 | 文档现态化：architecture/packages README/AGENTS 单包叙述 + 修漂移（`packages/README.md:37` knowledge 行、`presets.md:30` 席位私有技能 rank 400→260）+ 新 implemented note 取代 V2 双包 aspect + 互链 + Gate 16 挂链 | 待做 | verify Gate 13/16 + note 活拥有者入链 |
| S4 | 全量收口：`pnpm check` + 发包地板（pack-parity/export-dist/dist-freshness/release-smoke/install-parity）+ 卡归档 | 待做 | 全绿真跑 |

## 仍未取

- 人判断：无（方向已拍板，条件项 Owner 已裁）。
- 延后验收：丙镜像净化、fs-observation-policy / compaction-image-offload 独立卡（本卡不承载）。
- 回归硬门：S1 金样零 diff 是结构-only 的客观证明；任何金样 diff 必须人工过目并解释，不得靠放宽期望消抖。

## 验收标准

- 单包后 `src/core/` 零 `@deepseek-ai/*` 导入（目录门禁守）+ host 仅经 barrel 触达 core（新目录门禁 + 负例红测，**负例同时覆盖相对深插与别名子路径深插**）。
- **棘轮基线改写等价（M1）**：`unknown-casts.baseline.json` / `deprecated-suppressions.baseline.json` 重键证明为纯路径前缀替换（条目数与指纹多重集模前缀不变）+ 人工 diff 记录在卡。
- **core 独立 typecheck 道存续（M1）**：`tsconfig.core.json` 严格旗标逐字不变 + 根 typecheck 仍执行 core 独立程序，配 prove-it-red 负例。
- 台阶 5 金样（prompt-and-schema-snapshot 单轮五面 + scenario-transcript 四条多轮）逐字节零 diff；台阶 4 composition + release-smoke + built-esm 绿；23 条负控探针仍红。
- 持久态合同（data-model.md）重读磁盘 `Mb == 0`；三档物理隔离 / 原生 ui-sidebar / 零第三方重包不变。
- seat/pack/index.yaml 有机器可读 JSON Schema 且与 core 校验器同步契约测试；定制技能一跳可达；规则 6 数据编辑豁免明文化。
- 新 implemented note 取代 V2 双包 aspect、互链、活拥有者入链（Gate 16）；文档无漂移。

## 评审交接（给独立 Review Agent · 自包含）

> 你不需要原对话即可评审。本轮是**研究 + 推敲**，方向已拍板（方案乙），**尚未生产任何活仓库改动**（研究阶段变动只住 `_backlog`）。你的任务：批判性评审下列成果的质量与裁决，给意见。所有断言应能回溯到钉住源码或本仓文件。

**评审对象（按序读）**：
1. [研究题名页](../research/261210-customization-and-package-seam/README.md)（问题 / 结论 / 材料索引）
2. [原生能力对照](../research/261210-customization-and-package-seam/261210-dsh-native-capability-map.md)（钉住 `dsh-v0.2.2-rc.5` 逐机制 + 七域三态 + 11 断言复核）
3. [双包接缝审计](../research/261210-customization-and-package-seam/261210-two-package-seam-audit.md)（导入图 / 镜像厚度 / 第二消费者 / 删除测试 / 五任务触面）
4. [综合与方案](../research/261210-customization-and-package-seam/261210-synthesis-and-options.md)（三原则裁决 + 三档方案 + 回归账）
5. [显性化资产草稿](../research/261210-customization-and-package-seam/261210-explicitness-assets-draft.md)（S2 待生产规格）
6. 本卡（裁决 / 切片台账 / 验收标准）

**请重点攻击的裁决**：
- **「自研过多不成立」**：七域 4 部分等价 / 3 已证缺口（knowledge/growth/brain）是否经得起钉住源码复核？有无被忽略的原生等价物？抽查原材料 §1.13 / §5 的行号引用。
- **「包级接缝是假想接缝、应合并」**：唯一运行时消费者 + 第二消费者零代码（审计 §③）是否属实？合并实测 blast radius 约 30+（本卡执行判断）是否被低估/高估？「保留 core 模块接缝为目录接缝」是否真能保住纯核可测性与 barrel 纪律？
- **Owner 条件项裁决**（本卡 `## Owner 裁决`）：settings volatile / team / workflow / Creator 全不采纳——理由（守单一显性主线、零混淆 UX）是否成立？有无短视或过度保守？
- **回归安全策略**（综合材料 §四）：结构-only 合并以「台阶5金样零 diff + 负控仍红」为验收，是否足以兜住？有无金样覆盖不到的行为面？
- **定制显性化判断**：审计 §⑤ 称五任务已 100% 声明式、2 跳入口——是否高估？真缺口（代码导航 / 无 schema / 规则6歧义）定位是否准？

**硬约束（评审须守）**：`vendor/dsh` 绝对只读（最高宪章）；三档物理隔离 / 原生 ui-sidebar / 零第三方重包不可破；不复活 `notes/rejected/` 路线（V1 外置服务/工单/自绘外壳、第三方重包拼装、每席动态 preset）；研究阶段不落地活仓库。

**复核手段**：`pnpm verify`（17 门禁，基线已绿）；`pnpm test`（625 测试基线绿）；钉住源码定向 read/grep（不通读子模块树）；`git grep` 排除 runtime/lib。基线证据：2026-12-10 `typecheck+build+test+verify` 全绿（625/74 + 17）。

**评审产出**：意见写回本卡 `## 评审记录`（按角色/维度小节），K 表「现状」列随结论翻 `已证/证伪/维持`；据意见修订综合材料/卡后再进入生产。评审不承载实施。

## 评审记录

### agent 独立质量评审（quality-review subagent，2026-12-10）

方式：只读，通读六对象 + 治理规则，定向抽查 ~65 条引用（13 vendor 机制行号 + ~50 本仓行号/符号 + 全部体量 wc -l + grep 复跑）。**引用零错引、零行号漂移**；证据基础与方向裁决成立。总体裁决：需修订（有界修订后可 handed-off），修订面全在 `_backlog`。findings 与修订：

| 编号 | 严重度 | 问题 | 修订 |
|---|---|---|---|
| H1 | 高 | 执行变体矛盾（卡选别名 vs 审计按相对导入推导） | 执行判断显式两变体 + S1 首步变体 spike + barrel 负例覆盖两形 |
| M1 | 中 | 验收漏棘轮基线改写等价 + core typecheck 道存续 | 验收标准补两条 |
| M2 | 中 | 「零改测试文件」过度断言 | 综合/审计/卡改「alias 解析零改、8 相对导入测试需改写」 |
| M3 | 中 | settings volatile 否决前提不实 | Owner 裁决改纯产品取舍 + 更正前提 |
| M4 | 中 | 题名页产出的卡记 pending | 题名页/索引更新为已拍板 |
| M5 | 中 | 评审交接指向不存在的评审记录/K表 | 本节 + K表已建 |
| M6 | 中 | 规则6豁免把散文（SOUL/MEMORY/SKILL）一并豁免 | 草稿豁免收窄 + 散文即行为 |
| L1–L9 | 低 | 数字/标签/字段/措辞精度 | 逐条修（见各材料） |

### K 表（关键断言 × 现状）

| 断言 | 现状 |
|---|---|
| 七域 4 部分等价 / 3 已证缺口，自研过多不成立 | 已证（~65 引用抽查零错引） |
| 包级假想接缝（唯一运行时消费者）应合并、模块级真接缝保留 | 已证 |
| 五任务 100% 声明式、2 跳入口 | 已证 |
| 合并 blast radius 约 30+ | 已证（实测；审计 10–15 估计已取代） |
| 别名变体 host/client 零改 + 构建解析 | 待证（S1 变体 spike） |
| 金样零 diff + 负控仍红兜住合并 | 维持（补 M1 两机械面后完整） |
| settings volatile / team / workflow / Creator 不采纳 | 维持（M3 前提更正后纯产品裁决） |

> 维护者安排的独立 Review Agent 意见续写本节下方。

## 关闭条件

全量 check + 发包地板真跑绿；金样零 diff + 负控红已记；implemented note 与去向载体成立；审查（agent 语义自审 + 用户业务验收）记录齐全；`可关闭：是` 与归档同变更。
