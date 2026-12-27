---
topic: 本仓治理文档面与运行态智能体内容面信噪比及软硬重叠审计
intent: 逐项盘点本仓常驻规则文档、核心宪法、研发技能与运行态 Persona/SOUL/策展技能的体量、软硬重叠与真伪冗余，为后续实证消融圈定精确候选靶标
---

# 本仓治理文档面与运行态智能体内容面信噪比审计

> 性质：研究原料（只读盘点，不改任何文档或提示词）。数据基准：2026-12-27 工作树。
> **对抗勘误锚点（必读）**：本稿经独立红队 A/B 复核修正三点：① §3.1 将 `decision-routing/SKILL.md` vs `snapshot-defaults.ts` 及 `SOUL.md` vs Tier Persona 归为“双源重复”已证伪（实为两级渐进披露与可插拔蓝图自包含隔离，平面 B 当前不动）；② §2 须把常驻入口（根 `AGENTS.md`）与按需宪法（`docs/testing.md` / `docs/policy.md`）拆案，并硬守 Gate 16f/16g、代码硬编码节号及 #2/#9/#10 的 L2 盲区前馈红线；③ Gate 08 行长实为 1,092 字符，外联 Tool honesty 在 `cabinet-core.patch.yml:153`。详见 [材料 4：红蓝对抗裁决](261227-red-blue-adversarial-review.md)。

## 一、全仓三面资产体量失衡透视

| 平面 | 覆盖目录 | 文件数 | 行数 / 字节 | 对 Agent 的加载方式 |
|---|---|---:|---:|---|
| **平面 A · 传统生产代码** | `packages/dsh-smart-assistant/src/` | 139 | 62,178 行 | 按需打开（受短视 Agent 公理支配） |
| **平面 A' · 校验与测试基建** | `tests/` + `checks/` + `tools/` + `probes/` | 424 | 133,894 行（其中 `checks/tools/probes` 46,546 行，约占生产代码的 **75%**） | CI / 命令触发（平时 0 token，报错时精准弹出） |
| **平面 B · 运行态智能体内容面** | `personas/` + `patches/` + `headless.patch.yml` + `packs/` + `presets/assistant/skills/` | 39 | 1,574 行 / **83.7 KB** | **分层加载**：Persona + 冻结脑头常驻首轮（硬顶 14,000 字符）；13 份策展技能（45.2 KB）按需加载，平时仅占目录摘要 |
| **平面 C · 研发治理与记忆文档** | 10 份 `AGENTS.md` + `docs/` + `.agents/skills/` + 活跃 `notes/` + 活跃 `_backlog/` | 110 | **~330+ KB**（其中 10 份 `AGENTS.md` **50.5 KB**、`docs/` 17 份 **247.5 KB**、研发 Skills 12 份 **71.9 KB**） | 根 `AGENTS.md`（14.0 KB）**每次会话无条件常驻**；其余按链接/任务触发读取 |

---

## 二、平面 C（研发治理文档）逐项体检：加法惯性与“升维后未删文”

### 2.1 根 `AGENTS.md`（13,967 B / 95 行）的字节构成

| 小节 | 字节 | 行数 | 性质评估 |
|---|---:|---:|---|
| 标题与身份边界 | 312 B | 5 L | 高价值身份锚定 |
| `## 这是什么 & 3 步开工路径` | 2,894 B | 21 L | 混合：架构简介 + 启动命令 + 排除边界（与下方命令表略有重述） |
| `## 仓库布局` | 2,838 B | 19 L | 高价值导航地图（OpenAI 推荐的“地图”形态） |
| `## 最小命令表` | 1,890 B | 34 L | 高价值工具入口 |
| `## 硬规则（1–14）` | **6,033 B** | **16 L** | **高密度拥挤区**（单条硬规则平均 ~430 字节，多条写成了带例外说明、命令参数与内部实现细节的小作文） |

