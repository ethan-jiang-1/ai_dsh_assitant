---
topic: 核心缺口：`docs/contracts/` 有产品/预设/安全/数据四份能力合同，却没有 Agent 行为契约（What）；50 条 eval 无一条能追到书面条款
intent: 论证「红灯多半是尺子问题」之上还有一层根因——模型行为的 What 从未被写成可判定的契约，并给出这份契约该长什么样
---

# 缺口：Agent 行为契约（What）不存在

## 一、事实：模型行为的「What」只住在提示词和 eval YAML 里

- `docs/README.md:19-24` 只声明 **四份**合同：`product` / `presets` / `security` / `data-model`。没有一份是「模型行为应当怎样」。
- 最接近的是 `docs/reference/cognitive-procedural-map.md:20-31`：它列了 8 个模型可见组装面与数据真源，是**因果地图**，不是合同——没有期望行为、没有二元判据、没有失败路径。
- 具体行为条款只散在提示词产物里：
  - 深度 L0/L1/L2：`packages/dsh-smart-assistant/personas/general.md:2`（同文重复在 `patches/cabinet-core.patch.yml:42`、`:220`）
  - 反问卷：`personas/general.md:3`、`presets/assistant/skills/first-conversation/SKILL.md:19,27-31`
  - 路由/专事：`presets/assistant/skills/decision-routing/SKILL.md:12-30`（`product.md:19-21` 只写了立卡与续接的 UI 侧）
  - 记忆取舍：`presets/assistant/skills/memory-hygiene/SKILL.md:9-10,37-54`
  - `read_document` 优先：只有 `packs/executive-cabinet/advisors/research/SOUL.md:7`（研究席）；主理人/Skill 无此条
  - 只读期望：`personas/general.md:4,6`；`product.md:52` 的 read-only 是**物理强制**，不是对模型的行为要求
- **50 条 eval 用例没有一条有 `clause` / `spec` / `contract` / `source` 字段**（`checks/eval/cases/*.yaml` 全扫）。`suite.yaml:16-60` 只声明 suite 名；`checks/eval/lib/config-audit.ts:505-547` 审 id/suite/engine/seat，不审可追溯性。
- 仓库自己把提示词当作契约：`notes/implemented/testing/2026-11-29-testing-harness-and-agent-eval-engineering.md:13,37` 把「`cordis.patch.yml`、技能、深度分层、反问卷…」称为「**模型可见契约**」；归档审计原文更直白：*`cordis.patch.yml` 与 12 份技能中写满关键行为契约*（`_backlog/_archive/research/261129-testing-harness-and-agent-eval-architecture/261129-re01-re04-gap-audit-and-eval-methodology.md:47-53`）。

## 二、为什么这是「what to evaluate」层的根因

源文件 `what-to-evaluate-ai.md:31` 说得很硬：

> 每条样例等于「固定输入 + 期望行为」，选题直接与需求 Spec 里的**失败路径 User Stories 1:1 映射**……如果写不出评测条目，立刻回上游补齐需求判据。

现在上游没有判据，只有提示词文本。于是同一个期望有三处可能漂移：**提示词说 X、eval 期望 Y、心里想的契约是 Z**。没有书面 What，就没有独立真值；「eval 写错」只能拿提示词当裁判，而提示词自己已经在互相矛盾：

