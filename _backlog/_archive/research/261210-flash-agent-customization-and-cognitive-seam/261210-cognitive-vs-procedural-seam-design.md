---
topic: 智能体内容层（Cognitive）与传统确定性流程层（Procedural）的散落盘点、分界面设计与 S1–S5 零回归落地策略
intent: 让新的 Flash Agent 能够一页看懂「什么靠数据/Prompt、什么靠确定性代码、两边如何接线」，并严格分离零金样 diff 切片与行为变更切片
---

# 智能体内容层 × 传统确定性流程层：显性分界与切片蓝图

## 一、现状盘点：为什么新 Flash Agent 现在还不够“一眼看透”

261210 方案乙把物理包从 2 个收成 1 个、加了定制技能与顶层 Schema，确实显著改善了入口导航。但今天如果让一个新 Flash Agent 修改“角色关系、委派纪律、或新增一套非高管行业编队”，它依然面对 **8 处分散的模型可见提示词源** 与 **无显性因果地图的 36.6k 行代码**：

| # | 模型可见内容所在位置 | 实际归属层 | 当前痛点 |
|---|---|---|---|
| 1 | `packages/dsh-smart-assistant/cordis.patch.yml` L36–43 / L126–131 / L212–216 | DSH Preset Persona（三档物理通用纪律） | 合法住组合层，但未在定制入口显性标注「哪些纪律住这里、哪些住 `SOUL.md`」 |
| 2 | `src/core/brain/snapshot.ts` L80–137 | 冻结头组装器（Ephemeral / Lobby 多事分流 / Matter 模式 / Peer 目录） | Lobby 分流纪律（L122）与 Matter 纪律（L119）写死在 TS 中；Peer 目录只吃 28 字 `whenToConsult`、丢弃 `cannotHandle` |
| 3 | `packs/executive-cabinet/advisors/<id>/{seat.yaml, SOUL.md, MEMORY.md}` | 显性蓝图数据面 | 唯一显性入口，但部分字段（`cannotHandle`/`typicalOutputs`/`suggestedRhythm`/`modelHint`）运行时没生效 |
| 4 | `presets/assistant/skills/decision-routing/SKILL.md` 等 13 个技能 | DSH 原生策展技能 | 与 `snapshot.ts`、`cabinet_open_matter` 工具描述**三处重复**叙述 Lobby/Matter 分流规则，且硬编码高管五镜头 |
| 5 | `src/host/roster-bridge.ts` L766–829 (`cabinet_open_matter`)、`dispatch-coordinator.ts` L829–880 (`cabinet_ask`)、`brain-hooks.ts` L242 (`remember_preference`) | 工具 schema 与 `render()` 后置提示 | 长段协作协议与工具接线混写，改协作礼仪要钻进千行 coordinator |
| 6 | `src/host/matter-coordinator.ts` L869–872, L949 & `dispatch-coordinator.ts` L712–756 | 跨会话交接与回流信封 | 漏出行业硬编码（「公网调研或离线财务算账」「私人主理人」「幕僚长」） |
| 7 | `src/host/service.ts` L853–898 (`consumeTurnGuidance`) | 轮内意图注入（深想 / 点名协作） | 隐藏在千行 service 中，无因果索引 |
| 8 | `src/client/conversation/sidebar-slots.tsx` L263–296 | 空白会话引导卡（`HERO_STARTERS` / `SPECIALIST_STARTERS`） | 按 preset 写死高管/财务模板，换行业 Pack 无法声明覆盖 |

---

## 二、目标分界面：两层各司其职，用确定性契约对接

要把这个 repo 变成「**智能体内容灵活可配 + 传统流程铁打不动 + 新 Flash Agent 一眼看懂**」，核心不是重写 3.6 万行代码，而是把**接缝显性化**：

```text
┌─────────────────────────────────────────────────────────────────────────┐
│  Layer A · 智能体内容与组织声明层（Cognitive & Declarative Surface）      │
│  主权：packs/<pack-id>/ + presets/assistant/skills/ + schema/*.json      │
│  管什么：角色身份(SOUL)、组织分组(pack.yaml)、能力裁剪(capabilities)、    │
│          路由契约(whenToConsult/cannotHandle)、例程剧本(routines)、      │
│          知识集合(knowledge)、方法技能(SKILL.md)、引导卡(starters)        │
│  工具：完整 JSON Schema + cabinet:validate + cabinet:preview-prompt      │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │  显性编译 & 注入契约（一页因果地图）
                                │  · snapshot.ts（冻结头编译）
                                │  · skill-provider.ts（技能作用域过滤）
                                │  · verify-tool.ts（DSH tools.restrict 裁剪）
                                │  · routine-coordinator.ts（Schedule 投影）
                                │  · deliverable-contract.ts（交付状态契约）
                                ▼
┌─────────────────────────────────────────────────────────────────────────┐
│  Layer B · 传统确定性流程与硬护栏层（Procedural & Deterministic Engine）  │
│  主权：src/core/{safety,ifc,verify,roster,knowledge,brain,growth}       │
│       + src/host/* + cordis.patch.yml（三档静态物理天花板）               │
│  管什么：三档物理隔离、同步读围栏/SSRF/污点、5 条件 WriteApprover、       │
│          6 步轮转、Matter/Dispatch 持久化状态机、算术/引文确定性核验      │
│  守卫：Gate 1–16 + Rung 1–5（含金样快照与 23 负控探针）                   │
└─────────────────────────────────────────────────────────────────────────┘
```

### 面向新 Flash Agent 的三件“一眼看透”基础件

