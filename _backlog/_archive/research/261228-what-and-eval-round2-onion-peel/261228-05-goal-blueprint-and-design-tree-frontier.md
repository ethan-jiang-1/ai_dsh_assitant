---
topic: 第二轮剥洋葱总纲：五条深层真相、Wave A–E `/goal` 实施蓝图、`Q1`–`Q6` 前沿拍板清单与 30 天成效标尺
intent: 将四路一手源码审计收敛为可由人类一次拍板、随后交由 `/goal` 按小切片稳步推进的高置信度治本路线图
---

# Goal 蓝图与 Design-Tree Frontier 拍板清单

> 本篇只定 What、顺序、边界与可证伪标尺，不构成自动实施授权；对应活跃总纲卡见 [261228-what-and-eval-round2-structural-overhaul.md](../../settled_issues/261228-what-and-eval-round2-structural-overhaul.md)。

## 一、五条深层真相如何统一解释「四大病根」

| 用户的四大痛点 | 第二轮剥洋葱证实的深层根因 | 为什么第一轮没根治 |
|---|---|---|
| **硬功夫没做对** | `src/core/index.ts` 752 符号中 `54.3%` 非生产导出泄露；7 族解析器（M6）与 9 处双投影（M8）未收口；`commitMatter` 10/17 无锁写与 6 套各自为政的锁（M7/M9）；`service.ts` / `roster-bridge.ts` / `verify-tool.ts` / `cabinet-panel.tsx` 混合多责 | 第一轮仅对 `state-and-seat.ts` 做了文件级浅拆分（净增 49 行），未建事务存储原语，也未动 `src/core` 巨型 barrel |
| **流程没做对** | `49/67` 宿主测试跑在伪造字段的共享 harness 上；单文件 TDD 预检吃光 `2s` 预算；`_backlog/methods/`（77.9 KB）仍指向旧 fork、常驻规则链 `>37 KB`、12 skill 全常驻；防线与元测试达产品 `65.9%` 且呈 `M1`/`M12` 自噬 | 第一轮仅瘦身了 `AGENTS.md` 与 `docs/testing.md`，未触碰假桩 harness、慢速预检、`methods/` 冲突与合同 `66.2 KB` 实现缓存 |
| **下笔改代码思路没做对** | `40–54` 文件巨型批次提交 + 同源作者测试 + 散文替代代码校验（Rule 6、watch 清单）+ 修复只打单点漏掉邻格（`50%` 返工回引旧卡），`80%` 非批次修复波及 `>=3` 个 `src/` 文件 | 缺单切片提交纪律、缺 `Design It Twice` / `Expand–Contract` 与 `<2s` 先红后绿循环，导致 `7dbd19a` + `bdae696` 仍在提交前爆出 17 处缺陷 |
| **智能体质量思路没想对** | `checks/eval/` 仅 `1/41` 多轮，2 组为戏台型假安心，`remember_preference`/`revise_memory`/`read_document` 零正例，9/13 提示注入面零覆盖；`HEAD` `--audit-only` 已红且 `minPassPowerK: 1` 拒收自身 clean live 结果；`service.ts:1484` 与 `workflow-routes.ts:141` 存现态提示词缺陷 | 第一轮只补了 DREAM 4 例与 2 个 LLM Seam，未修复戏台套件、分层门限、`BLOCKED` 一键交接及 `runtime` Trace 回流 |

## 二、六支柱目标北极星与反巨型提交铁律

