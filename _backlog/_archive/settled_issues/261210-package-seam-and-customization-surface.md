---
status: 待落地
opened: 2026-12-10
---

# 收口：packages/ 单包合并 + 定制显性化补强（方案乙）

> 立卡：2026-12-10 ｜ 状态：已结 ｜ 毕业：做现在 ｜ 去向：implemented ｜ 可关闭：是 ｜ 审查：agent — 两轮评审（质量评审 + 维护者独立 Review Agent 批准生产，findings 全采纳）+ S1–S4 全量地板与发包地板真跑绿；另留 [BUG-615](../../bugs/BUG-615-e2e-j9-citation-highlight-flake.md)（e2e J9 抖动，未在本卡修）

**问题与期望结果：** 双包物理接缝是假想接缝（唯一运行时消费者），「极薄/千行级/不认识 DSH」叙述过时，代码导航重、声明面无机器可读 schema。期望：收敛为单包 + 目录接缝（保留真且深的 core 模块接口），定制面对 AI Coding Agent 显性、少触面、机器可读，且重构以金样零 diff 兜底回归。

**当前情况：** 研究已定性（[研究题](../research/261210-customization-and-package-seam/README.md)，四材料）。维护者拍板方向 = 方案乙，并把原生条件项判断委托 Owner。七域 4 部分等价 / 3 已证缺口，「自研过多」不成立；合并几乎不损失机械保证（审计估计约 10–15 文件、**实测 blast radius 约 30+**，见 `## 执行判断`；+ 1 条新目录门禁），alias 解析的测试零改、8 个相对导入测试需有界改写。**研究/推敲阶段变动只住 `_backlog`**；活仓库资产（技能/规则6/schema/单包合并）均待实施期生产，草稿已备。

**未决问题：** 无方向性未决；执行期风险住 `## 切片台账` 与 `## 仍未取`。

**下一步：** 两轮评审完成（agent 质量评审 + 维护者独立 Review Agent **批准方案乙进入生产**），findings 全采纳修订（见 `## 评审记录`）。**推动生产**：S1 首步变体 spike（Owner 倾向相对导入）→ 合并 → S2 资产 → S3 文档/note → S4 收口；每片跑满台阶 + 金样零 diff 落提交锚点。

## 执行判断（Owner，2026-12-10）

- **S0 基线全绿**：`pnpm typecheck && pnpm build && pnpm test && pnpm verify` → 625 测试 / 74 文件 + 17 门禁全过。表征网（台阶5金样 + 台阶4 composition + 23 负控探针）已确立且绿，结构重构的零 diff 判据有基准。
- **合并 blast radius 口径（L3'）**：**机械路径键控面约 30+ 文件**（门禁 6a/7b/12/01 + `verify/run.ts` coreDir 与收集器表达式 + 两指纹基线 + 负控夹具 + ~8 相对导入测试 + 根 tsconfig×2 + gen-paths/release-smoke/export-dist/notes packageRoots）；**含注释清扫全触面约 80+**（~52 core `@module` JSDoc + host/client import 注释，comment-only 归 S3）。
- **执行变体裁决（H1/H1'，Owner 2026-12-10）**：审计 §④ 按「host 改相对导入」推导。**Owner 倾向相对导入变体**（`from '../core'`）——① import 图诚实反映单包结构，不保留幻影包说明符 `cabinet-core`（H1'：别名魔法正是合并要退役的旧心智，反噬「一眼能懂」初衷）；② 审计 §④ 已分析此变体，无需重推。代价：host/client 29 处导入改写计入 blast radius（「29 处零改」重标为**以可读性为代价的 diff 最小化**，不取）。**S1 首步 = 变体 spike**：实测相对导入变体 tsdown/dts 构建解析与 Gate 12 语义、dts 共享程序防 OOM；spike 判据含**可读性**（import 图是否诚实）+ 机械可行性。若 spike 证相对导入构建不可行，退而用**透明目录别名**（`@core/*`→`src/core/*`，非幻影包名），绝不用 `cabinet-core` 幻影名。barrel 新门禁负例须**同时覆盖相对深插与别名子路径深插**。
- **判断**：此规模的结构合并应在专注上下文里专项执行，不在漫长研究会话尾部仓促收尾（原则③：拒「随便重构」）。显性化首片（定制技能 + 规则6豁免）草稿已备于 [backlog 材料](../research/261210-customization-and-package-seam/261210-explicitness-assets-draft.md)，按维护者指示研究阶段不落地活仓库，留待实施期生产；合并备妥待执行。

