---
topic: 本仓历史 BUG 复盘与「硬功夫 / 流程 / 下笔思路 / 智能体质量」四维病灶体检
intent: 用本仓实测指标还原 1,120 张缺陷与 12 类全破熔断的真实成因，并诚实复盘前三次方法论消化（261226-deep-modules / 261226-shape-data-and-evals / 261227-prose-hygiene）为何仍未带来根本改观
---

# 本仓历史 BUG 复盘与四维病灶体检

> 快照基准：HEAD `0255a5b`（2026-12-28），所有数字均为当日对本仓实跑命令与源码统计所得。

## 一、实测体检总表

| 维度 | 实测数字 | 出处 / 信号 |
|---|---|---|
| 历史缺陷总量 | 已分配至 `BUG-1120`（`Next BUG ID = 1121`）；`_archive/ledger.json` 冷水位 `605`、盘上 `fixed_bugs/` `514` 张、`suspended_bugs/` `3` 张 | `_backlog/bugs/README.md` 与 `_archive/` |
| 近期集中爆发 | R1–R8（2026-12-20 至 12-25）登记 `414` 张（R1 `43`、R2 `27`、R3 `33`、R4 `74`、R5 `35`、R6 `73`、R7 `58`、R8 `71`）；随后 12-25 至 12-27 又新增 `BUG-1085`–`BUG-1120`（`36` 张） | 缺陷归档与 git 提交史 |
| 错误类别熔断 | `pnpm mistake:classes` 计入 `BUG-1013` 水位线后 `204` 条声明：**M1–M12 全部 12 类爆穿熔断阈值 3** | [错误类别注册表](../../../ledgers/mistake-classes.md) |
| 规则账本 vs 产品现实 | `pnpm rule:enforcement` 报 `25 rules · 0 unenforced-and-recurring · 12 partial`（账本绿了，12 类产品缺陷全红） | [规则 ↔ 强制器对照表](../../../ledgers/rule-enforcement.md) |
| 设施 / 产品代码比例 | 生产源码 `src/` `147` 文件 / `67,614` 行（`core` `25,503`、`host` `21,947`、`client` `19,105`、`shared` `1,059`）vs `checks/` `22,697` + `probes/` `10,486` + `tests/` `85,217`（仅测门禁的 `tests/checks/` 就占 `51` 文件 / `15,668` 行）+ `tools/` `12,606` = **`131,006` 行（~1.94:1）** | 全仓行数统计 |
| 静态门禁对产品缺陷发现率 | R1–R7 17 道静态门禁对 `343` 张产品缺陷发现率为 **0%**（`source: gate` 的 16 张全是门禁自身的假绿与绕过） | [错误类别注册表 Note](../../../../notes/implemented/testing/2026-12-23-mistake-class-registry-and-class-ratchets.md) |
| 近 100 次提交构成 | `38 chore / 24 fix / 18 docs / 9 refactor / 9 feat / 2 test`，其中 **`47%`（47/100）** 为纯治理/维护仪式（`chore(dist\|eval\|release\|backlog\|governance\|hygiene)` 与 `docs(backlog\|governance)`） | `git log -n 100` |
| 全史改频 Top 6 文件 | `_backlog/bugs/README.md` (`161`)、`_backlog/issues/README.md` (`160`)、`_archive/settled_issues/README.md` (`132`)、`_archive/fixed_bugs/README.md` (`108`)、`_backlog/research/README.md` (`90`)、`_dist/安装手册.md` (`76`)——无一是产品源码；治理文档 `docs/testing.md` (`64`)、`docs/policy.md` (`63`)、`AGENTS.md` (`51`) 紧随其后 | `git log --name-only` |
| 常驻文档体积 vs 缺失真源 | 11 份核心文档合计 **`183 KB`**（`docs/testing.md` `44.5 KB`、`security.md` `21.8 KB`、`product.md` `20.5 KB`、`policy.md` `17.4 KB`、`AGENTS.md` `14.0 KB` 等），但 **`GLOSSARY.md` = 0、`CODING_STANDARDS.md` = 0** | 仓根与 `docs/` 实测 |
| 超千行源码与公开面膨胀 | `src/` 中 **`18` 个文件超过 `1,000` 行**；`core/index.ts` 通过 60+ `export *` 暴露 **`653` 个符号（`471` 值导出）**，仅 `252` 个被生产代码使用，**`107` 个（23%）纯粹只被 `tests/` 调用**（另有 `96` 个仅 core 内部使用） | 导出消费静态审计 |
| 测试对内部实现的耦合 | `tests/host/` **`36/71`** 文件、`tests/client/` **`25/28`** 文件直插 `src/host/*` / `src/client/*` 内部文件 | `tests/` 导入扫描 |
| `src/` 近 200 次改频热点 | `host/routes/state-and-seat.ts` (`47`)、`host/service.ts` (`41`)、`host/growth-coordinator.ts` (`34`)、`host/roster-bridge.ts` (`33`)、`host/ifc-hooks.ts` / `host/brain-hooks.ts` / `client/contract/api.ts` (各 `31`) | `git log -n 200` |
| 智能体质量面覆盖 | [checks/eval/](../../../../checks/eval/README.md) 共 `37` 条用例（10 套件）；[dream-coordinator.ts](../../../../packages/dsh-smart-assistant/src/host/dream-coordinator.ts) 内联 `llm.prepareCall` 却有 **`0` 条** Eval 用例；[brain-hooks.ts](../../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts) 内联后台巩固 LLM 调用仅有 `4` 条浅用例（见 [cluster_memory_reflection.yaml](../../../../checks/eval/cases/cluster_memory_reflection.yaml)）；R8 `source: runtime = 0`（无真实运行态失败 Trace 回流） | `checks/eval/cases/` 与源码扫描 |

