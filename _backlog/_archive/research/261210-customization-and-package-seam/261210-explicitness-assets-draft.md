---
topic: 方案乙显性化资产（S2）的待生产草稿：cabinet-customization 技能全文、AGENTS.md 规则6数据编辑豁免改法、seat/pack/index JSON Schema 规格
intent: 研究/推敲阶段只动 _backlog，活仓库改动留待实施期生产；本材料保存已拟好的资产草稿与规格，供收口卡 S2 回头落地，避免重拟
---

# 显性化资产待生产草稿（S2）

> 状态：草稿，**未落地活仓库**。维护者指示研究阶段变动只住 `_backlog`，技能与规则6改动回头实施时再生产。本材料是 [收口卡](../settled_issues/261210-package-seam-and-customization-surface.md) S2 的生产规格。落地时按 [`writing-for-agents`](../../../.agents/skills/writing-for-agents/SKILL.md) 复核技能，按 docs 宪法复核规则6措辞。

## 一、AGENTS.md 规则6 数据编辑豁免（待生产 diff）

原文（现态）：

> 6. **先立卡显性化与轮内任务面**：……（单文件局部微调豁免）。

拟追加（消除审计 §6.2 发现的「加一席=5文件YAML却要先立卡」歧义）：

> **纯声明式定制数据编辑不计入「源码」立卡门槛**：豁免边界划在**模型可见行为面**而非文件扩展名（M1'）。**豁免**：结构化声明字段（`id`/`preset`/`clearance`/`capabilities`/`knowledge` 引用/`routines` 结构/`skills` 列名/`badge`/`color` 等）与新建席位模板文件初稿，经 `pnpm cabinet:validate` 闭环即可直接改。**不豁免（须立卡 + 行为证据）**：任何注入 snapshot/prompt 的散文值——`seat.yaml` 的 `roleSummary`、`routing.{whenToConsult,cannotHandle,typicalOutputs}`（经 `brain/snapshot.ts:49/112` 注入冻结头）与 `SOUL.md`/`MEMORY.md`/策展 `SKILL.md` 散文；重写它们 = 改 agent 行为，`cabinet:validate` 只校结构不校行为，须附金样/表征测试或 live-probe。一旦触及 `.ts`/`.tsx` 源码或门禁/构建/组合，仍按本条立卡。

落地注意：与技能同批生产（规则6引用技能链接，技能未落地前不单独改规则6，避免 Gate 13 断链）。

## 二、cabinet-customization 技能全文（待生产，落 `.agents/skills/cabinet-customization/SKILL.md`）

````markdown
---
name: cabinet-customization
description: 定制本仓幕僚团（新增/调整席位、能力裁剪、知识集合、例程、策展技能）的唯一显性入口——声明式数据编辑 + cabinet:validate 闭环，零代码、零跨包。当被要求「加一个幕僚/席位」「让某席只读或禁某工具」「挂知识库」「加例程」「加技能」「改编队」时使用。
whenToUse: 定制幕僚组织/个体能力/知识/例程/技能时。纯声明式数据编辑豁免规则 6 立卡；触及 .ts 源码或门禁/构建/组合才立卡。
---

# 定制幕僚 = 声明式数据编辑

## 一句话

**定制几乎全是数据编辑，落在 `packages/dsh-smart-assistant/packs/`（随包蓝图）或运行态 `<cabinetHome>`（默认 `<dshHome>/cabinet/`），零 core/host 代码改动、零跨包。** 改完跑 `pnpm cabinet:validate` 闭环。一个目录看清一套编队，一个子目录看清一名幕僚。

## 先读权威，本技能不复述契约

- 定制手册：`docs/guides/customization.md`
- 三档物理隔离矩阵：`docs/contracts/presets.md`
- 数据布局 / 席位字段 / 安全克隆 / 轮转：`docs/contracts/data-model.md`
- 实例模板：`packages/dsh-smart-assistant/packs/executive-cabinet/`

本技能只记**最快路径与最容易踩错的判断**。

## 声明面速查（seat.yaml）

`id`（须与目录名一致）· `displayName` · `roleSummary` · `preset`（三档物理天花板）· `clearance`（internal/confidential）· `primary` · `canDispatch` · `canConsult` · `routing.{whenToConsult,cannotHandle,typicalOutputs}` · `capabilities.{tools,skills,modelProfile}`（向下裁剪）· `knowledge` · `authorizedDirs` · `skills` · `routines` · `suggestedRhythm` · `disabled` · `badge`/`color`。

## 五个典型任务（全声明式）

