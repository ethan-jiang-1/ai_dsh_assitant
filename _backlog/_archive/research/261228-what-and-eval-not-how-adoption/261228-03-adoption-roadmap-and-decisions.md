---
topic: 分阶段采纳路线图、三档互斥方案、Design-Tree Frontier 待拍板问题与 30 天成效标尺
intent: 提供不搞大爆炸重写、且能从根本上扭转逃逸率与维护税的渐进实施路线，并把所有方向与取舍决定按 Design-Tree Frontier 整理成可逐题拍板的清单交由人类裁决
---

# 采纳路线图、互斥方案与待拍板清单

> 本页不授权实施，也不预设已批准立项；按“调研先行、决定归人”原则，供人类维护者逐题拍板后再 promote 为具体收口卡。

## 一、三套互斥采纳档位

| 档位 | 改什么 | 不改什么 | 收益 | 风险 / 代价 |
|---|---|---|---|---|
| **档位 A（保守）** | 只引入工作流约定 + 新建极薄 `GLOSSARY.md` 与 `CODING_STANDARDS.md`，启用全局 `code-review` 双轴审查 | 不删文档/不减仪式税、不补 LLM Seam 与 DREAM Eval、不做热点深切 | 零代码风险，左端与审查略有改善 | **治标不治本**：`47%` 仪式税、`183 KB` 文档噪音、DREAM `0` eval 与 `M8=35`/`M9=27` 结构债全部留存 |
| **档位 B（推荐）** | **减法优先 + 流程换轨 + AI 三层拆清与 LLM Seam 补课 + 1 个热点深切试点**（分 Wave 1–4 渐进推进） | 不引入 `dependency-cruiser` 双套工具、不搞全仓大重写、不破坏 Layer 2 底座与安全硬门 | **同时打中四处病根**：常驻文档净减、仪式提交税骤降、真模型验收与 DREAM 盲区补齐、用 1 个深切试点实证降低 `M8`/`M9` 返工 | 需要人类在 Wave 1 对减法清单逐项勾选，并在 Wave 3 提供一次真模型 Key 或实跑一键 Eval 命令 |
| **档位 C（激进 · 不推荐）** | 在档位 B 基础上同步全仓重切 `src/core` 全部 `653` 导出、重写 `216` 个测试文件并大规模废止现有门禁 | 几乎全动 | 理论上一步到位最干净 | **高危失控**：与本仓“先卡增量、单点证伪、步步为营”相悖，极易制造新一轮百张回归 BUG（且重犯“大爆炸重排”旧错） |

## 二、推荐档位 B 的四波演进顺序（Behavioral, not procedural）

每波均控制在独立可验范围，依赖边清晰，且不预设易过期的内部文件路径/行号步骤。

### Wave 1 · 对齐底座与大减法（零碰生产业务逻辑）

- **依赖**：无（需先完成下方 Q1–Q3 拍板）。
- **目标**：
  - 建立极薄 `GLOSSARY.md`（领域词表 + `_Avoid_` 禁词）与 `CODING_STANDARDS.md`（低上下文压力审查标准）；
  - 按 `writing-for-agents` 逐句剪枝 `AGENTS.md` 与 [docs/testing.md](../../../../docs/testing.md)，剥离判断型规则进 `CODING_STANDARDS.md`，清掉 no-op、环境缓存与历史补丁旁白，使常驻文档体积净下降；
  - 输出一份提交税减法候选清单（`_dist/安装手册.md` 刷新触发时机、[suite.yaml](../../../../checks/eval/suite.yaml) 纯 pin 刷提交、可伪造 trailer 与低 ROI 词法检查），**由人类逐项勾选后再落地退役**（严格走 [docs/policy.md](../../../../docs/policy.md) §二.6 三处同步）；
  - 明确全局 Matt Skills 与仓内 `.agents/skills/` 的协同指针，停办运动式静态读码百卡审计。
- **Done when**：`GLOSSARY.md` 与 `CODING_STANDARDS.md` 就位；`AGENTS.md` + `docs/testing.md` 净字节显著下降且未误删硬红线；人类勾选的减法项已完成 `Pass -> 撤销/简化 -> Pass` 验证；全量 `pnpm check` 绿。

### Wave 2 · 新工作流试跑（2 个真实需求/修复切片）

- **依赖**：Wave 1。
- **目标**：在接下来 2 个真实需求或缺陷修复上完整走通新闭环，验证新流程本身是否顺滑而非制造新官僚：
  - 左端：`grilling` / `grill-with-docs` 清空未决分支 → Behavioral What（含失败路径 User Stories、Schema/硬不变量、附权衡 Seam、`Out of Scope`）；
  - 中段：新测只走公开 Seam（不新增 test-only 公开导出）、修 Bug 先立 2 秒必红命令；
  - 右端：fresh-context `code-review` 双轴并行审查（Spec × Standards + 12 Fowler 坏味道；高危面叠加 [commit-adversarial-review](../../../../.agents/skills/commit-adversarial-review/SKILL.md)），并附紧凑 Brief 证据；
  - 收尾：若过程坎坷，跑一次 `retro` 并只提环境候选。
- **Done when**：2 个真实切片均留存完整 Behavioral What、先红后绿公开 Seam 回归证据与隔离双轴审查记录，未新增任何只为测试存在的公开导出。

### Wave 3 · 智能体质量三层拆清与 SDK 风格 LLM Seam 补课