### `pnpm mistake:classes` 爆熔断明细（BUG-1013 水位线后，熔断阈值 = 3）

| 排名 | 类别 | 盘上声明数 | 倍数（÷3） |
|---:|---|---:|---:|
| 1 | `M8` 双投影/SSOT 漂移 | `35` | `11.7×` |
| 2 | `M9` 时序/生命周期/撤销/重试副作用 | `27` | `9.0×` |
| 3 | `M1` 门禁/评测/发布扫描自身假绿·绕过·fail-open | `26` | `8.7×` |
| 4 | `M6` ParseGap：解析分歧/正则不全/围栏 | `19` | `6.3×` |
| 5 | `M12` 测试自身：断言锁错行为/夹具漂移/跳过 | `18` | `6.0×` |
| 6 | `M11` UI 错误态/可访问性/本地化 | `16` | `5.3×` |
| 7 | `M4` 损坏账本/解析失败 fail-open 静默回落 | `14` | `4.7×` |
| 8 | `M5` 表示变体：大小写/编码/别名/全半角/归一化 | `13` | `4.3×` |
| 9 | `M7` 并发/竞态/乱序/二次进入/乐观锁 | `13` | `4.3×` |
| 10 | `M2` 机密/污点/隔离/越权/SSRF | `9` | `3.0×` |
| 11 | `M3` 路径围栏：软链/包含校验/穿越/逃逸 | `7` | `2.3×` |
| 12 | `M10` 截断/上限/预算/无界读 | `6` | `2.0×` |

> **关键读法**：`M8`（35）、`M9`（27）、`M1`（26）合起来就压倒了纯安全类（`M2` 9 + `M3` 7）；基础设施自身缺陷（`M1` 26 + `M12` 18 = `44` 条声明）甚至超过了 `M2+M3+M4+M10` 之和（`36` 条）。

## 二、四维病灶深度解剖

### 病灶 1：硬功夫没做对（大文件、巨型 Barrel 与漏看的视角盲区）

前次研究 [261226-02-hotspot-scan-and-method-fit.md](../261226-deep-modules-and-layout/261226-02-hotspot-scan-and-method-fit.md) 得出了“0 个深模块深化候选”，原因在于它只用「有没有可合并的碎小文件（shallow cluster）」作过滤器，漏掉了另一端更致命的泥球病灶：

