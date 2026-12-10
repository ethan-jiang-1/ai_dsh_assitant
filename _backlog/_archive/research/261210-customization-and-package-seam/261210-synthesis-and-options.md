---
topic: 综合两份一手材料，对「承重原生 / 显性化 / 重构安全」三原则逐条裁决，并给出 packages/ 简化的三档候选方案与回归账
intent: 服务 261210 双包接缝与定制显性化推敲卡的方向拍板；只做裁决与方案，证据细节链回两份审计材料，不复制第二份
---

# 综合裁决：三原则证据核对与 packages/ 简化候选方案

> 证据基础：[原生能力对照](261210-dsh-native-capability-map.md)（钉住 `dsh-v0.2.2-rc.5` 逐机制 + 七域三态）· [双包接缝审计](261210-two-package-seam-audit.md)（导入图 / 镜像厚度 / 第二消费者 / 删除测试 / 五任务触面）。本材料只裁决与提方案，事实细节链回原材料。主 agent 已亲自复核删除测试三个关键事实（vitest alias、Gate 01 目录供料、core barrel 导出）。

## 一、三原则逐条裁决（诚实版）

### 原则① 承重原生 —— 已大体做到，「自研过多」不成立

- 七域三态：**4 域部分等价**（safety / roster / ifc / verify —— 原生承重「机制 / 钩子 / 载体」子面，本仓自研「策略 / 组织 / 核验」子面）；**3 域已证缺口**（knowledge / growth / brain 核心语义在钉住源码无等价物）。唯一真功能重叠 = safety 原子写 vs `fs-local` 原子写（零 DSH 依赖纯核的分层代价，设计选择）。
- 本仓 11 条既有原生断言逐条复核：10 条属实/精确化后属实，1 条（unicode61 对连续中文检索效果）部分为已标注推断（原材料 §1.13）。执行管线 / 审批 / 作用域注册表 / preset / skill / schedule / subagent / sessionController / MCP / UI 槽位全部踩在原生机制上。
- 剩余原生增量**小且有条件**：`fs-observation-policy`、`compaction-image-offload`（低成本补强）；settings volatile 表单（`activePack` 进原生 Settings 页——原生 Settings 并未整体隐藏，用户仍可改 `selectedDefault`/`locale`/`transcriptView`；Owner 已按「单一定制入口」产品取舍否决，见收口卡）；`agent-team` / `workflow` / Creator 是路线级、需人拍板。
- **裁决**：不要把「承重原生」当削减自研的大杠杆——证据说自研大多正当（10 条已证缺口清单见原材料 §5）。原则①的剩余空间是少量补强，不是重写。

### 原则② 显性化 —— 写触面高度声明式，字段机器可读性待补；缺口在代码导航与机器可读

- 席位级定制 5 任务全 1–5 文件**纯声明式、零代码、零跨包、2 跳入口、零成本 CLI**（原材料 §⑤）。这块已经好，不要重做。
- 真缺口：
  - (a) **代码改动入口链重**：10 份文档 / 535 行 + ADR 三步才到第一行代码（原材料 §6.1）；
  - (b) **声明面无机器可读 JSON Schema**：字段知识埋在 core 类型 + 手写校验器 + 指南 + 实例，Agent 无 `$schema` 可消费；
  - (c) **无面向 Agent 的定制技能**：`.agents/skills/` 全是维护工作流；
  - (d) **规则 6「≥3 文件先立卡」对纯数据编辑措辞歧义**（「源码」是否含声明式 YAML/MD）；
  - (e) **文档漂移与过时叙述**：`packages/README.md:37` knowledge 消费方指错文件；`presets.md:30` 席位私有技能 rank 400 与代码 `SEAT_LOCAL_SKILL_RANK = 260` 不符；「极薄适配层 / 千行级纯核 / 不认识 DSH」与测量事实不符。
