---
name: cabinet-customization
description: 定制本仓幕僚团（新增/调整席位、能力裁剪、知识集合、例程、策展技能）的唯一显性入口——声明式数据编辑 + cabinet:validate 闭环，零代码、零跨包。当被要求「加一个幕僚/席位」「让某席只读或禁某工具」「挂知识库」「加例程」「加技能」「改编队」时使用。
whenToUse: 定制幕僚组织/个体能力/知识/例程/技能时。纯声明式数据编辑豁免规则 6 立卡；触及 .ts 源码或门禁/构建/组合才立卡。
---

# 定制幕僚 = 声明式数据编辑

## 一句话

**定制几乎全是数据编辑，落在 `packages/dsh-smart-assistant/packs/`（随包蓝图）或运行态 `<cabinetHome>`（默认 `<dshHome>/cabinet/`），零 core/host 代码改动、零跨包。** 改完跑 `pnpm cabinet:validate` 闭环。一个目录看清一套编队，一个子目录看清一名幕僚。

## 先读权威，本技能不复述契约

- 全景矩阵图谱（工具×三档×策略、Schema 口径、Patch 拆层、`SlotMap` 与 Token）：[`docs/reference/customization-atlas.generated.md`](../../../docs/reference/customization-atlas.generated.md)
- L0–L4 五阶定制与伴生扩展 Cookbook：[`docs/guides/companion-extension-cookbook.md`](../../../docs/guides/companion-extension-cookbook.md)
- 定制手册（目录契约 / 两层能力 / 知识四层 / 30 秒新增 / 校验命令 / 红线）：[`docs/guides/customization.md`](../../../docs/guides/customization.md)
- 智能体内容 × 确定性流程因果地图（8 个模型可见面 / 字段真实消费口径 / 速查表）：[`docs/reference/cognitive-procedural-map.md`](../../../docs/reference/cognitive-procedural-map.md)
- 三档物理隔离矩阵：[`docs/contracts/presets.md`](../../../docs/contracts/presets.md)
- 数据布局 / 席位字段 / 安全克隆 / 轮转：[`docs/contracts/data-model.md`](../../../docs/contracts/data-model.md)
- 实例模板：[`packs/executive-cabinet/`](../../../packages/dsh-smart-assistant/packs/executive-cabinet/pack.yaml)

本技能只记**最快路径与最容易踩错的判断**。

## 声明面速查（seat.yaml）

`id`（须与目录名一致）· `displayName` · `roleSummary` · `preset`（三档物理天花板）· `clearance`（internal/confidential）· `primary` · `canDispatch` · `canConsult` · `routing`（whenToConsult/cannotHandle/typicalOutputs）· `capabilities`（tools/skills/modelProfile，向下裁剪）· `knowledge` · `authorizedDirs` · `skills` · `routines` · `starters` · `suggestedRhythm` · `disabled` · `badge`/`color`。机器可读字段见随包 JSON Schema（seat.yaml 顶 `$schema`）。

## 五个典型任务（全声明式）

| 任务 | 改哪里 | 文件数 |
|---|---|---|
| 新增席位 legal | 新建 `advisors/legal/` 的 seat.yaml/SOUL.md/MEMORY.md + `pack.yaml` 登记 + 主理人 `canConsult` 追加 | 5 |
| 某席只读 + 禁工具 + 档位 | 该席 `seat.yaml` `capabilities`（tools.fsMode / tools.disableNativeTools / modelProfile.reasoningEffort） | 1 |
| 挂只读知识集合 | 新建 `advisors/<id>/knowledge/index.yaml`（classification/trust）+ 放文档；或 `seat.yaml` `knowledge` 声明 scope mount | 1–2 |
| 加每周例程 | 该席 `seat.yaml` `routines`（trigger schedule + schedule.kind weekly + time/weekdays/timeZone + prompt） | 1 |
| 加档位策展技能 | 新建 `presets/assistant/skills/<slug>/SKILL.md`（英文 + metadata.tiers）+ 目标席 `skills` 列名 | 2 |

## 校验闭环（零成本）

`pnpm cabinet:validate` / `pnpm cabinet:inspect` / `pnpm cabinet:preview-prompt <seatId>` / `pnpm cabinet:init-pack` / `pnpm cabinet:init-seat` / `pnpm cabinet:validate <pack-or-home>`

## 最容易踩错的判断

- **蓝图包 vs 运行态**：改 `packs/` 只影响新种子；已存在 `<cabinetHome>` 受 `.pack-lock.json` 保护永不覆盖、已删席位永不复生。改运行态用 Web UI/API 或 `cabinet:upgrade-preview`。
- **三档天花板不可破**：external 永无 Shell/跨会话检索、不可持 confidential；sealed 永无外网/Shell。capabilities 只能向下裁剪。
- **控制面文件只读防篡改**：cabinet.yaml/pack.yaml/.pack-lock.json/seat.yaml/SOUL.md/MEMORY.md 受同步硬守卫，模型不能底层 write/edit 改写。
- **策展技能纯英文**：`presets/assistant/skills/` 受 Gate 16 纯英文校验；用户自定义技能放 `<cabinetHome>/skills/` 不受此限。
- **立卡边界**：纯数据编辑豁免规则 6；改 .ts/.tsx、门禁、构建、`patches/*.patch.yml` 组合先立卡。
- **散文即行为**：模型可见行为面 = 任何进 snapshot/prompt 的字符串——SOUL.md/MEMORY.md/策展 SKILL.md 散文 **+ seat.yaml 的 roleSummary/routing 散文值**（`snapshot.ts` L49/L112 注入冻结头）。存量重写须立卡 + 行为证据（金样/live-probe），不能只跑 `cabinet:validate`（只校结构）；结构化字段与新建席位模板初稿豁免。

## 超出声明面怎么办

新增工具/预设/UI 面板/能力（非数据可表达）= 代码改动：读 [`packages/README.md`](../../../packages/README.md) 落点速判 + 受影响域合同，先立卡再动手。

## Done when

- [ ] 仅改声明数据文件（`packs/` 或 `<cabinetHome>/`），未改 `src/` 源码或 `patches/*.patch.yml`（若改代码则已立卡）。
- [ ] `pnpm cabinet:validate` 通过；若改动了 `SOUL.md` / `MEMORY.md` / 策展 `SKILL.md` / `roleSummary` / `routing` 存量散文，已附行为证据（金样或 `pnpm probe:live`）。
- [ ] 未突破三档物理天花板，且 `presets/assistant/skills/` 正文保持纯英文。