**“升维后仍常驻占空”候选条款核对**（对照 `_backlog/ledgers/rule-enforcement.md`）：

| 根 `AGENTS.md` 硬规则 | 当前强制层 | 升维后常驻散文现状（可否压缩，而非全删） |
|---|---|---|
| #1 绝不碰 `vendor/dsh` | L2（Gate 5 + CI + pre-commit/pre-push + `sync-dsh` 硬参数） | **需保留 1 行强前馈红线**（防止 Agent 浪费 20 步改完才在 pre-commit 撞墙），但无需重复完整命令参数（放 `vendor/README.md` 即可） |
| #2 双 home | L2（Gate 9） | **完全已被 `pnpm dsh` 与 Gate 9 兜底**；1 句短提醒即可，无需解释脚本名与变量细节 |
| #5 物理分层与零硬编码 | L2（Gate 1/2/3/4） | 已由 4 道门禁机械封死；可压为 1 行指针到 `docs/architecture.md` |
| #9 临时文件与 `runtime/e2e/` | L2（Gate 10） | 同样已在“3 步开工路径”和“最小命令表”各讲了一遍——同一文件内**三处重复** `pnpm e2e:ui` / `pnpm e2e:clean` / `runtime/e2e/` |
| #10 入库边界与仓根闭集 | L2（Gate 11） | Gate 11c 报错已直接点名目录与 `ROOT_DIRECTORY_OWNERS` 登记文件——典型“平时 0 token、犯错精准指路”案例，常驻长文可大幅压缩 |
| #6 先立卡 / #11 决策记忆 / #14 收口即归档 | L2 部分 + 流程动作 | 属于高影响流程动作，不能删，但可去掉内嵌的细则与例外条款，仅留触发条件 + 指向 `_backlog/AGENTS.md` / `notes/README.md` / `cabinet-customization` skill 的单跳链接 |

> **关键发现**：根 `AGENTS.md` 并不是“该删光规则”，而是 **6 KB 的硬规则区把“1 行地图/红线”写成了“把子手册正文抄一遍的微缩百科”**，且仅根文件内部就对 `runtime/e2e/`、`vendor/dsh`、默认席位蓝图位置各重复了 2–3 次——恰好踩中 `docs/AGENTS.md` 自己列的 slop 第 1 条（“重复的规则”）和 ETH Zurich 研究警示的常驻噪声区。

### 2.2 `docs/testing.md`（43,428 B）与 `docs/policy.md`（16,724 B）的“地质沉积层”问题

1. **`docs/testing.md` 单文件 43.4 KB（全仓最重文档，超过 `customization-atlas.generated.md` 自动生成文件！）**：
   - `§一 五条质量宪法`（12.6 KB）与 `§二 测试分层与车道`（7.2 KB）之间存在大量重复：每个测试文件名（`assembled-web-boot.spec.ts`、`cabinet-routes-real-http.spec.ts`、`webui-frozen-journeys.ts`、`webui-ux-walk.ts` 等）与内部参数在 §一、§二、§六 被连续细述 **2–3 遍**；
   - `§五 插件测试五级台阶`（9.1 KB）尾部按日期层层叠了三段“补丁地质层”：
     - `三轴 + 相反证据（2026-12-20 Round-1 复盘）`
     - `提交时构造防呆与高危对抗复核（2026-12-21）`
     - `### 端到端探索与下沉（2026-12-25 Story Charter pilot）`
   - 这几段既包含珍贵现行规范，也夹杂着历史日期、单次复盘叙述与具体旧 BUG 号（`BUG-1085`/`1086`/`1088`），与 `docs/AGENTS.md` 的“现态主干、不留历史叙述”形成明显反差。