- **God Service 与超千行并发核**：`src/` 里有 `18` 个文件超过 `1,000` 行，前排正是最常出 Bug 的并发与路由中枢：[dispatch-coordinator.ts](../../../../packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts) (`1,782`)、[service.ts](../../../../packages/dsh-smart-assistant/src/host/service.ts) (`1,733` 行 / `82` 公共方法)、`growth-coordinator.ts` (`1,412`)、`pack.ts` (`1,377`)、`verify-tool.ts` (`1,370`)、[dream-coordinator.ts](../../../../packages/dsh-smart-assistant/src/host/dream-coordinator.ts) (`1,284`)、`matter-coordinator.ts` (`1,283`)、`cabinet-panel.tsx` (`1,272`)、[roster-bridge.ts](../../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts) (`1,193` 行 / `43` 公共方法)、`ifc-hooks.ts` (`1,171`)、`host-fs-gateway.ts` (`1,134`)、[brain-hooks.ts](../../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts) (`1,129`)。大到单个函数跨数百行，必然引发 `M9`（时序/生命周期 = 27）与 `M7`（并发/竞态 = 13）。
- **巨型 `export *` Barrel 泄漏内部实现**：[core/index.ts](../../../../packages/dsh-smart-assistant/src/core/index.ts) 用 60+ 行 `export *` 导出 `653` 个符号（`471` 值导出），其中 `107` 个（23%）纯粹只被 `tests/` 调用。测试为了测内部 helper 迫使公开面不断膨胀，直接违背 *The Interface Is the Test Surface*。
- **跨层双投影与脆弱内部测试**：`M8`（双投影/SSOT 漂移）以 `35` 条声明高居榜首；同时 `tests/host/` `36/71`、`tests/client/` `25/28` 直插内部文件，重切一次实现就会震碎几十个测试文件，迫使维护者退回到“打最小补丁保绿”。

### 病灶 2：流程没做对（左端缺 What 对齐、中段仪式税过重、右端缺结构轴审查）

拿 `06-what-and-eval-not-how` 的「左对齐 What & Seam、中放手 How、右隔离裁判 + 减法复盘」对照本仓现状，三段全部错位：

- **左端失位**：没有 `GLOSSARY.md`，没有需求开工前的 Design-Tree Frontier 追问，没有详尽的失败路径 User Stories，也缺乏复杂状态机/UI 拍板前的一次性原型。原本应写清 Behavioral What 的 4 份薄合同（[product.md](../../../../docs/contracts/product.md) `20.5 KB`、[security.md](../../../../docs/contracts/security.md) `21.8 KB`、[data-model.md](../../../../docs/contracts/data-model.md) `15.1 KB` 等）已经膨胀成塞满内部函数名、具体参数键与历次修复括号（如 `BUG-xxx`）的实现流水账，注意力预算被彻底稀释。
- **中段重流程税**：叠加了五道门状态机、高频双索引同步、4 个连 [commit-evidence.ts](../../../../tools/maintenance/commit-evidence.ts) 自己都明确承认“任何人都能手写伪造（a trailer is writable by anyone）”的 commit trailer（`Adversarial-Review:` / `Contract:` / `Card:` / `Class-Premise:`），结果近 `100` 次提交里有 **`47%`** 消耗在 `dist` 手册刷新、eval SHA pin 同步、backlog 关单/归档与治理修补上——真正写功能仅 `9%`、补测试仅 `2%`。
- **右端审查偏科且缺减法复盘**：既有 [commit-adversarial-review](../../../../.agents/skills/commit-adversarial-review/SKILL.md) 擅长高危面找安全/并发 bug，但仓内没有 `CODING_STANDARDS.md`，也没有把 **Spec 轴 × Standards 轴（+12 条 Fowler 坏味道）** 物理隔离并行审查。每次复盘都倾向“再加一条规则/棘轮/基线”，几乎从未拆除低 ROI 检查或删掉 `docs/testing.md`（`44.5 KB`）里的历史沉积。

### 病灶 3：下笔改代码思路没做对（补丁叠加、缺必红循环、熔断器空转）

- **运动式批量扫 bug 替代根本重构**：R1–R8 集中制造了 `414` 张卡（R8 中 `36/71` 是纯静态读码 `audit`），大量修复是以“最小 diff 关掉当前这张卡”的方式叠加在热点上。[错误类别注册表 Note](../../../../notes/implemented/testing/2026-12-23-mistake-class-registry-and-class-ratchets.md) 的取证表明：修复把缺陷压回自己的表面，生产源码重叠率达 **`63% / 63% / 72%`**（随机基线 `40% / 43% / 50%`，富集 `1.4–1.6×`）。
- **缺紧反馈环与垂直切片 TDD**：遇缺陷时缺少 `tight-red-loop-debugging`（先造 2 秒确定性必红信号，再猜根因）；加功能时缺少大改前 Prefactoring、Seam-First 垂直切片 TDD 与 *Replace, Don't Layer*。
- **熔断器沦为警告噪音**：12 类全部爆穿阈值 `3`（最高 `M8=35`，`11.7×`），但 `pnpm mistake:classes` 仍只是打印 12 行 warning 后照样退出 `0`；`Class-Premise:` 成了可填写的通行证，未能真正阻止同一根因继续打局部补丁。