- **依赖**：Wave 1（需 Q4 拍板）。
- **目标**：
  - 在测试/评测报告与日常交付规范中物理分栏 Layer 1（确定性）、Layer 2（接线/回放）、Layer 3（真模型行为）；
  - 把后台记忆巩固与 DREAM 整理从宿主协调器内联调用抽成两道 SDK 风格具名 LLM Seam（`consolidateSessionMemory`、`planDreamConsolidation`），近侧解析与状态流转由确定性 Seam TDD 覆盖，远侧模型行为独立建评测集；
  - 补齐 DREAM 评测集（`0 → N`，与失败路径 1:1 映射），加固巩固评测集的真实多样本稳定性检查，并附一份 5 分钟人工抽验清单；
  - 打通真实使用 Trace（`pnpm diagnose` / `runtime` 走偏）回流成新 Eval 用例的轻量路径。
- **Done when**：两道 LLM Seam 就位且近侧零 LLM 毫秒级测绿；DREAM 与巩固评测集通过 `auditEvalCases` 与已知答案自检（`noop` FAIL / 金解 PASS）；若具备真 Key 已落盘 `--mode live` 一手证据，若无 Key 已显式报告 `BLOCKED` 并交付人类一键可跑命令。

### Wave 4 · 硬功夫单点热点深切试点（Strangler）

- **依赖**：Wave 2（需 Q5 选定靶标）。
- **目标**：仅针对 Q5 选定的 **1 个** 最高痛点热区，跑 fresh-context `improve-codebase-architecture` + `Design It Twice`（至少 3 套互斥公开 interface 设计），经人类拍板后按垂直切片或 Expand–Contract 完成真 L1 重切，并用新的公开 Seam 行为测试 **Replace, Don't Layer** 删掉被覆盖的旧浅测。
- **Done when**：目标热区公开 interface 显著收窄、跨层双投影被单一事实源替代（或 God Service 按单一变更原因解耦），旧浅测已清理，全量 `pnpm check` 与受影响 Layer 2 旅程全绿。

## 三、Design-Tree Frontier：待人类拍板的 5 个决定

以下问题前置已查清、当下即可逐题拍板（若同意默认推荐，可直接回复“Q1–Q5 按推荐执行”或逐条调整）：

| # | 问题（Decision） | 选项 | 推荐 |
|---|---|---|---|
| **Q1** | 总体采纳档位选哪一档？ | A（保守）/ B（减法+换轨+L3补课+单点深切）/ C（激进全仓重切） | **推荐 B**：唯一同时打中四处病根且避免大爆炸回归的路线 |
| **Q2** | 是否授权 Wave 1 启动大减法候选报批（剪枝 `docs/testing.md` `44.5 KB` 与 `AGENTS.md`，并逐项评估 `_dist/安装手册.md` 刷新、`suite.yaml` 纯 pin 刷提交、4 个可伪造 trailer 及低 ROI 词法检查）？ | 是（先出逐项清单由人勾选后再改/撤）/ 仅瘦身文档不碰 hooks 和 `dist` 刷新 / 否 | **推荐：是（先出清单勾选再动）**——守住 `cut-the-how`「先报批再改检查」铁律，不擅自拆除任何安全硬门 |
| **Q3** | 全局已安装 Matt Skills 与仓内 `.agents/skills/` 如何分工？ | 通用研发流程全交全局 Matt Skills，仓内仅保留本仓运维技能 + 高危 4 枪证伪 / 全部复制进仓内统一维护 | **推荐前者**：消灭双份规则与上下文税，保持单一事实源 |
| **Q4** | Layer 3 真模型验收硬底线怎么定？ | 改提示词/技能/巩固/DREAM 时必须交真模型 `--mode live` 证据，缺 Key 一律显式 `BLOCKED` 交一键命令由人实跑 + 人工抽验，禁止用 `replay`/刷 pin 充数 / 维持现状（允许 `replay` 替代） | **推荐前者**：彻底斩断“用 Layer 2 假装验证 Layer 3”的错觉 |
| **Q5** | Wave 4 单点热点深切试点先打哪个靶标？ | 靶标 1：`matter` / `dispatch` / `deliverable` 跨层状态与归属单源模型（直击 `M8=35`/`M9=27`）/ 靶标 2：`state-and-seat.ts` + `service.ts` 瘦身（改频 Top 2）/ 暂缓 Wave 4 先看 Wave 1–3 | **推荐靶标 1**（先压最高复发错误类 `M8` + `M9`），动工前仍走 `Design It Twice` 由人拍板接口 |

## 四、可证伪的 30 天 / 3 切片成效标尺（Kill Criteria）

Wave 1–3 落地后满 3 个功能切片或 30 天（孰先），用以下命令与事实复核，若多项无明显改善则立刻停下重审而非继续叠加规则：

1. **返工重叠率下降**：对比 R1–R7 的 `63%–72%` 自我重叠率（富集 `1.4–1.6×`），新缺陷不再反复扎堆刚修过的同一热区。
2. **治理/仪式提交税骤降**：`git log` 中纯治理/维护仪式提交占比从当前的 **`47%`** 降至 **`< 15%`**。
3. **常驻上下文体积净下降**：`AGENTS.md` + `docs/testing.md` 字节数较基准 `58.5 KB` 净减为负，且 `GLOSSARY.md` + `CODING_STANDARDS.md` 保持精瘦可读。
4. **公开面膨胀停止**：`src/core/index.ts` 新增 test-only 值导出为 **`0`**（当前基线 `107`），新增测试不再直插内部私有文件。
5. **智能体质量去虚就实**：DREAM Eval 覆盖从 `0` 补齐至全部关键失败路径；模型面改动 `100%` 带有真模型一手记录或显式 `BLOCKED` 交接命令 + 人工抽验记录；开始出现真实 `source: runtime` 失败 Trace 回流，不再长期停留在 `0`。