## 外部结果三要素

- **触发：** 维护者拍板方案乙（2026-12-10），委托 Owner 裁决原生条件项。
- **用户得到：** 单包 `dsh-smart-assistant`（`src/core/` 目录接缝守纯核）+ 机器可读定制 schema + 一跳定制技能 + 现态化文档；定制触面不增、**包结构导航变简单（治理入口链——合同/测试宪法/ADR——按设计不变，L1'）**；行为与持久态合同零变化。
- **完成条件：** 全量 `pnpm check` + 发包地板绿；台阶 5 金样逐字节零 diff；负控仍红；新 implemented note 取代 V2 双包 aspect 并互链；卡归档。

## Owner 裁决（原生条件项，价值尺子：长期对 + 显性化）

- **settings volatile（activePack 进原生 Settings）：不采纳（纯产品裁决）。** 理由收敛为「单一定制入口」产品取舍：定制面收敛到 pack + schema + 技能 + 幕僚面板一条显性主线，不再开第二条配置通道。**更正先前不实前提（M3）**：原生 Settings 并未整体隐藏（product.md 台账：`selectedDefault`/`locale`/`transcriptView` 用户仍可改，被禁的只是开发者 Tab/行），故不是「重开一扇关着的门」；volatile 亦是 `configEditor.edit` 机器可编辑通道，其 AI-Agent 显性化价值与桌面 UI 曝光可分离。已考虑并否决「volatile + `settings.configure({auto})` 关自动页」替代形态——仍引入第二配置心智，与单一入口取舍冲突。activePack 选择在幕僚面板显性化。**代价留痕（攻击面3）**：放弃原生 Settings 这个用户找配置 toggle 的惯例位置，pack 选择只在自定义面板——正当产品取舍（主线纯度 vs 原生惯例），新 note 显式记。
- **team / workflow / Creator：本批不引入（范畴精确化，攻击面3）。** Creator 是真第二定制范式（自助写插件），与声明式 pack 主线竞争，否决成立。workflow（脚本 fan-out）/ agent-team（单树任务板）是**模型可调用的编排能力**、非用户定制入口——本结构-only 批次不引入新模型可见编排面（避免污染零 diff + 零混淆 UX），但**作为专事内编排能力待具体需求另立卡评估**，非路线级永久否决。0.2.2 笔记禁用 ui-agent-team 同理。
- **fs-observation-policy / compaction-image-offload：延后独立卡。** 方向对齐但改模型可见行为，不属结构-only 金样零 diff 合并批次，避免污染回归判据。

## 已知与未决

- 历史 ADR 与否决边界核对：已查 `docs/architecture.md` 直链 notes 与 `notes/rejected/`（V1 外置服务/工单/自绘外壳；第三方重包拼装）+ `triggers.md`。本卡不复活任何 rejected 路线；合并取代的是 V2 切代 note 的「双包物理分层」aspect（动机「IM/控制面复用」实证未兑现），落地后新 note 互链、就地更新 V2 note 事实。
- 显性蓝图笔记已否决「每席动态生成 preset」——本卡不触碰三档静态 preset 与物理隔离。

## 方案与取舍

三档候选详证见 [综合材料](../research/261210-customization-and-package-seam/261210-synthesis-and-options.md)。选定**乙**：甲显性化补强 + 单包合并（目录接缝替代包接缝）。丙镜像净化（host 算法入核）延后按需逐片，不与本卡同批。