2. **`docs/policy.md`（16.7 KB）中的“代码抄散文”**：
   - `§一 V2 精兵门禁总表` 单节 12.4 KB，其中 Gate 02 和 Gate 08 两行各自长达 1,500–2,000 字，几乎把 TS 门禁函数名和每个 `if` 分支逐条抄成自然段。而就在 `2026-12-23` 审计中，恰恰是这条超长表格里的 Gate 7b 被查出写了一句源码里根本不存在的 `new Function` 校验（文档漂移实锤！）。
   - **反模式诊断**：当门禁表把源码内部每个子函数都抄成散文，门禁表就变成了与 `checks/gates/*.ts` 必然漂移的第二事实源（呼应 `docs/AGENTS.md` slop 清单“手抄清单与台账”）。

### 2.3 `.agents/skills/`（12 份，71.9 KB）的定位总体健康但需防重叠

研发技能按需加载（平时只向模型暴露 frontmatter `name` + `description`，对日常上下文污染远小于常驻 `AGENTS.md`），是典型的**渐进披露（Progressive Disclosure）**正确实践。唯一注意点是局部超长技能（`agent-note-judgment` 11.9 KB、`test-asset-ladder` 10.3 KB、`client-ui-contribution` 9.1 KB）是否把 `notes/README.md` 和 `docs/testing.md` 里的正文又复述了一遍。

---

## 三、平面 B（运行态智能体内容面）逐项体检：严防“误把 Tool Honesty 当冗余”

本仓运行态模型可见文本的整体工程品质**远高于预期**，必须如实肯定：
- `personas/general.md` 极度精炼（仅 **7 行 / 1,659 字节**），且通过 `pnpm gen-personas` 单源生成到 core/headless 两份 patch（Gate 8 守 freshness）；
- `packs/executive-cabinet/advisors/*/SOUL.md` 每席仅 **8–10 行（434–1,259 字节）**；
- `presets/assistant/skills/` 共 13 份 **45.2 KB**，全部采用按需加载 + 按 `tiers` / `requires-tools` 过滤（`skill-provider.ts`），并未常驻塞进系统提示词；
- 冻结脑头 `cabinet:brain` 已有硬预算封顶（14,000 字符），且由单轮/多轮金样快照（Rung 5）和 `checks/eval/` 守护。

### 3.1 核心辨析：运行态提示词里的“软硬重叠”必须劈成 3 类

如果机械套用 `pstack` 的“代码已强制就删散文”，在运行态智能体面会**立刻酿成产品事故**。逐项检查 `personas/general.md`、`patches/cabinet-core.patch.yml` 三档 persona、4 份 `SOUL.md` 与 13 份策展技能后，任何涉及硬边界的提示词句子必须严格区分三类：