- **裁决**：显性化杠杆 = 给已经好的数据面补「机器可读 schema + 一跳技能 + 规则澄清」，并把代码基础设施的边界讲清 / 简化。不是重做数据面。

### 原则③ 重构安全 —— 已有资产正好兜住，结构重构必须金样零 diff

- 表征网：台阶 5 金样（`prompt-and-schema-snapshot` 单轮五面 + `scenario-transcript` 四条多轮归一化不动点）+ 台阶 4 REAL composition + 世界断言（磁盘 `Mb == 0`）。
- 负控不许搬家 / 削弱：`gate-sampling` 23 探针留默认地板；[2026-12-09 拆车道否决](../../../notes/rejected/testing/2026-12-09-test-lane-split-for-probe-harness.md) 是前车之鉴（凭冷启动假象重构测试资产被 A/B 证伪）。
- **裁决**：纯结构重构（合并包 / 移逻辑）的验收 = **金样逐字节零 diff + 负控仍红 + 持久态合同不变**。这是「改结构不改行为」的客观证明，杜绝「后期不断找 bug」。

## 二、核心裁决：哪条接缝该留、哪条该收

| 接缝 | 裁决 | 依据 |
|---|---|---|
| 模块级（core 接口） | **真且深，保留** | ports 状态机（rotation）/ pack 编译校验 / IFC 决策 / 核验算法，`tests/core/` 纯 Node 可测（审计 §③） |
| 包级物理（双包） | **假想接缝，收回成本** | 唯一运行时适配器；承诺的 IM / 控制面第二消费者零代码零提案（审计 §③） |
| 「极薄宿主」 | **总量不成立** | host ≈ core 体量；`dirOwners` / 记忆三分支 / 轮转重试 / scope 仲裁等可入核算法仍住 host，`rotation.ts` 已证 ports 模式可行（审计 §②） |
| 「纯核不认识 DSH」 | **仅导入级真实** | preset ID / 工具名表 / schedule 线格式 / session 概念已渗漏入核（审计 §1.4） |

## 三、候选方案（三档，按结构风险递增）

### 方案甲 · 显性化补强（零结构风险）

1. 给 `seat.yaml` / `pack.yaml` / `index.yaml` 出**机器可读 JSON Schema**（从 core 类型 / 校验器单一真源生成，避免双事实源），`seat.yaml` 顶挂 `$schema`。
2. 新增 `.agents/skills/cabinet-customization` 技能：一跳给 Agent 声明面 + 5 任务配方 + `cabinet:validate` 闭环 + 安全红线指针。
3. 澄清规则 6：纯声明式数据编辑（`packs/` / `presets/` 的 YAML/MD）豁免「≥3 文件先立卡」，措辞收紧为「源码」。
4. 修文档漂移 + 过时叙述（`packages/README.md:37` knowledge 行；`presets.md:30` 席位私有技能 rank 400→260；「极薄 / 千行级 / 不认识 DSH」改为测量事实）。
5. （条件）少量原生补强：`fs-observation-policy` / `compaction-image-offload` 评估挂载；settings volatile 与零混淆 UX 取舍交人拍板。

- **触面 / 风险**：纯增量文档 / schema / 技能 + 极小 config；不动包结构、不动运行时逻辑。金样零 diff 自然成立。
- **保留不变量**：全部。**代价**：小。**局限**：不解决「双包界限不清」的根。

### 方案乙 · 单包合并（有界结构重构，推荐目标）

甲 + 把 `cabinet-core` 并入 `dsh-smart-assistant/src/core/`，**目录接缝替代包接缝**。**执行变体二选一（S1 首步 spike 定，H1）**：① host 改相对导入（审计 §④ 已分析，29 处导入改写计入 blast radius）；② 保留 `cabinet-core` 内部别名重指（host/client 零改，但 tsdown/dts 解析与 Gate 12 语义须先验证）：