### 病灶 4：智能体质量思路根本没想对（三层混杂、无 LLM Seam、Replay 冒充 Eval）

拿 `06-what-and-eval-not-how/what-to-evaluate-ai.md` 逐项照镜子，核心错位有三点：

- **确定性逻辑 / 编排接线 / 模型行为三层混拧**：本仓已经把 Layer 2（`dsh-llm-replay` + `RealCabinetHarness` + `cdp:journeys` J1–J12）做到了极高水准，却长期把 `--mode replay`（只证明接线不掉链）和 `chore(eval)` 刷 [suite.yaml](../../../../checks/eval/suite.yaml) 的 SHA pin 当成日常“智能体质量有保障”的心理安慰剂；而真正的 Layer 3（模型概率行为回归）被边缘化成“缺 Key 就跳过 / 刷 pin 过关”。
- **模型调用未关进 SDK 风格具名 Seam 远侧**：[dream-coordinator.ts](../../../../packages/dsh-smart-assistant/src/host/dream-coordinator.ts) 直接内联 `llm.prepareCall` + `stream`，对应 **`0` 条** Eval 用例；[brain-hooks.ts](../../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts) 内联后台记忆巩固调用，仅有 `4` 条极其浅层的 [cluster_memory_reflection.yaml](../../../../checks/eval/cases/cluster_memory_reflection.yaml) 用例（且只测 JSON 隔离规则而非真实多样本模型抽取稳定性）。
- **无失败路径 1:1 覆盖、无人工抽验、无真实 Trace 回流**：R8 的 `source: runtime = 0`——评测题库并非来自真实使用者踩偏的 Trace，而是主要靠静态推演；修改提示词、技能、路由或巩固/DREAM 时，缺乏硬规则要求“必须交真模型一手证据，缺 Key 则显式 `BLOCKED` 并交付一键可执行命令交人实跑”。

## 三、前三次方法论消化的诚实复盘

本仓此前已经连续消化了三批外部方法论研究，它们都产出了真实的局部止血，但**无一触碰上述四条根基**：

| 已归档研究题 | 做对了什么（应保留） | 共同的结构局限（为何没根本改观） |
|---|---|---|
| [261226-deep-modules-and-layout](../261226-deep-modules-and-layout/README.md) | 封住 `tests` 深插 `core`（7 文件 11 条改走 barrel）+ Gate 01 负例探针 | 热点巡检只筛“碎小文件簇”，放过了 `1,000+` 行 God Coordinator、`653` 符号巨型 barrel 与 `107` 个 test-only 导出，得出“0 候选”的偏安结论 |
| [261226-shape-data-and-evals](../261226-shape-data-and-evals/README.md) | `CabinetStateWireShape` 单源投影、POST `400` 校验、`checks/eval/` 去考场泄题、收紧 `asset-discipline` | 仍在既有重流程上继续“加补丁与加检查”；最关键涉及模型行为的 M2-B 因需真模型 `--mode live` 而停泊未做 |
| [261227-prose-hygiene-and-agent-control-schools](../261227-prose-hygiene-and-agent-control-schools/README.md) | 注释卫生 L2 拦截栈、`AGENTS.md` 小幅去重、Track C 消融口径、负知识归档 | 零碰生产源码；`docs/testing.md` 仍 `44.5 KB`，`47%` 仪式提交税、`GLOSSARY.md`/`CODING_STANDARDS.md` 缺位、DREAM `0` eval 与右端双轴审查均原封未动 |

**核心诊断**：过去几次“采纳方法论”都在做 **加法（往现有重框架里再加几个护栏、账本和切片）**，而 `06-what-and-eval-not-how` 要求的是 **换轴与减法**——把精力从“中段重过程管教 + 事后百卡补丁”挪到“左端锁 What/Seam + 中段放手自治与消肿 + 右端隔离双轴审查 & 真模型独立验收”。