**合并正面论据升格（攻击面2）**：审计 §1.4 已证 core 是「零 DSH **导入**」非「零 DSH **知识**」（preset ID / 工具名表 / schedule 线格式 / session 概念烤进纯核）——包级接缝的复用期权**双重 worthless**：既无第二消费者，core 又非平台中立（第二适配器仍须满足 DSH 形状契约）。§1.4 不仅是叙述更正，更是收回包接缝成本的硬论据。

## 切片台账

| 片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| S0 | 环境就绪 + 基线绿（typecheck/build + 台阶5金样 + composition + release-smoke/built-esm 基线） | 已完成 | 625 测试/74 文件 + 17 门禁全绿（2026-12-10） |
| S1 | 单包合并：**首步变体 spike**（Owner 倾向相对导入，见执行判断 H1/H1'）→ `cabinet-core`→`src/core/` + host/client 29 处导入改相对 + Gate 01 目录化（coreDir 与收集器表达式一并改）+ 新增 barrel 目录守卫（负例覆盖相对/别名子路径深插）+ 退役 Gate 12 空转条款/tsdown 内联/版本锁步/workspace 簿记（机械面约 30+ 文件） | 已完成 | 全量地板绿 + 金样逐字节零 diff + 23 负控仍红 + M2' 负例重新证义 + M1 基线纯前缀替换 + core typecheck 道存续 + release-smoke/built-esm 绿（见 `### S1 落地证据`） |
| S2 | 显性化资产：① cabinet-customization 技能 + 规则6行为面豁免（S2a `8d9dbc2`）；② seat/pack/index JSON Schema + 同步契约测试 + $schema 剥离（S2b `d68ab81`） | 已完成 | test 632/75 绿、金样零 diff、17 门禁绿；schema-sync 6 测试；schema 进 files[] |
| S3 | 文档现态化：① S3a `b081f39` core @module 注释清扫（52 文件 60/60 对称）+ 漂移修正（`packages/README.md` knowledge 行、`presets.md` rank 400→260）+ host 注释；② S3b `1dc5403` 新 implemented note [单包目录接缝](../../notes/implemented/architecture/2026-12-10-single-package-directory-seam.md) + V2 note 互链 + architecture §五 owner 入链 | 已完成 | 632/75 + 17 门禁绿；金样零 diff；Gate 13/16 绿 |
| S4 | 全量收口：`pnpm check` + 发包地板（pack-parity/export-dist/dist-freshness/release-smoke/install-parity）+ `pnpm e2e` + 卡归档 | 已完成 | 见 `### S4 落地证据` |

### S1 落地证据（2026-12-10，结构-only · 金样零 diff）