1. **真接缝 + `<2s` 红绿环**：高危宿主测试用真 `SessionController` + SQLite `SessionQueryEngine`；单文件纯核 TDD `<2s` 直跑。
2. **单一事实源与深模块**：M6/M8 收口进 `src/shared/`，M7/M9 收口进事务存储原语，上帝对象按真职责拆分，`src/core` 缩为按域小入口。
3. **诚实且无戏台的 Layer 3 评测**：消灭假安全套件，零覆盖关键工具补齐，分层门限生效，缺 Key 必出结构化 `BLOCKED` + 可复制一键命令 + 人工抽验指引。
4. **干净无冗余的 Agent 环境**：切除旧 fork 包装、重复规则、合同实现符号缓存与无效常驻 skill 税，搭好 Gate-14 安全的全局 Matt Pocock 技能桥。
5. **高 ROI 治理内环**：不删安全硬门，但把 600s 采样与重型元检查移出日常内环（保留于 CI/收尾门）。
6. **硬切片执行纪律**：每片控制在 **单个 fresh context 可独立验收**；每片先定公开 seam 与权衡、跑通先红后绿、过 fresh-context 双轴审查（高危面叠 4 枪证伪）；高杠杆接口重切必先跑 `Design It Twice`（≥3 套互斥方案，人拍板再改码）；广域导出迁移必走 `Expand–Contract`。

## 三、Wave A–E 分波演进路线（`Blocked by` 与 `Done when`）

### Wave A · 止血与诚实基线（Blocked by: `Q1`, `Q6`）
- **范围**：修复 4 处已核实现态缺陷（`state-route.ts` 顶层 `agentPreset` 读取、`service.ts:1484` 客厅 `cabinet_ask` 矛盾、`workflow-routes.ts:141` 硬编码示范席位、`data-model.md` `SQLite v3 → Schema v5` 活漂移；`commitMatter` 并发根治入 Wave C2，此处可先封最急缺口或按 `Q6` 直接衔接）；修复 `checks/eval/` 分层 `acceptance`、结构化 `BLOCKED` + 可跑命令 + `human-sampling-checklist.md` 提示，并将 `unrelated_negative_controls` 迁到真实 `cabinet-host`、`compaction_and_chaos` 改为真正触发压缩的多轮场景。
- **Done when**：每处修复均带先红后绿确定性回归测试；`--audit-only`（如未获 live Key 刷新 pin，则明确报失鲜原因而非假绿）及 `noop` FAIL / `replay` PASS 全部核实，无戏台套件。

### Wave B · `<2s` Tight Red Loop 与真控制器测试底座（Blocked by: `Q3`）
- **范围**：新增绕开全量构建与整仓 AST 预检的单文件 TDD 入口（如 `pnpm tdd <file>`，保留完整 `pnpm test` / `pnpm check:ci` 守卫不变）；在真实 `SessionController` + SQLite `SessionQueryEngine` 底座上补齐高危 M2/M7/M9 宿主测试矩阵，消除 `real-cabinet-harness.ts` 伪造的 `SessionSummary.agentPreset` 并修正 `route-test-calls.ts` 失实注释；替换 5 处已查实的同义反复测试（`headless.patch.yml` 自比、`PATH_PROP_RE`、`growth-action-parity` 双端自回显等）并合并重复的 `i18n`/`localization` 测试；将 `gate-sampling.test.ts`（600s）移出日常内环保留于 CI。
- **Done when**：单文件纯核 TDD 实测 `<2s`；高危测试在真 `ArchivedSessionGate` / 真实 `SessionSummary` / 真实 SQLite 上先红后绿验证；5 处同义反复断言全部被独立事实源断言替换。