| 任务 | 改哪里 | 文件数 |
|---|---|---|
| 新增席位 legal | 新建 `advisors/legal/{seat.yaml,SOUL.md,MEMORY.md}` + `pack.yaml` 登记 + 主理人 `canConsult` 追加 | 5 |
| 某席只读 + 禁工具 + 档位 | 该席 `seat.yaml` `capabilities:`（`tools.fsMode` / `tools.disableNativeTools` / `modelProfile.reasoningEffort`） | 1 |
| 挂只读知识集合 | 新建 `advisors/<id>/knowledge/index.yaml`（classification/trust）+ 放文档；或 `seat.yaml` `knowledge:` `scope: mount` | 1–2 |
| 加每周例程 | 该席 `seat.yaml` `routines:`（trigger: schedule + schedule.kind: weekly + time/weekdays/timeZone + prompt） | 1 |
| 加档位策展技能 | 新建 `presets/assistant/skills/<slug>/SKILL.md`（英文 + metadata.tiers）+ 目标席 `skills:` 列名 | 2 |

## 校验闭环（零成本）

`pnpm cabinet:validate` / `pnpm cabinet:inspect` / `pnpm cabinet:validate <pack-or-home>`

## 最容易踩错的判断

- **蓝图包 vs 运行态**：改 `packs/` 只影响新种子；已存在 `<cabinetHome>` 受 `.pack-lock.json` 保护永不覆盖、已删席位永不复生。改运行态用 Web UI/API 或 `cabinet:upgrade-preview`。
- **三档天花板不可破**：external 永无 Shell/跨会话检索、不可持 confidential；sealed 永无外网/Shell。capabilities 只能向下裁剪。
- **控制面文件只读防篡改**：cabinet.yaml/pack.yaml/.pack-lock.json/seat.yaml/SOUL.md/MEMORY.md 受同步硬守卫，模型不能底层 write/edit 改写。
- **策展技能纯英文**：`presets/assistant/skills/` 受 Gate 16 纯英文校验；用户自定义技能放 `<cabinetHome>/skills/` 不受此限。
- **立卡边界**：纯数据编辑豁免规则 6；改 .ts/.tsx、门禁、构建、cordis.patch.yml 组合先立卡。
- **散文即行为（M6/M1'）**：模型可见行为面 = 任何进 snapshot/prompt 的字符串——`SOUL.md`/`MEMORY.md`/策展 `SKILL.md` 散文 **+ `seat.yaml` 的 `roleSummary`/`routing.*` 散文值**（`snapshot.ts:49/112` 注入冻结头）。存量重写须立卡 + 行为证据（金样/live-probe），不能只跑 `cabinet:validate`（只校结构）；结构化字段与新建席位模板初稿豁免。

## 超出声明面怎么办

新增工具/预设/UI 面板/能力（非数据可表达）= 代码改动：读 `packages/README.md` 落点速判 + 受影响域合同，先立卡再动手。
````

落地注意：技能内相对链接按 `.agents/skills/cabinet-customization/` 深度补 `../../../` 前缀（本草稿为省墨用仓根相对路径，落地时改真链接过 Gate 13）；中文 dev 技能合法（参照 report-bug），Gate 16 纯英文只约束 `presets/assistant/skills/`。

## 三、seat/pack/index JSON Schema 规格（S2②，待生产）

- **目标**：给声明式定制面机器可读 schema，Agent/编辑器可消费 `$schema` 自动补全与结构校验，不必读 core 代码才知字段。
- **单一真源（优先从 core 生成，L7）**：schema 优先从 core 类型/校验器（`roster/pack.ts` PACK_KEYS、`roster/store.ts` MANIFEST_KEYS/SEAT_KEYS、`roster/capabilities.ts`、`knowledge/catalog.ts`）**生成**；若手写镜像，须明示 schema 仅为编辑器/Agent 辅助、**core 校验器是唯一运行态权威**，并配同步契约测试（round-trip + 对抗/生成语料：每个合法 pack 过 schema、schema 拒的 core 也拒）。有限 round-trip 不证明全输入等价，故生成优先（参照显性蓝图笔记否决「影子校验器」双事实源）。
- **`$schema` 放行**：core 严格白名单解析须放行 `$schema` 键（小 additive 改动 + 测试），seat.yaml/pack.yaml/index.yaml 顶挂 `$schema` 指向随包 schema 文件。**须证 parser 剥离 `$schema` 且不入提示 → 席位金样自然零 diff（L2'）；`cabinet-customization` 是 `.agents/skills/` dev 技能，不进席位 preset、不改席位金样。任何触及 core/parser/packs 的切片（含本 additive）都受金样零 diff 约束或逐条解释 diff。**
- **落点**：schema 文件随包分发（`packages/dsh-smart-assistant/` 下，进 files[] 闭包）；同步测试落 `tests/core/`。
- **依赖**：此项触及 core `.ts`，属代码改动，实施期按规则6立卡（本收口卡已覆盖）。