- **全量地板真跑绿**：`pnpm typecheck`（含纯核独立程序 `tsconfig.core.json`）· `pnpm build`（双端 tsdown）· `pnpm test` **626 测试 / 74 文件**（625 基线 + 1 新 barrel 负例；checks=19 spec=52 e2e=2 live=1）· `pnpm verify` **17/17** · `pnpm lint` · `pnpm dup`（0 克隆）。
- **金样逐字节零 diff**：`DSH_SNAPSHOT=replay` 下 `prompt-and-schema-snapshot`（8）+ `scenario-transcript`（5，四条多轮世界断言「byte-identical」）共 13/13 绿；core 52 文件纯 `git mv`（0 增 0 删），host/client 仅导入说明符改相对，装配提示面不变。
- **23 负控探针仍红**：`pnpm probe:gates` 23/23 符合预期（gate-01 核心引入上游依赖探针改指 `src/core/probe-dsh-import.ts` 仍 CATCH）。
- **发包地板**：`release-smoke`（50 文件 tarball、零幻影 `cabinet-core` 说明符、handoff clean、`engines.dsh` 拒绝、headless 组合、live web ACTIVE `/api/cabinet.state ok=true seats=4`、installed lib 与 built bundle 逐字一致零 FiberState）· `built-esm.e2e`（3/3）· `pack-parity`（50 文件一致）· `bootstrap-guards-smoke` 全绿。`vendor/dsh` 只读洁净（`git status --porcelain` 空）。
- **M1 棘轮基线纯前缀替换等价**：`unknown-casts.baseline.json` 20 键 / 35 指纹，3 键纯前缀替换（`packages/cabinet-core/src/`→`packages/dsh-smart-assistant/src/core/`），remap 后 deep-equal=true、指纹多重集模前缀不变=true；`deprecated-suppressions.baseline.json` 7 键 / 12 指纹零改动（无 core 键）。
- **M1 core 独立 typecheck 道存续**：`packages/cabinet-core/tsconfig.json`→`packages/dsh-smart-assistant/tsconfig.core.json`，严格旗标逐字不变（仅 `rootDir`/`include` 随迁 `src/core`）；根 `package.json` typecheck 跑该独立程序，根 `tsconfig.json` 引用同步；Gate 6a 改要求根 typecheck 含 `tsconfig.core.json`。
- **M2' 语义变更门禁负例重新证义**（退役条款旧负例同步退役，不留空转红测）：
  - Gate 01：core 独立 manifest 四依赖段 dep-scan 退役（旧 `forbidden dependencies` 负例移除）；**import-scan 是唯一纯度守卫**，其负例保留并证红；新增 `coreBarrelAccessProblems` barrel 守卫负例（相对深插 `../core/roster/store.ts` + 别名子路径深插 `cabinet-core/roster/store` 双红，两 barrel 相对/别名/目录形皆绿）；**prove-it-red**：临时空转 barrel 守卫→负例红→恢复→绿。
  - Gate 06a：`cabinet-core` 禁入依赖 + 双包版本锁步条款退役（旧负例移除）；root-typecheck 须跑 `tsconfig.core.json` 新负例证红。
  - Gate 07b：`cabinet-core/types` 说明符白名单→目录级 type-only（触达 `src/core` 的相对/别名导入仅允 `import type`）；别名 type-only 负例仍绿。
  - Gate 12：`lib/` 零 `cabinet-core` 说明符扫描退役（空转，旧负例移除；发包自闭改由 `publishedClosureProblems`/`builtEsmExportProblems` + release-smoke/export-dist 产物扫描守）；src 越界负例保留（3 红）+ `../core/` 合并后合法绿 + vendor 依赖位置（模块说明符/调用实参）红、模型可见 prose（snapshot.ts 边界规则）绿。
- **退役包壳**：删 `packages/cabinet-core/{package.json,tsconfig.json,README.md}`；host devDeps 去 `cabinet-core:workspace:*`；`pnpm install` 重链（lockfile 移除 cabinet-core importer）；`vitest.config.ts` coverage include 重指 `src/core`。
- **死路修法（无回退）**：未触发 `git reset --hard`。唯一中途红：Gate 13 把 docs 裸反引号 `tsconfig.core.json` 当仓根路径校验报红（该文件实在包内）→ 改全路径 `packages/dsh-smart-assistant/tsconfig.core.json` 修复，非死路。
- **S3 留痕（本批不做）**：core 源文件 `@module cabinet-core/*` JSDoc + host/client import 注释清扫（comment-only ~50+）、新 implemented note 取代 V2 双包 aspect + 互链、architecture/packages README 单包叙述深化与 `presets.md` rank 漂移，仍归 S3。

### S4 落地证据（2026-12-10）

- `pnpm check` 全绿：typecheck（host/client + `tsconfig.core.json` 纯核独立程序 + tests/scripts）→ lint → dup 0 克隆 → test **632/75** → verify **17/17**。
- 发包地板：`pnpm release-smoke` passed（50 文件 tarball、零幻影说明符、live web ACTIVE `/api/cabinet.state ok=true seats=4`）· `pack-parity` 53 文件一致 · `export-dist` 重生成 → `dist-freshness` ok · `install-parity` passed（tarball 单件点灯、不写 profile 用户层）。
- 端到端：`pnpm e2e` **12/12 绿**（首跑 J9 抖动一次，复跑全绿；已按仓规立 [BUG-615](../../bugs/BUG-615-e2e-j9-citation-highlight-flake.md) 留痕，未在本卡修）。
- 结构-only 证明：core 52 文件纯 `git mv`；`DSH_SNAPSHOT=replay` 金样（单轮 8 + 多轮 5）逐字节零 diff。
- 锚点：S1 `d05e861` · S2a `8d9dbc2` · S2b `d68ab81`（+ 类型地板修复 `71338cc`）· S3a `b081f39` · S3b `1dc5403`。