### Wave C · L1 深模块结构重切（Blocked by: Wave B, `Q2`）
- **C1（M6/M8 收口进 `src/shared/`）**：统一 6 套围栏扫描器、删 `reader-model.ts` 重复注释剥离器、统一 frontmatter/引用（修 `verify/reader.ts` 漏跳围栏）/`~/` 展开/URL 守卫、合并承诺与记忆占位/溯源匹配、删死漂移 `isMatterAwaitingPrincipal` 与 `BULLET_HEADING_RE` 分叉。
- **C2（M7/M9 事务原语与席位管理）**：**先跑 `Design It Twice`（≥3 套互斥方案）经人类拍板** → 落地 `KeyedSerialQueue` + `LedgerStore<T>` 抽象（吸收 `MemoryWriteFacade` 成功范式），让 `MatterStore` 独占 `matters.json` + 中心化 `status !== 'archived'` 不变量（清零 10 处无锁写与 `GET` 写盘副作用）；将事务性席位管理迁出 `state-and-seat.ts`、吸收 `seat-mutation-policy.ts` 浅抽屉并清掉重导出垫片；修掉 `persistDispatches` 吞错误与异步写未接入 teardown drain。
- **C3（上帝对象按职责瘦身）**：保护真深模块（`dream-coordinator`、`ifc-hooks`、`memory-write-facade`）；拆分 `verify-tool.ts`（5 个独立工具模块）、`roster-bridge.ts`（去 32 行转发器、迁回 `openMatter` 工具与 effort 同步、解 4 向循环回调）、`service.ts`（拆出会话拓扑与扩展注册表）、`brain-hooks.ts`（迁出 Stage-2 熔断回 IFC）及 `cabinet-panel.tsx`（拆 3 页签组件 + `DeskRelocateCard`）。
- **C4（`Expand–Contract` 重切 `src/core` 域小入口）**：把基础词表与路径叶函数下沉零依赖模块，建立 8 个域小入口 + `core/cli.ts`，同步更新 Gate 01 并完成 `Pass → Fail → Pass` 负控验证，渐进迁移测试并删除泄露的死/纯内部导出。
- **Done when**：每子波经独立小切片提交并保持 `pnpm check` 绿；无锁 `commitMatter` 清零、`src/core` 非生产公开导出显著下降、2 条类型环归零。

### Wave D · Layer 3 智能体质量深化与 Track C 消融（Blocked by: Wave A, `Q4`）
- **范围**：补齐 `remember_preference`（正例+冲突冻结）、`revise_memory`、`read_document`、`desk-inbox`、`verify_deliverable` 故障恢复、`capability_growth` 失败路径与 `dream` 注入防护 Eval；补齐 `EVAL_PROMPT_WATCH_PATHS` 遗漏文件；将 `tests/live/` 缺凭据改为明示 `BLOCKED` 与可跑命令；建立 `pnpm diagnose` → 脱敏错题 → `checks/eval/cases/` 回流规程；在具备真实 Key 时刷新全量 `pins.prompt_sha`，并对 `decision-routing`、长工具描述与三层 `Probing honesty` 拐杖跑 Track C（`repeat >= 10`、`--gate-mode non-inferiority`、盲审对），无 Key 时显式 `BLOCKED` 交一键命令。
- **Done when**：核心工具与关键注入面零全盲；真模型 live 报告完整落盘（或明确 `BLOCKED` 交接），无未消融提示词删减。

### Wave E · Agent 环境大清理与全局技能桥（Blocked by: `Q5`）
- **范围**：退役/瘦身 `_backlog/methods/`（消除指向旧 fork `ethan-jiang-1/skills@fad9000` 的冲突与 7 份孤儿包装）；合并 5 处重叠的 note 收件文档与重复的 `_backlog/` 规则、删 Round-8 死表与 `AGENTS.md` 明标「非硬规则」的 no-op；将 `docs/contracts/*.md` 蒸馏回耐久 Behavioral What（清除内部符号与 `BUG-NNN` 考古，保留 Gate 8 校核的覆盖台账）；按 `writing-for-agents` 把部分 `.agents/skills/` 设为 `disable-model-invocation: true` 并补二元 `Done when`；建立 **Gate-14 安全** 的全局 Matt Pocock 技能桥（放根 `AGENTS.md` / `.agents/` 侧，绝不在 `docs/` 回链 `_backlog/`）；并呈报一份人类勾选的 `retro` 候选清单决定 Gate 13–16 与 `backlog-gc` 后续是否冻结/精简。
- **Done when**：`_backlog/` + `AGENTS.md` + `docs/contracts/` 净字节大幅下降且 Gate 13–16 全绿；零陈旧外部 fork 链接；零 Gate 14 违规。

## 四、Design-Tree Frontier：`Q1`–`Q6` 待人类拍板