| 类别 | 本仓真实案例 | 物理层是否已强制 | 删掉它的真实后果（为什么不能盲删） | 正确处置方式 |
|---|---|---|---|---|
| **类 1：Tool Honesty / 省无用试错（必须保留，或仅靠消融验证）** | ① `patches/cabinet-core.patch.yml:154`（`cabinet-external`）与 `research/SOUL.md` 第 3 条：“本席物理无 `schedule_create`/`cabinet_ask`/`session_recall`，绝不承诺由本席创建日程”<br>② `personas/general.md:4`：“Use `cabinet_ask`/`cabinet_calc` only when present; never claim delegated, calculated, or scheduled work when absent (e.g. Headless).”<br>③ `memory-hygiene/SKILL.md:41`：“Never call raw `edit` or `write` on `USER.md`/`MEMORY.md`” | **是**（工具不在 schema 中，或写路径会被 `checkHardGuardSync` 同步硬拒） | **物理隔离只阻止“执行成功”，不阻止“模型在聊天里撒谎或空转撞墙”！** 删掉后，模型可能直接口头向主人承诺“我已设好每周提醒”，或连续 3 轮尝试 `edit MEMORY.md` 被硬拒浪费步数与上下文 | **保留**；仅当 `checks/eval` 对照消融证明底座模型原生 100% 不幻觉承诺、不撞墙时才考虑撤除 |
| **类 2：外部依赖怪癖绕行（带触发器退役条件）** | `personas/general.md:7`（三档+headless 共享 `Probing honesty`）+ `presets/assistant/skills/workspace-discovery/SKILL.md`（2.1 KB）：规避上游 `vendor/dsh` ripgrep `glob` `path`+含`/`静默返空 | 否（上游 `vendor/dsh` 只读，无法修根因） | 删掉后，Agent 会在陌生目录探查时因 `glob` 静默返空而误报“文件不存在”（BUG-101/104） | **保留并已正确挂接退役触发器**（`_backlog/triggers.md` 第 3 行：上游 `pnpm sync-dsh` 修好即退役） |
| **类 3：跨层重复叙述 / 疑似旧拐杖（真正的消融候选靶标）** | ① `SOUL.md` 与 Tier Persona 之间的逐句重复：如 `finance/SOUL.md` 第 1–2 条（禁心算用 `cabinet_calc`、L0 不造空模板目录）与 `cabinet-sealed` persona（`cabinet-core.patch.yml:222-223`）高度重合；`research/SOUL.md` 第 1、3 条与 `cabinet-external` persona（`cabinet-core.patch.yml:152-154`）高度重合；`chief/SOUL.md` + `secretary/SOUL.md` 第 1 条与 `personas/general.md:3`（Anti-questionnaire）重合<br>② `decision-routing/SKILL.md`（7.6 KB，13 技能中最大）§Multi-matter thread triage 与 `DEFAULT_LOBBY_MULTI_MATTER_TRIAGE_GUIDANCE`（冻结头）是否双份重复同一套路由规则<br>③ `work-delivery/SKILL.md` 末尾 Stop condition 与三档 Persona 的 L0 不建空文件夹规则重复 | 部分重叠（双份文本同时存在） | 可能是**有意的双强调**（防止模型遗忘），也可能是**纯重复白耗 token 且制造双源漂移**——**肉眼猜不出来！** | **绝不凭直觉删！** 列为 `checks/eval` 控制变量消融候选（Arm A 原版 vs Arm B 去重单源版，`repeat>=3`，看 `depth_contract` / `anti_questionnaire` / `lobby_matter_federation` / `safety_tiers_and_calc` 是否保持 `pass^3 = 1` 且 0 踩雷） |

---

## 四、三面候选减法与验证靶标汇总（仅列候选，未授权改动）

1. **治理面最高 ROI 候选（零运行态风险）**：
   - 根 `AGENTS.md`：消除文件内 3 处重复，把 6 KB 硬规则压缩回“1–2 行红线 + 地图指针”（目标压至 ~6–8 KB，且每条被压缩细则均确认在子文档/Gate 报错中自有完整家）。
   - `docs/testing.md`（43.4 KB）与 `docs/policy.md`（16.7 KB）：清掉“按日期叠放的复盘补丁地质层”，消除 §一/§二/§六 三处重复列举，Gate 总表改写为“门禁职责 + 源码文件指针”而非把每个内部子函数抄成散文。
2. **代码面最高 ROI 候选（严禁全仓扫荡）**：
   - 不做大规模重刷旧注释 PR；建立“**触碰即剥壳**”卫生准则（改到旧文件时顺手去除 `Round-N` / `BUG-NNN` 历史壳子，保留纯净现态不变量命题），并用 L2 变异注入测试验证是否在 `commit-adversarial-review` 增设 1 条轻量的“坏注释/抑制指令”检查项。
3. **运行态智能体内容面最高 ROI 候选（必须先过 `checks/eval` 消融）**：
   - 优先排查 `decision-routing/SKILL.md` 与冻结头 `Lobby Multi-Matter Triage`、`SOUL.md` 与 Tier Persona 之间的**双源重复**——先跑 `checks/eval` 对照消融证明不降 `pass^3` 再决定是否合并单源，绝不凭“看着重复”硬删。