- Gate 01 目录化（`coreDir` → `src/core/`）；**新增目录级 barrel 守卫**（host 只能走 `src/core/index.ts`，禁直插内部）补回唯一真实损失。
- 退役 Gate 12 空转条款 + `tsdown` `alwaysBundle` / `dts.resolve` 内联 + 版本锁步 + workspace / private 簿记。
- vitest alias 重指 `src/core/index.ts` = **alias 解析的测试文件零改**（8 个相对导入测试 + `tests/tsconfig.json` 仍需有界路径改写）；core 独立严格 tsconfig 保留为 `tsconfig.core.json`（严格旗标逐字不变 + 根 typecheck 仍跑 core 独立程序）。
- 约 10–15 个门禁 / 配置 / 测试文件有界路径改写（审计 §4.6 估计；**主 agent 实测 blast radius 约 30+**，含门禁 6a/7b/12/01 + 路径键控指纹基线 + 负控夹具 + ~8 相对导入测试 + gen-paths/release-smoke/export-dist，见收口卡 `## 执行判断`）。

- **触面 / 风险**：结构-only，无运行时逻辑改动 → 验收 = 金样零 diff + 负控仍红 + `release-smoke` / `built-esm` 仍绿。dts 共享程序模式防 OOM（V2 负知识）。
- **保留不变量**：三档物理隔离、原生 `ui-sidebar`、零第三方重包、持久态合同、纯核可测性（目录门禁守）。
- **代价**：一次性有界重构；「第二消费者就绪」期权归零（今天价值本就为零）。
- **治理**：落地后写新 `implemented/` note 取代 V2 切代 note 的「双包物理分层」aspect（动机「IM / 控制面复用」被实证未兑现），互链；**不复活任何 rejected 路线**。

### 方案丙 · 镜像净化（可选后续，独立切片）

乙 + 把 host 侧可移植领域算法按 `rotation` ports 模式入核（`dirOwners` 仲裁 / 记忆三分支 / 轮转重试 / scope 仲裁），让 host 真正薄、功能纵向局部性更好。

- **触面 / 风险**：每移一块 = 行为保持重构，各自金样零 diff + 失败矩阵负控；逐片落锚点。
- **代价**：中。**收益**：「极薄宿主」名实相符 + Agent 改一个功能少跨层。
- **建议**：乙落地稳定后按需逐片做，不与乙同批。

## 四、回归安全策略（原则③落地，适用于乙 / 丙）

1. **先织网后动结构**：移动任何代码前，确认台阶 5 金样 + 台阶 4 composition + 世界断言覆盖受影响面；缺口先补表征测试（characterization），再重构。
2. **结构-only 切片**：每片只搬位置 / 改导入路径，不改逻辑；金样零 diff 是该片验收硬门。
3. **负控不动**：`gate-sampling` 23 探针 + 各门禁负例留默认地板；新增目录门禁必配 `tests/checks/` 红测（prove-it-red）。
4. **持久态不变**：`data-model.md` 文件格式 / 状态主权 / 6 步轮转 / 消息源 kind / 克隆剥离 / `.pack-lock` 幂等，重读磁盘 `Mb == 0`。
5. **绞杀者节奏**：每片代码 + 测试 + 合同同 diff，跑满台阶落提交锚点；死路回退留负知识 note。绝不 big-bang。

## 五、待拍板

> **拍板结果（2026-12-10）**：维护者选定**方案乙**，原生条件项委托 Owner 裁决（settings volatile / team / workflow / Creator 不采纳，fs-observation / image-offload 延后）。实施收口卡见 [261210](../settled_issues/261210-package-seam-and-customization-surface.md)（待落地，含评审记录）。下文为拍板前候选记录。

- **方向**：甲（零结构风险）/ 乙（合并，推荐）/ 丙（合并 + 镜像净化）/ 仅收研究结论暂不实施。
- **条件项**：settings volatile 与零混淆 UX 取舍；team / workflow / Creator 路线级是否评估。
- 实施另行立收口卡；本卡不授权实施。