| # | 问题（Decision） | 选项 | 推荐 |
|---|---|---|---|
| **Q1** | `/goal` 推进范围与顺序 | 全量 Wave A → B → C → D → E / 仅 Wave A+B+C / 仅 Wave A | **推荐全量 Wave A → E**（单波独立验收，遇需人拍板或无 Key 时如实停驻） |
| **Q2** | Wave C 深模块结构重切深度 | 全做 C1–C4 / 仅做 C1+C2 | **推荐全做 C1–C4**（C2 前必过 `Design It Twice` 由人拍板接口，C4 走 `Expand–Contract`） |
| **Q3** | 测试内环速度与重型门禁分层 | 新增 `<2s` 单文件 `pnpm tdd` + 真 Controller/SQLite 底座 + `gate-sampling` 移出日常内环保留于 CI / 维持现状 | **推荐前者**（不减负控保护，只释放日常红绿环速度） |
| **Q4** | Layer 3 分层门限与 Track C 消融授权 | 红线 `1.0` / 合成提升 `0.80` + 补齐缺口 Eval + 授权 Track C 消融（无 Key `BLOCKED`） / 仅补缺口不做消融 | **推荐前者**（严守 `repeat >= 10` 非劣效底线） |
| **Q5** | 工作流文档大清理与全局技能桥 | 退役/瘦身 `_backlog/methods/`、去重 `_backlog/`、蒸馏合同、拆开 `.agents/skills/` 触发面、建 Gate-14 安全技能桥 / 保持现状 | **推荐前者**（彻底切除死包装、旧 fork 冲突与多重税） |
| **Q6** | 本轮核实的 4 处现态缺陷处置 | 在 Wave A 直接修掉并配回归测（不另建卡） / 先按 `report-bug` 建 `BUG-1121`–`BUG-1124` | **推荐直接进 Wave A 修掉**（若暂不开工 Wave A，立即建卡留档） |

## 五、可证伪的 30 天 / 5 切片成效标尺（Kill Criteria）

| 指标 | `HEAD bdae696` 基线 | 目标（满 30 天或 5 个真实切片） | 核验方式 |
|---|---|---|---|
| 非批次 `fix:` 波及 `>=3` 个 `src/` 文件占比 | `80%` | `< 40%` | `git log` 统计 |
| 返工自我重叠率 | `63%–72%`（富集 `1.4–1.6×`） | 明显降至接近随机基线 | `mistake:classes` 复算 |
| `src/core` 公开导出中非生产/死导出占比 | `54.3%`（`408/752`） | `< 20%`（零 test-only 泄露） | TS Compiler API 审计脚本 |
| 无锁 `commitMatter` 调用点 | `10 / 17` | **`0`** | 源码核查 + 并发单测 |
| 单文件纯核 TDD 墙钟 | `1.96s–3.90s`（预检未进 worker） | **`< 2s` 跑完断言** | 计时实测 |
| 宿主真 `SessionController` + SQLite 覆盖 | `1 / 67` 文件 | 全部高危 M2/M7/M9 规格覆盖 | `tests/host/` 清单 |
| `checks/eval/` 多轮与零覆盖关键工具 | `1/41` 多轮；3 工具零正例 | 核心工具 `0` 盲区；零戏台套件 | `suite.yaml` + `--mode live` / `BLOCKED` |
| 真实 `source: runtime` 失败 Trace 回流 | `0 / 450` | `>= 1` 条真实运行态 Trace 入库 | `_backlog/bugs/` + `checks/eval/cases/` |
| `docs/contracts/` + `_backlog/` 核心链体积 | 合同 `66.2 KB` + 工作流链 `>37 KB` + `methods/` `77.9 KB` | 净降 `>= 40%`，零旧 fork 冲突 | `wc -c` + Gate 13–16 |

## 六、如何启动 `/goal`

`/goal` 是仅人类可发起的斜杠命令。拍板 `Q1`–`Q6` 后，可直接发送类似指令启动长程推进：

```text
/goal 按 _backlog/issues/261228-what-and-eval-round2-structural-overhaul.md 与已确认的 Q1–Q6 依次推进 Wave A–E：每片控制在单个 fresh context 小提交、先红后绿、独立 Spec×Standards 双轴审查（高危面叠加 4 枪证伪）；Wave C2 接口先做 Design It Twice 停下让我拍板；涉及真实模型 --mode live 无 Key 则显式 BLOCKED 交一键命令；严禁触碰 vendor/dsh/。
```