1. **一页《认知内容 × 确定性流程因果地图》（`docs/reference/cognitive-procedural-map.md`）**
   - 一张表回答 4 个问题：
     1. 改某件事应该改数据（Layer A）还是改代码（Layer B）？
     2. 每个声明字段在运行时的**真实消费点**在哪（以及明确标清哪些是 `inspect-only / advisory`）？
     3. 某角色最终拿到的完整 Prompt 是由哪 5 段按什么顺序拼成的（Preset Persona → `cabinet:brain` 冻结头 → `<available_skills>` → 工具描述 → 轮内增量/交接信封）？
     4. 确定性状态机依赖哪些模型可见暗语（如 `deliverable-contract.ts` 的 `状态: 已定稿 / 待拍板 / superseded`），避免改 Prompt 顺手改断状态机。
2. **零成本组装透视 CLI：`pnpm cabinet:preview-prompt <seatId> [packDir|cabinetHome] [--role bound-seat|matter|ephemeral] [--json]`**
   - 纯 Node、零 LLM、1 秒内输出该席位的完整静态组装视图：
     - 所属 Preset Persona（直接从 `cordis.patch.yml` 解析，零第二事实源）；
     - `buildFrozenPromptSnapshot(...)` 实际产出的冻结头全文与字符预算占用；
     - 生效工具列表（含 `capabilities.tools` 裁剪掉的清单）；
     - 生效技能列表（按 `skillMode` / `tiers` / `requires-tools` 过滤后的结果）；
     - 生效知识集合（含 `classification`/`trust`）与关联例程。
   - **立竿见影的价值**：Flash Agent 改任何 `seat.yaml` / `SOUL.md` 前后各跑一次，直接肉眼 diff 最终喂给模型的内容，再也不用盲猜“我改的字段模型到底看没看见”。
3. **完整的机器可读 JSON Schema + 脚手架**
   - 补全 `seat.schema.json` / `pack.schema.json` / `knowledge-index.schema.json` 全部嵌套定义与 `required`，让所有 4 席示范 YAML 挂齐 `$schema`，并用真实结构化校验测试锁死与 core 校验器同源。
   - `cabinet-cli.ts` 新增 `init-seat` / `init-pack` 脚手架命令，一键生成带 `$schema` 头的合法骨架目录，避免手抄出错。

---

## 三、严格切片与回归安全策略（区分“零金样 diff”与“模型可见变更”）

延续 261210 的高纪律回归账：**绝不把结构/工具修复与模型可见行为变更混进同一个提交**：

| 切片 | 范围 | 模型可见行为 | 金样期望 | 验收核心 |
|---|---|---|---|---|
| **S1** | Schema 补全（必填项/嵌套/枚举/`$ref`）+ 4 席挂 `$schema` + `schema-sync` 深度契约测试 + `cabinet:preview-prompt` CLI + 因果地图文档 + `cabinet-customization` 技能更新 | **零变化** | **逐字节零 diff** | `schema-sync` 含负例全绿；`preview-prompt` 覆盖 4 席 + matter + ephemeral；`pnpm check` 绿 |
| **S2** | 修复 `disableNativeTools` 全面支持 DSH 0.2.2 Preset 祖先层原生 `tools.restrict()`（`capabilities.ts` 单一可裁剪工具源 + `verify-tool.ts` + `state-and-seat.ts` + 文档修正 + 就地更新 `2026-12-05` note） | **默认 4 席零变化**（4 席未配 `disableNativeTools`）；开启裁剪的新席位真隐藏工具与提示段 | **逐字节零 diff** | 新增 Rung 4 REAL composition 测试证明 `schedule_create` 从 `tools.schemas(agent)` 消失且执行拒 + HMR 复原 |
| **S3** | 逐字节等价参数化与诚实文档口径：① `matter-coordinator.ts:949` 读 `primary?.displayName ?? '私人主理人'`；② 修正文档诚实标明 `whenToConsult`（28 字进冻结头）与 `cannotHandle`/`typicalOutputs`/`modelHint`/`suggestedRhythm`/`groups` 的真实运行态口径；**不动 `snapshot.ts` 与原 Matter/Dispatch 话术** | **零变化** | **逐字节零 diff** | 默认字符串与自定义主理人名单测绿 + 金样零 diff + `pnpm check` 绿 |
| **S4** | 多 Pack 闭环与可选引导卡声明：① `package.json` `files[]` 收录 `packs/` + Gate 8 遍历所有内建 packs；② `resolveBlueprintPackDir` 支持 `<dshHome>/packs/<id>` 与无效 `activePack` 显式告警；③ `cabinet-cli` 补 `init-seat`/`init-pack`；④ 幕僚面板只读展示当前 `activePack`；⑤ `seat.yaml` 支持可选 `starters`（`sidebar-slots.tsx` 优先读声明，缺失回退默认） | 默认 4 席无 `starters` 时**零变化** | **逐字节零 diff** | `pack-parity` / `release-smoke` / `cabinet-ui-slots` + `init-pack`→`cabinet:validate` 闭环测试全绿 |
| **S5** | 全量收口：`pnpm check` + 发包地板（`pack-parity` / `export-dist` / `dist-freshness` / `release-smoke`）+ `pnpm e2e` + 归档卡与研究目录 | — | 全绿 | Gate 1–16 + 12 条真浏览器旅程绿 |

> **刻意排除在本卡之外的项（防范围膨胀）**：
> - 非 `hub-and-spoke` 多跳编排 / 专事内 `agent-team`（涉及跨密级 Lite-IFC 边安全建模，需独立推敲）；
> - `matter-coordinator.ts:869` 改为确定性直派（会重写多轮转录固定点与审批时序，需独立评估）；
> - 261210 方案丙（`dirOwners` / 记忆三分支等 host 算法入核，属独立重构批次）。