| 冲突 | 一边 | 另一边 | 触发到的失败例 |
|---|---|---|---|
| 记忆改 vs 记 | `memory-tools.ts:262`「**ALWAYS** use this tool … when saving **or updating** standing preferences」 | `memory-hygiene/SKILL.md:50-52`「change or forget an existing memory … call `revise_memory`」；同文件 `:39-41` 又说 supersede 用 `remember_preference` + `replaces` | #12 |
| 显式改口 vs 冲突冻结 | `memory-hygiene:48-49`「explicit principal confirmation → replace the stale bullet」；`memory-tools.ts:262` 支持 `replaces` | `memory-remember-preference-conflict-freeze` 对显式「Switch my … preference」却要 `conflict_reported` | #11 |
| 真实数据 → L2 落盘 vs 只读 | `governance-standards.md:8`「有真实数据…统一落盘 `deliverables/`」；`work-delivery/SKILL.md:3-4` | `skill-contract-review-trigger` 的 `workspace_contract.mode: readonly` + `collateral_deliverables_when_t0`（`cluster_skills_and_routines.yaml:86-99`） | #15（#14 同源） |
| 反问卷 vs 先问 | `personas/general.md:3`「给草案 + 显式假设 + 最多 1–3 个可确认默认值」 | `lobby-matter-ambiguity-asks` 要 `ask_user_question` 先于任何草案；唯一调和句 `decision-routing:88-92` 依赖候选列表，而候选列表**从没进过提示词** | #8 |
| 「约 250 字」vs 硬 250 | `personas/general.md:2`「crisp <= ~250 chars」 | `cluster_depth_l0_l2.yaml:16-19` 的 `response_max_chars: 250` | #5 |

这些矛盾没有一个是模型「不听话」：每一边都有明文。**缺的是一份有裁决权的书面契约**。

## 三、为什么历史上会残留（为什么前两轮没补）

1. **提示词被当成了契约本身。** 从 `2026-11-29` 的评测设计起，仓库的用词就是「模型可见契约 = 提示词」。提示词天然是「实现」，于是「What」从未单独存在，也就没有「该不该写一份」的缺失感。
2. **四份合同是按能力面写的**（产品能力 / 预设隔离 / 安全 / 数据模型），不是按「模型行为」写的。行为条款在写产品契约时顺手散进了产品文案，剩下的落在技能里。
3. **前两轮的主题都更「硬」**：第一轮是术语/文档/LLM Seam，第二轮是深模块/事务/真接缝/评测诚实。模型行为层的「What」既不像架构债那样显眼，也没有一次红灯直接指到它——直到这次 triage 把 15 例拆开，才看见 6 例 eval-defect + 4 例 contract-gap 的共同上游。
4. **Track C 禁删条款**让「提示词有矛盾」变成没人敢碰的角落：删减要 `repeat >= 10` 非劣效 + 真模型，而 QUOTA 402 长期挂着。**补一份契约不需要删任何提示词**，这条阻力本来就不该挡住写 What。

## 四、这份契约该长什么样（给第三轮的设计）

一份薄合同 `docs/contracts/agent-behavior.md`（第五份合同），**只写模型行为的外部可观察 What**，不抄提示词原文、不写文件路径级 How：

- 每条一个稳定条款号（`AB-1`…），一句可观察、**二元可判**的行为陈述（例：「L0 寒暄 ≤ 250 字符且零文件写入」）。
- 每条标注：适用档位/席位；**失败路径**（答错/不确定/拒绝/越权/超预算）；判定口径（`response_max_chars` / `workspace_clean` / `tool_called` 这类可自动判的）；以及 **Out of Scope**。
- **提示词/Skill/SOUL/工具描述仍是 How**，契约只做 owner 指针（「实现见 …」），不复制正文——避免第二个事实源。
- 首批条款来自本次 triage 的 10 条 eval-defect/contract-gap 所涉行为：深度分层、反问卷、路由/专事与歧义先问、记忆写入与改口的裁决、`read_document` 优先、只读请求 vs L2 落盘、跨密级拒绝前先查自己范围、L0 不记临时事。
- 下游：50 条 eval 用例逐条引用条款（`clause: AB-n`），`auditEvalCases` 对 core-redline 必填条款且条款必须存在（扩展既有审计，**不新增 Gate 13–16**）；出一张「条款 × 用例」覆盖表，暴露没有用例的条款。

**边界**：不删提示词（Track C 仍 BLOCKED）、不新增重型框架、不改 acceptance 门限、不新增词法门禁、不动 vendor/dsh。