## 仍未取

- 人判断：无（方向已拍板，条件项 Owner 已裁）。
- 延后验收：丙镜像净化、fs-observation-policy / compaction-image-offload 独立卡（本卡不承载）。
- 回归硬门：S1 金样零 diff 是结构-only 的客观证明；任何金样 diff 必须人工过目并解释，不得靠放宽期望消抖。

## 验收标准

- 单包后 `src/core/` 零 `@deepseek-ai/*` 导入（目录门禁守）+ host 仅经 barrel 触达 core（新目录门禁 + 负例红测，**负例同时覆盖相对深插与别名子路径深插**）。
- **棘轮基线改写等价（M1）**：`unknown-casts.baseline.json` / `deprecated-suppressions.baseline.json` 重键证明为纯路径前缀替换（条目数与指纹多重集模前缀不变）+ 人工 diff 记录在卡。
- **core 独立 typecheck 道存续（M1）**：`tsconfig.core.json` 严格旗标逐字不变 + 根 typecheck 仍执行 core 独立程序，配 prove-it-red 负例。
- **语义变更门禁负例重新证义（M2'）**：Gate 01（dep-scan 失对象）/ Gate 12（src-越界条款语义翻转）/ Gate 7b（白名单改目录级）/ 新 barrel 的负例夹具须重新论证仍测真实性质 + prove-it-red；退役条款（Gate 12 空转、Gate 01 dep-scan）旧负例同步退役或改指新性质，不留空转红测（防「红错理由」假绿）。
- **金样零 diff 约束全切片（L2'）**：任何触及 core/parser/packs 的切片（含 S2 additive `$schema` 放行）都受金样零 diff 约束或逐条解释 diff；dev 技能不进席位 preset、不改席位金样。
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
| 相对导入变体（Owner 选定 H1'）构建解析 | 待证（S1 spike）；幻影包名别名变体已否决 |
| 规则6豁免边界 = 模型可见行为面（M1'） | 已修订（snapshot.ts:49/112 坐实散文值注入） |
| 金样零 diff + 负控仍红兜住合并 | 维持（补 M1/M2' 机械面后完整） |
| settings volatile / team / workflow / Creator 不采纳 | 维持（M3 前提更正后纯产品裁决） |

### 维护者独立 Review Agent（第二轮，2026-12-10；意见原文 `/tmp/261210-package-seam-and-customization-review.md`）

方式：只读，六对象全读 + 承重事实定向独立复核（不重复引用核对）。**总体裁决：方向成立，批准方案乙进入生产**；附 4 有界修订 + 3 澄清 + 措辞精确，全部在 `_backlog`/S1 spike 判据内消化，不推翻方向。findings 全采纳：

| 编号 | 严重度 | 问题 | 采纳修订 |
|---|---|---|---|
| M1' | 中（S2前必修） | 规则6豁免按文件类型划界，漏 seat.yaml 散文值（`roleSummary`/`routing.*` 注入冻结头 `snapshot.ts:49/112`） | 豁免改按**模型可见行为面**划界，排除注入提示的散文值（草稿已修，主 agent 复核 snapshot 坐实） |
| H1' | 中（S1 spike） | 别名变体 spike 判据全机械、无可读性；幻影包名反噬「一眼能懂」 | Owner 选定**相对导入变体**；spike 补可读性判据；「29处零改」重标为可读性代价 |
| M2' | 中（S1验收） | 语义变更门禁负例可能「红错理由」= 假绿 | 验收补负例重新证义 + prove-it-red；退役条款旧负例同步退役 |
| M3' | 低-中（note留痕） | barrel enforcement 从解析层+lint 降为 lint-only | 新 note 显式记降级与残余窗口 |
| L1' | 低 | 「代码导航变简单」过度承诺 | 限定包结构层；治理宪法按设计不变 |
| L2' | 低 | S2 additive 是否受金样零 diff 约束不明 | 全切片约束澄清；dev 技能不进席位 preset |
| L3' | 低 | blast radius 漏 per-file `@module`/注释 | S3 含注释清扫；口径机械 30+ / 含注释 80+ |
| 攻击面2 | 补强 | §1.4 渗漏是合并正面论据非仅漂移 | 升格为论据（期权双重 worthless） |
| 攻击面3 | 措辞 | workflow/team 范畴滑动（能力非定制入口） | 收窄为本批不引入；能力级待需求另立卡 |
| 攻击面5 | 措辞 | 「高度显性」略慷慨 | 写触面高度声明式 / 字段机器可读待 S2 |
| 攻击面1 | 可选 | sync-dsh 重评 knowledge/growth/brain 原生等价触发 | 采纳：triggers.md 加行 |

**评审者自我证伪的负知识（留痕）**：评审者起初假设「合并丢失 pnpm 解析层纯度」，定向复核证伪——根 `node_modules` hoist `@deepseek-ai`，core 今天就能向上解析，纯度今天也只靠 Gate 01 regex 守。合并**不丢失**解析层 defense-in-depth。此负知识反而强化 M2'：Gate 01 regex 是唯一纯度守卫，其目录化 prove-it-red 是承重墙。

**Commend（新 note 保留为正面经验）**：结构-only 批次纪律 / 删除测试两层级精确施用 / 诚实标注 / 负知识主动引用 / M3 前提更正 / §1.4 不护短。

## 阶段收口全量 Note 体检（2026-12-10）

口径：[`agent-note-judgment`](../../../.agents/skills/agent-note-judgment/SKILL.md) §6 corpus audit（campaign 最后一张卡归档触发）。范围：全部活跃 `notes/implemented/`（22 篇，含本轮新增 1 篇）+ `notes/rejected/`（5 篇）+ `notes/proposed/`（0 篇 Note）。

**四类动作**

| 动作 | 结果 |
|---|---|
| 新增 | 1 · [2026-12-10-single-package-directory-seam.md](../../../notes/implemented/architecture/2026-12-10-single-package-directory-seam.md)（`architecture`：可观察行为不变、只改已发布源码的组织与 barrel 纪律） |
| 保留活跃 | 26（implemented 22 + rejected 5，含新增）；无一篇仅记录改名/搬位或像素文案改动 |
| 删除 | 0 |
| 归档 | 0 |
| rejected 删/收窄 | 0（5 篇的裁决与重启条件均仍成立：V1 外置服务/自绘外壳、第三方重包拼装、平行 UI 壳、note 数量与词数门禁、重型 Eval 与 VLM 门禁、测试车道拆分） |

**取代巡检（§3）**：新 note 部分取代 [V2 切代](../../../notes/implemented/architecture/2026-11-28-v2-cabinet-epoch-cutover.md) 的「双包物理分层」aspect → 两篇保留活跃、双向互链，并把 V2 note 里被实测取代的「自研源码缩到千行级」就地改准（约 1.3 万行）。其余活跃 note 无同一决定的重复拥有者。

**边界判定（记录判断，不留新文件）**

- V2 切代 note **保留不归档**：门禁 1–4/7/12 的语义仍以它为背景，且它是「为什么不复活重工单内核」的唯一记录。
- `2026-11-30-committed-scenario-transcripts` 保留（技能样例已判 borderline-kept：三条重录规则会再被重提）。
- `rejected/testing/2026-12-09-test-lane-split` 保留：重启条件可观察且本轮再次证明其价值（未因墙钟抖动去拆车道）。

**机械证据**：`pnpm verify` 17/17（Gate 16 note 树/格式/入链/归档封印全绿）。

## 关闭条件

全量 check + 发包地板真跑绿；金样零 diff + 负控红已记；implemented note 与去向载体成立；审查（agent 语义自审 + 用户业务验收）记录齐全；`可关闭：是` 与归档同变更。
