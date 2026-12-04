---
topic: 本仓 ADR 脉络与防漂移完整吸纳蓝图（纯二层 DSH-Native SSOT）
intent: 把跨仓成熟的 DSH 原生 SSOT、全仓统一找法、rejected 机械防孤岛与 issue-to-note 负知识吐出闭环完整吸纳进本仓，精确处理本仓特有差异（零 decisions.md、默认 none 协同、16 条精兵门禁与双层负控），形成可执行的三切片落地方案
---

# 完整吸纳蓝图：纯二层 DSH-Native SSOT、全仓 ADR 找法与防漂移闭环

> 本蓝图承接 [本仓一手盘点与制度考古](261204-adr-lineage-and-repo-audit.md)，面向本仓（`dsh-smart-assistant` V2/V5）给出**全盘吸纳跨仓精髓 + 精准适配本仓特性**的完整方案，由问题卡 [261204-adr-lineage-dsh-native-ssot.md](../../settled_issues/261204-adr-lineage-dsh-native-ssot.md) 承接审定与分片落地。

---

## 1. 设计原则：什么全盘吸纳，什么按本仓定制

| 类别 | 具体决策 | 依据 |
|---|---|---|
| **全盘吸纳（核心思想原样吃透）** | ① 严格 `vendor/dsh` 原生 SSOT（拒绝 `notes/INDEX.md`、平行 ADR 子目录、自定义 `Domain:` 头）；<br>② 活合同页原地用极短指针挂靠本域核心 `implemented/` 与 **100% 活跃 `rejected/`**（绝不复述长篇推理）；<br>③ 仓根 `.rgignore` 屏蔽 `/notes/archived/`；<br>④ 机械门禁强制每篇活跃 `notes/rejected/` 拥有 ≥1 条活 `docs/` 入链（与断链门禁构成删除/复活双向闭环）；<br>⑤ 全仓所有入口讲同一套「ADR 三步标准找法协议」并配防回归守卫；<br>⑥ 补齐 `notes/rejected/AGENTS.md`（与 `notes/proposed/AGENTS.md`）确立重启条件与复活核销闭环；<br>⑦ 升级 `_backlog/methods/issue-to-note.md` 建立四出口负知识（`rejected`）吐出闭环，并在开卡骨架与 `elicitation`/`synthesis` 嵌入 ADR 核对。 | 跨仓已验证且与上游 `vendor/dsh`（1,271 篇 Note 规模）完全同构，直击本仓盘点暴露的全部 6 类真实病灶。 |
| **本仓优势（坚决不倒退）** | **不建、不恢复 `docs/decisions.md`**，跳过一切 `D#` 编号表与分域表改造。 | 本仓已于 2026-11-30 删除决定索引（[`2026-11-30-agent-note-system-adoption.md`](../../../../notes/implemented/process/2026-11-30-agent-note-system-adoption.md)），零 `#dN` 历史引用包袱，直接落于更干净的纯二层 SSOT。 |
| **本仓定制加强（全覆盖工程定案）** | ① **`.rgignore` 双排 `/notes/archived/` 与 `/_backlog/_archive/`**：既对齐 `vendor/dsh/.rgignore`（屏蔽冻结 Note），又把根 `AGENTS.md` 探索排除边界「不读 `_backlog/_archive/`」落成搜索默认隔离（显式传路径仍可考古；全仓脚本与门禁零依赖 `rg` 扫归档）；<br>② **按 `class` 分层的 `noteOwnerProblems`（防变相 `INDEX.md` + 堵发包泄漏）**：`rejected/` 强制**活 `docs/` 域文档入链**；`implemented/{architecture,feature,testing,bug-fix,simplification}` 强制**活 `docs/` 域文档或 `packages/*/AGENTS.md` 入链**（杜绝 `notes/README.md` 沦为产品 Note 变相索引）；`implemented/process` 允许活 `docs/` 或过程规章（根 `AGENTS.md`、`notes/README.md`、`notes/AGENTS.md`、`_backlog/AGENTS.md`、`_backlog/methods/*.md`、`{checks,tests,probes,tools}/README.md`）入链；全档排除自我出链、Note↔Note 互链、技能校准表、根 `README.md`、随包 `packages/*/README.md` 与临时卡；<br>③ **Gate 14 发包保护 + Gate 16 非 Markdown `notes/` 死指针 + 计划体行内词**：Gate 14 同步禁止随包分发的 `packages/dsh-smart-assistant/README.md` 引用仓内 `notes/`；Gate 16 折入 `liveNotePointerProblems`（扫非 Markdown 源码/YAML 里的 `notes/{proposed,implemented,rejected}/*.md` 死路径，封死 `semantic-drift-audit` 历史漏网类）与 `noteFormatProblems` 计划体行内词检查（15 篇实测 0 误报）；<br>④ **与「去向默认 `none`」精确融合**：解开 `notes/AGENTS.md:13` ↔ `_backlog/AGENTS.md:38` 死锁，全部本地判据处补链 [`2026-11-30-note-intake-owner-first.md`](../../../../notes/implemented/process/2026-11-30-note-intake-owner-first.md)，同步覆盖 `issue-to-note.md` 与 `bug-to-fix.md`；<br>⑤ **不增第 17 条门禁、不引入逐文档词数门禁、不动生产 `src/`**：全部新判据折进 Gate 13/14/16，尊重 [`_backlog/triggers.md`](../../../triggers.md) 第 17 行既定裁决；双层负控（`v2-gates.test.mjs` + `probe-gates.mjs`）且将 `pnpm probe:gates` 接入 [`.github/workflows/ci.yml`](../../../../.github/workflows/ci.yml)；<br>⑥ **从历史档案回捞 4 篇示范级 `notes/rejected/` 标本**（覆盖 `architecture`/`feature`/`testing`/`process`，正文严禁指向易搬家的 `_backlog/` 文件），与既有 `v1-pivot.md` 共同建立长期负知识写法标杆。 | 紧贴本仓纯二层 SSOT、npm 发包边界、16 条精兵门禁、`probe:gates` 反向对照文化、[`standard-conformance-audit.md`](../../../methods/standard-conformance-audit.md) 出处原则与既有 ADR 正本。 |

---

## 2. 最终架构：纯二层 DSH-Native SSOT

| 层 | 唯一载体 | 唯一拥有的事实 | 维护红线 |
|---|---|---|---|
| **Layer 1 · 现行合同与域级 ADR 入口** | `docs/architecture.md` · `docs/policy.md` · `docs/testing.md` · 4 份 `docs/contracts/*.md` · 3 份 `docs/guides/*.md`（及过程规章 `notes/README.md`、`_backlog/AGENTS.md`、`_backlog/methods/*.md`） | 当前行为、不变量、架构与流程契约；以及**原地挂出的本域核心 `notes/implemented/` 与全部活跃 `notes/rejected/` 极短链接指针** | 只放极短指针（主题边界一句话 + 相对 Markdown 链接），**绝不复述**长篇备选推演与验证流水；删除/复活旧 Note 时 Gate 13 自动逼迫同步摘链 |
| **Layer 2 · 唯一 ADR 正本** | `notes/{proposed,implemented,rejected}/{class}/yyyy-mm-dd-topic.md`（+ 冻结 `notes/archived/{class}/`） | 完整 `## Problem`、`## Decision`/`## Proposal`、`## Alternatives considered`（为何不选 Y）、负知识、重启条件与现在时 `## Testing` | 沿用上游三层封闭树与 4 行头，**零 `docs/decisions.md`、零 `notes/INDEX.md`、零文件内 `Domain:` 头、零第四层目录**；受 Gate 16 机械守卫 |

---

## 3. 全仓统一的「ADR 三步标准找法协议」与 9 处触达面

### 3.1 标准找法协议（全仓唯一口径，≤ 2 跳直达正反理由）

1. **第一步 · 先读受影响域的现行合同/主干页（最优先、免猜关键词）**：
   - 改代码或提方案前，先打开受影响域的活文档（`docs/architecture.md`、`docs/contracts/{product,presets,security,data-model}.md`、`docs/testing.md`、`docs/policy.md`、`docs/guides/*.md`；改流程/笔记制度则看 `notes/README.md` / `_backlog/AGENTS.md`），顺手读完该页挂出的**本域 `notes/implemented/` 选型理由**与**本域全部 `notes/rejected/` 已否决禁区**。
2. **第二步 · 扫一眼 `notes/rejected/` 目录树与 `_backlog/triggers.md`（免疫词汇漂移）**：
   - 提出新方案或触及架构/安全/组合边界前，直接列目录扫 `notes/rejected/`（活跃否决件极少，3 秒全览标题、第 3 行 `Status: rejected — …` 裁决与重启条件，彻底免疫换词漏检）并扫一眼 [`_backlog/triggers.md`](../../../triggers.md) 活触发器行。
3. **第三步 · 默认范围检索活跃 `notes/`（`.rgignore` 自动隔离历史噪音）**：
   - 直接用默认搜索检索 `notes/`（仓根 `.rgignore` 自动排除 `/notes/archived/`，只命中高信噪的 `implemented/`、`rejected/`、`proposed/`）；
   - 仅当明确追溯历史快照时，才显式指定搜索 `notes/archived/`（冻结快照，绝不当作现行权威）。

### 3.2 必须同步说同一套话的全仓 12 处触达面

| # | 触达面 | 改动要点 |
|---:|---|---|
| 1 | 仓根 `.rgignore`（新建） | 双排 `/notes/archived/`（对齐 `vendor/dsh/.rgignore`）与 `/_backlog/_archive/`（对齐根 `AGENTS.md` 探索排除边界，显式传路径仍可考古） |
| 2 | 根 [`AGENTS.md`](../../../AGENTS.md) + 根 [`README.md`](../../../README.md) | `AGENTS.md` 规则 3 写入「ADR 三步找法」与 `.rgignore` 语义，规则 11 补充写前先核历史 ADR / `rejected/` 复活条件与活合同挂链义务；`README.md` 第 39 行导航升格指向 `notes/rejected/AGENTS.md`（防复犯总入口）+ `v1-pivot.md` |
| 3 | [`packages/dsh-smart-assistant/AGENTS.md`](../../../../packages/dsh-smart-assistant/AGENTS.md) | 增 1 条包级常驻规则：改包源码/槽位/预设前先走 ADR 三步找法（重点查 `docs/contracts/` + `notes/rejected/`，防重造原生 UI 壳或引入禁装生态重包）；同步明示随包 `README.md` 禁链仓内 `notes/` |
| 4 | [`docs/README.md`](../../../../docs/README.md) | 新增精炼「查决策理由与已否决路线（ADR 三步找法）」速查块，明示 `docs/`（现态 + 域挂链）与 `notes/{implemented,rejected,proposed,archived}/` 的分工与找法 |
| 5 | [`docs/AGENTS.md`](../../../../docs/AGENTS.md) | 升级规则 6（合同页必须原地用极短指针挂靠本域核心 `implemented/` 与全部活跃 `rejected/`）；精确澄清 slop 清单「推理流水账」条（禁复述长篇推导，允许且要求挂短指针链接）；挂链 `2026-11-30-agent-note-system-adoption.md`、`2026-11-30-flat-note-tree-and-subdirectory-threshold.md` 与 `rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md` |
| 6 | 全部现行 `docs/` 合同、主干与指南页 | 按 §4 挂链地图补齐 100% 活跃 `implemented/` 与 5 篇 `rejected/` 入链；在 [`docs/guides/dev-loop.md`](../../../../docs/guides/dev-loop.md) 增加「开工前先走 ADR 三步找法」提示；同步修正 [`docs/architecture.md`](../../../../docs/architecture.md) 第 27 行过时左栏描述与 [`docs/policy.md`](../../../../docs/policy.md) 门禁 13/14/16 说明 |
| 7 | `notes/` 四层宪章（[`README.md`](../../../../notes/README.md) + [`AGENTS.md`](../../../../notes/AGENTS.md) + 新建 `rejected/AGENTS.md` + 新建 `proposed/AGENTS.md`） | ① 解开 `notes/AGENTS.md:13` 死锁（允许 `推敲中 → 已结` 的 `不做`/`以后做`/`已在别处` 卡吐出 `rejected/` 或回写既有 owner Note）；② 补齐 `2026-11-30-note-intake-owner-first.md` 与 `2026-11-30-flat-note-tree-and-subdirectory-threshold.md` 的出处链接；③ 建 `notes/rejected/AGENTS.md`（含进门两条、重启条件、**复活/退役三态闭环**）与 `notes/proposed/AGENTS.md` 齐平四层自动加载宪章；④ `notes/AGENTS.md` §取代巡检升级为「先走三步找法 + `rejected/` 复活三态核销 + 同步更新活 `docs/` 入链」 |
| 8 | `_backlog/` 推敲与缺陷面（[`AGENTS.md`](../../../AGENTS.md)、[`README.md`](../../README.md)、[`issues/README.md`](../../../issues/README.md)、[`bugs/README.md`](../../../bugs/README.md)） | ① `_backlog/AGENTS.md` 接入 ADR 三步找法 + 补链 `2026-11-30-note-intake-owner-first.md` + 阐明默认 `none` 与负知识吐出的精确边界；② `_backlog/README.md` 修第 37 行死节号 `§〇` 并对齐关闭表；③ `issues/README.md` 新卡骨架 `## 已知与未决` 下增加软提示项「历史 ADR 与否决边界核对」；④ `bugs/README.md` 补链 `note-intake-owner-first.md` 并注明排查触及 `notes/rejected/` 或实证否决诱人绕行时的负知识出口 |
| 9 | `_backlog/methods/`（[`requirements-elicitation.md`](../../../methods/requirements-elicitation.md)、[`requirements-synthesis.md`](../../../methods/requirements-synthesis.md)、[`issue-to-note.md`](../../../methods/issue-to-note.md)、[`bug-to-fix.md`](../../../methods/bug-to-fix.md)） | ① `elicitation` / `synthesis` 接入三步找法与对比方案前核对 `notes/rejected/` 重启条件；② 升级 `issue-to-note.md` 落成 §5 四出口负知识吐出闭环 + 修第 41 行 `§ When to write one`；③ `bug-to-fix.md` §6.2 补链 `note-intake-owner-first.md` 并对接实证证伪绕行后的负知识吐出 |
| 10 | 开发技能（[`.agents/skills/agent-note-judgment/SKILL.md`](../../../../.agents/skills/agent-note-judgment/SKILL.md)、[`semantic-drift-audit/SKILL.md`](../../../../.agents/skills/semantic-drift-audit/SKILL.md)、[`pre-push-evidence/SKILL.md`](../../../../.agents/skills/pre-push-evidence/SKILL.md)、[`report-bug/SKILL.md`](../../../../.agents/skills/report-bug/SKILL.md)） | ① `agent-note-judgment` §3 补 `rejected/` 复活三态核销与活 `docs/` 入链同步，§4/§5 强调核心负知识/未决重启条件永不按年龄归档；② `semantic-drift-audit` 60 秒收口清单补「是否触碰合同页挂出的 `rejected/` 边界/重启条件 + 新/改 Note 是否已挂入活合同」；③ `pre-push-evidence` 修第 64 行死节号 `§〇`；④ `report-bug` 修第 44 行 `BUG-120` 断链与过期判断正文 |
| 11 | 机械门禁与双层负控（[`checks/gates/notes.mjs`](../../../../checks/gates/notes.mjs)、[`checks/gates/docs-collab.mjs`](../../../../checks/gates/docs-collab.mjs)、[`checks/verify/verify-checks.mjs`](../../../../checks/verify/verify-checks.mjs)、[`checks/verify/run.mjs`](../../../../checks/verify/run.mjs)、[`tests/checks/v2-gates.test.mjs`](../../../../tests/checks/v2-gates.test.mjs)、[`tools/maintenance/probe-gates.mjs`](../../../../tools/maintenance/probe-gates.mjs)） | Gate 16 折入按 `class` 分层的 `noteOwnerProblems` + `adrDiscoveryGuardProblems` + `liveNotePointerProblems` + 计划体行内词检查；Gate 14 增随包 `README.md` 禁链 `notes/`；Gate 13 扩展扫描覆盖 `_backlog/{AGENTS,README,methods}`、`packages/dsh-smart-assistant/AGENTS.md`、`notes/{rejected,proposed}/AGENTS.md` 与 `.agents/skills/*/SKILL.md`；同步补齐单测负例与 `probe-gates.mjs` 真实克隆探针 |
| 12 | CI 与本地防线（[`.github/workflows/ci.yml`](../../../../.github/workflows/ci.yml) + [`tools/maintenance/install-hooks.mjs`](../../../../tools/maintenance/install-hooks.mjs)） | CI 在 `pnpm check` 后新增 `pnpm probe:gates` 永久阻断步（~3 秒，验证全部闸门能真红）；确认 `install-hooks.mjs` 在 `pre-push` 覆盖 `pnpm verify:fast` 及 `.rgignore` / `checks/gates/` 变更提示 |

---

## 4. 全量 20 篇活跃 Note（15 `implemented` + 5 `rejected`）→ 活拥有者挂链地图与事实同步清单

每篇活跃 Note（含既有 15 篇 `implemented/`、既有 `v1-pivot.md` 及本次从历史档案挖掘落成的 4 篇示范级 `rejected/`）均按其真实归属域原地挂回现行合同或规则页（页尾精炼 `## 关键决策与已否决路线` 指针区，或在对应小节就地补短链接），实现 100% 可达：

| 活拥有者文档 | 挂载的 `notes/implemented/` 指针 | 挂载的 `notes/rejected/` 指针（共 5 篇示范全覆） |
|---|---|---|
| [`docs/architecture.md`](../../../../docs/architecture.md) | `architecture/2026-11-28-v2-cabinet-epoch-cutover.md`、`feature/2026-11-29-matter-threads-and-native-subagents.md` | **`architecture/2026-11-27-v1-pivot.md`**、**`architecture/2026-11-27-thirdparty-plugin-assembly-and-ecosystem-deps.md`** |
| [`docs/contracts/product.md`](../../../../docs/contracts/product.md) | `architecture/2026-11-28-v2-cabinet-epoch-cutover.md`、`feature/2026-11-28-personal-agent-progressive-cabinet.md`、`feature/2026-11-29-grokbot-ux-and-native-routines.md`、`feature/2026-11-29-matter-threads-and-native-subagents.md`、`feature/2026-11-29-ordinary-user-ux-shell-redesign.md` | **`architecture/2026-11-27-v1-pivot.md`**、**`feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md`** |
| [`docs/contracts/presets.md`](../../../../docs/contracts/presets.md) | `architecture/2026-11-28-v2-cabinet-epoch-cutover.md`、`feature/2026-11-28-personal-agent-progressive-cabinet.md` | **`architecture/2026-11-27-thirdparty-plugin-assembly-and-ecosystem-deps.md`** |
| [`docs/contracts/security.md`](../../../../docs/contracts/security.md) | `feature/2026-11-28-personal-agent-progressive-cabinet.md`、`feature/2026-11-29-matter-threads-and-native-subagents.md`、`feature/2026-11-29-native-runtime-observability-and-diagnostics.md` | **`architecture/2026-11-27-v1-pivot.md`** |
| [`docs/contracts/data-model.md`](../../../../docs/contracts/data-model.md) | `feature/2026-11-29-grokbot-ux-and-native-routines.md`、`feature/2026-11-29-matter-threads-and-native-subagents.md` | — |
| [`docs/testing.md`](../../../../docs/testing.md) | `testing/2026-11-29-testing-harness-and-agent-eval-engineering.md`、`testing/2026-11-30-committed-scenario-transcripts.md`、`testing/2026-11-30-dsh-test-ladder-adoption.md` | **`testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`** |
| [`docs/policy.md`](../../../../docs/policy.md) | `process/2026-12-03-anti-drift-guardrails.md`、`process/2026-11-30-agent-note-system-adoption.md`（及本卡毕业后的新 `process` Note） | **`process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md`** |
| [`docs/AGENTS.md`](../../../../docs/AGENTS.md) | `process/2026-11-30-agent-note-system-adoption.md`、`architecture/2026-11-30-flat-note-tree-and-subdirectory-threshold.md`（保留原路径零破归档链，同时挂入 `docs/AGENTS.md` 与 `notes/README.md`） | **`process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md`** |
| [`docs/guides/run-ops.md`](../../../../docs/guides/run-ops.md) | `process/2026-12-03-runtime-layout-and-sweep-governance.md`（已有）、`feature/2026-11-29-native-runtime-observability-and-diagnostics.md` | — |
| [`docs/guides/dev-loop.md`](../../../../docs/guides/dev-loop.md) | `process/2026-12-01-cross-repo-audit-workspace-root.md` | — |
| [`notes/README.md`](../../../../notes/README.md) | `process/2026-11-30-agent-note-system-adoption.md`（已有）、`architecture/2026-11-30-flat-note-tree-and-subdirectory-threshold.md`（及本卡毕业 Note） | — |
| [`_backlog/AGENTS.md`](../../../AGENTS.md) · [`notes/AGENTS.md`](../../../../notes/AGENTS.md) · [`_backlog/methods/issue-to-note.md`](../../../methods/issue-to-note.md) | `process/2026-11-30-note-intake-owner-first.md`（本地判据出处闭环） | — |

**同切片就地同步 5 篇实测过时/需脱敏的 `implemented/` Note 事实层（只改现态事实，绝不改决定本身，遵 [`notes/implemented/AGENTS.md`](../../../../notes/implemented/AGENTS.md)）**：
1. `2026-11-28-v2-cabinet-epoch-cutover.md:24`：`sidebar.panellist` 改准为现行原生槽位（并互链 `2026-11-29-ordinary-user-ux-shell-redesign.md`）；
2. `2026-11-28-personal-agent-progressive-cabinet.md:25`：`conversation.composer.dock` 改准为现行 `conversation.input.dock`；
3. `2026-11-29-grokbot-ux-and-native-routines.md:20`：`routines-panel.ts` 挂点从 `sidebar.panellist order 4` 改准为 `sidebar.footer.action`（互链 `2026-11-29-ordinary-user-ux-shell-redesign.md`）；
4. `2026-11-29-matter-threads-and-native-subagents.md:22`：左栏旧语法描述对齐现行行动看板并互链 `2026-11-29-ordinary-user-ux-shell-redesign.md`；
5. `2026-12-01-cross-repo-audit-workspace-root.md:19`：示例路径中的本机用户名 `--Users-bowhead-ai_dsh_assitant--` 脱敏为 `--Users-<user>-<repo>--`。

> **4 篇新落成 `notes/rejected/` 示范标本的防漂移硬约束**：正文仅引用稳定现行 `docs/` 合同、`notes/implemented/` 与源码/概念词汇，**绝不链接**可搬家的 `_backlog/issues/`、`_backlog/research/` 或 `_backlog/_archive/` 具体文件（防止未来归档搬家产生死指针）。

---

## 5. 与「去向默认 `none`」协同的 `issue-to-note` 负知识吐出闭环

本仓在 [`2026-11-30-note-intake-owner-first.md`](../../../../notes/implemented/process/2026-11-30-note-intake-owner-first.md) 确立了「去向默认 `none`，写 Note 先答谁拥有这个决定」，其针对的是「避免把每次普通交付或 bug 修复都抄写成冗余 `implemented`/`bug-fix` Note」。它与「防止高价值否决论证沉死在 `_backlog/_archive/`」**并不矛盾，而是互补的上下两半**：

- **默认 `none` 拦的是平庸重复的正面记录**（代码、测试和现行合同已经能解释的改动，以及根因+回归测试已经解释清楚的 bug）；
- **负知识吐出检视保的是易被反复重提的诱人错路**（代码与测试天然不会记录「没写的方案为什么输了」——这恰恰是最典型满足 `notes/README.md` 唯一他证准入判据的内容）。

结卡关闭前（无论经过 `待落地`，还是直接 `推敲中 → 已结`）必过一次 **「负知识吐出检视」**（与本仓 `毕业：` 闭集 `做现在 | 以后做 | 不做 | 已在别处` 逐一对应）：

| 卡的 `毕业：` 出口 | 推敲中若否决了「不记住就会重犯的诱人方案」 | 吐出落点与同步动作 |
|---|---|---|
| **不做**（`推敲中 → 已结`） | 满足 `notes/rejected/AGENTS.md` 进门两条（明确否决 + 易被重提） | **`去向：rejected`**：必须吐出 `notes/rejected/{class}/YYYY-MM-DD-<topic>.md`（含原方案 / 否决理由 / **重启条件**），并**同变更在所属活 `docs/` 合同页补入链**（Gate 16 机械兜底），不走 `none` 沉死在归档卡；不具防复犯价值才选 `none` |
| **以后做 / 已在别处**（`推敲中 → 已结`） | 虽未新写代码，但通过源码考古/实验排除了一条诱人错误路径（例如决定复用现有机制而非自造平行服务） | **不默认吞进 `none`/`deferred`**：① 已有同决定 owner Note → 把输掉的方案与实证**就地回写进该 owner Note 的 `## Alternatives considered`**（`去向：none` 并链该 Note）；② 属独立诱人路线且无现成 owner → **吐出独立 `notes/rejected/{class}/YYYY-MM-DD-<topic>.md`** 并挂入所属活 `docs/` 合同页（`去向：rejected`）；仅在推敲无防复犯价值时才直接选 `deferred`/`none` |
| **做现在**（`待落地 → 已结`） | ① 常规同题备选方案<br>② 推敲中同时正式否决了另一条**独立成题、极易被单独重提**的路线 | ① 常规备选统一写入主线 `implemented` Note（或既有 owner Note）的 `## Alternatives considered`（不另开 `rejected/`）；<br>② 独立成题的重大否决允许**拆分吐出伴生 `notes/rejected/{class}/...`** 并挂入所属活 `docs/` 合同页 |

### 5.1 `notes/rejected/` 复活与退役三态操作闭环（写入 `notes/rejected/AGENTS.md`、`notes/AGENTS.md` 与 `agent-note-judgment`）

每当新增/更新 `implemented/` Note 或阶段收口体检时，必须对命中同机制的活跃 `notes/rejected/` 做三态处置：
1. **全盘复活**（重启条件满足，整条路线正式落地）：新 `implemented/` Note 吸收旧 `rejected/` 全部独有负知识与演进上下文 → 删除旧 `rejected/` 文件 → **Gate 13 立即在原挂靠 `docs/` 合同页翻红** → 同变更将合同页指针替换为新 `implemented/` 链接；
2. **部分/条件轨复活**（如受控内线轨落地而主通道轨仍否决）：收窄旧 `rejected/` 的 `Status:` 裁决与剩余禁区边界、与新 `implemented/` 双向互链，并同步更新活 `docs/` 合同页的一句话指针（避免两者说法打架）；
3. **过时失效**（环境/上游根本变化，该错路已无重提可能）：直接删除旧 `rejected/` 文件 → Gate 13 自动在活 `docs/` 合同页翻红 → 同变更摘除该合同指针。

---

## 6. 机械门禁、CI 与双层负控设计（零新编号，折入 Gate 13 / 14 / 16）

严守本仓精兵门禁哲学（维持 16 条编号、不新开第 17 条、全部由 `verify-checks.mjs` 导出并通过 `gateWiringProblems` 元门禁零漏接）：

1. **Gate 16 扩充 A · 按 `class` 分层的 `noteOwnerProblems({ notesRoot, repoRoot, liveDocsFiles, packageAgentsFiles, processOwnerFiles })`**（[`checks/gates/notes.mjs`](../../../../checks/gates/notes.mjs)）：
   - 解析入链前统一剥离围栏代码块与行内反引号、去掉 `#anchor` 并按仓根相对路径归一；
   - **硬规则 1（`notes/rejected/` 零孤岛）**：每篇活跃 `notes/rejected/{class}/*.md` 必须被至少 1 份活 `docs/` 域文档（`docs/architecture.md`、`docs/policy.md`、`docs/testing.md`、`docs/AGENTS.md`、`docs/contracts/*.md`、`docs/guides/*.md`）入链；
   - **硬规则 2（非 `process` 类 `notes/implemented/` 必须落域合同）**：每篇活跃 `notes/implemented/{architecture,feature,testing,bug-fix,simplification}/*.md` 必须被至少 1 份上述活 `docs/` 域文档或 `packages/*/AGENTS.md` 入链（**绝不放行 `notes/README.md` 或 `_backlog/` 代劳**，从结构上封死把 `notes/README.md` 变相变成 `INDEX.md` 的后门）；
   - **硬规则 3（`process` 类 `notes/implemented/process/*.md` 落过程拥有者）**：必须被至少 1 份活 `docs/` 域文档、根 `AGENTS.md`、`notes/README.md`、`notes/AGENTS.md`、`_backlog/AGENTS.md`、`_backlog/methods/*.md` 或 `{checks,tests,probes,tools}/README.md` 入链；
   - **全局排除自证回路**：Note 自身出链、Note↔Note 互链、`.agents/skills/`（防 `agent-note-judgment` 校准样例表伪装 owner）、根 `README.md`、随包分发的 `packages/*/README.md`、`docs/README.md` 路由地图、临时 `_backlog/{issues,bugs,research}/` 卡片均**不计入** owner 入链；
   - **防空语料**：`notes/implemented/` 或扫描集合为空直接判红。
2. **Gate 16 扩充 B · `adrDiscoveryGuardProblems({ repoRoot, notesRoot, rgignorePath, entrySpecs })`**（[`checks/gates/notes.mjs`](../../../../checks/gates/notes.mjs)）：
   - 仓根 `.rgignore` 存在且同时排除 `/notes/archived/` 与 `/_backlog/_archive/`；
   - `notes/rejected/AGENTS.md` 与 `notes/proposed/AGENTS.md` 存在（与既有的 `implemented/AGENTS.md`、`archived/AGENTS.md` 齐平四层自动加载宪章）；
   - 核心入口（`AGENTS.md`、`packages/dsh-smart-assistant/AGENTS.md`、`docs/README.md`、`docs/AGENTS.md`、`notes/AGENTS.md`、`_backlog/AGENTS.md`）均保留关键 ADR 找法与 `notes/rejected/` 指向（结构化低脆断言，防止后续压缩文档时悄悄删丢）。
3. **Gate 16 扩充 C · `liveNotePointerProblems({ repoRoot, files })`**（[`checks/gates/notes.mjs`](../../../../checks/gates/notes.mjs)）：
   - 扫描非 Markdown 的源码与配置面（`packages/`（排除 `lib/`）、`checks/`、`tools/`、`probes/`），凡出现 `notes/(?:proposed|implemented|rejected)/[a-z0-9/_-]+\.md` 指针，断言目标文件在盘上真实存在；机械封死 `cordis.patch.yml` / `.ts` 注释里残留已毕业 `notes/proposed/` 或已移走 Note 路径的隐形漂移（`probe-gates.mjs` 合成路径采用运行时 `join` 避免自咬）。
4. **Gate 16 扩充 D · `noteFormatProblems` 计划体行内词收紧**：
   - 本仓 15 篇活跃 `implemented/` 实测零命中 `TODO`/`TBD`/`待办`/`待实施`/`下一步将`/`接下来将`/`将迁移`/`将新增`（围栏与行内反引号外），直接折入 `noteFormatProblems`（剥围栏与反引号后检查）强化「毕业 = 正文改写」，不留计划体伪装事实。
5. **Gate 14 扩充 · 随包 `README.md` 禁链仓内 `notes/`**（[`checks/gates/docs-collab.mjs`](../../../../checks/gates/docs-collab.mjs)）：
   - 除既有禁提 `_backlog` 外，同步禁止随 npm tarball 分发的 `packages/dsh-smart-assistant/README.md` 出现指向仓内 `notes/` 的相对链接或路径，防止外部安装消费者踩死链。
6. **Gate 13 扩充 · 入口链扫描扩面**（[`checks/verify/run.mjs`](../../../../checks/verify/run.mjs)）：
   - 将 `_backlog/AGENTS.md`、`_backlog/README.md`、`_backlog/methods/*.md`、`packages/dsh-smart-assistant/AGENTS.md`、`notes/rejected/AGENTS.md`、`notes/proposed/AGENTS.md`、`.agents/skills/*/SKILL.md` 纳入 Gate 13 `entryFiles` 相对链接校验，堵死跨入口静默断链。
7. **双层负控 + CI 永久化**：
   - 单测负例：[`tests/checks/v2-gates.test.mjs`](../../../../tests/checks/v2-gates.test.mjs) 覆盖 `noteOwnerProblems`（含 `class` 分层拒 `notes/README.md` 兜底 `feature` Note、拒 `SKILL.md` 样例表、拒随包 `README.md`）、`adrDiscoveryGuardProblems`、`liveNotePointerProblems`、计划体行内词（及反引号放行）与 Gate 14 随包 `notes/` 禁令；
   - 真入口克隆负控：[`tools/maintenance/probe-gates.mjs`](../../../../tools/maintenance/probe-gates.mjs) 新增 2 条 `expect: 'catch'` 探针（注入无 `docs/` 入链的 `notes/rejected/` 文件；删除 `.rgignore`），实跑 `pnpm probe:gates` 验证 Gate 16 真红捕获；
   - CI 接入：[`.github/workflows/ci.yml`](../../../../.github/workflows/ci.yml) 在 `pnpm check` 后新增 `pnpm probe:gates` 阻断步（~3 秒），让反向对照成为永久 CI 地板；`notes/archived/manifest.json` 跨 commit `--base` 防篡改校验登记为延后项（多外部贡献者 PR 常态化时按需开启，不在单人阶段拖慢 CI 浅克隆）。

---

## 7. 三切片垂直推进计划（每片独立先红后绿、独立可绿提交，零碰生产 `src/`）

- **Slice 1 · 地基、四层宪章、4 篇历史 `rejected/` 示范标本、`docs/` 100% 挂链与分层 `noteOwnerProblems` 闭环**：
  1. 新建仓根 `.rgignore`（双排 `/notes/archived/` 与 `/_backlog/_archive/`）、`notes/rejected/AGENTS.md`（含复活/退役三态操作闭环）、`notes/proposed/AGENTS.md`；
  2. 落成 4 篇源于本仓一手历史实证的 `notes/rejected/` 示范标本（正文严禁指向易搬家 `_backlog/` 文件），连同既有 `v1-pivot.md` 形成跨 4 类的完整标杆；
  3. 先在 [`checks/gates/notes.mjs`](../../../../checks/gates/notes.mjs) 实现按 `class` 分层的 `noteOwnerProblems`（接 `verify-checks.mjs` 与 `run.mjs` Gate 16）+ 补 [`tests/checks/v2-gates.test.mjs`](../../../../tests/checks/v2-gates.test.mjs) 单测与 `probe-gates.mjs` 孤立 `rejected/` 探针，**在未补链态实证 Gate 16 真实咬红现存全部无拥有者入链 Note（13 `implemented` + 5 `rejected`）**；
  4. 按 §4 挂链地图将全部 20 篇活跃 Note 挂回所属活 `docs/` 合同/主干/指南与过程规章页，同时就地修准 5 篇 `implemented/` 事实层（4 篇槽位漂移 + `2026-12-01` 用户名脱敏）与 `docs/architecture.md:27`；跑 `pnpm check && pnpm probe:gates` 转全绿。
- **Slice 2 · 全仓 12 处入口统一「ADR 三步标准找法协议」、Gate 13/14/16 全面防线与 CI 永久化**：
  1. 更新根 `AGENTS.md`、根 `README.md`、`packages/dsh-smart-assistant/AGENTS.md`、`docs/README.md`、`docs/AGENTS.md`、`docs/policy.md`、`docs/guides/dev-loop.md`、`notes/README.md`、`notes/AGENTS.md`（先解死锁 + 补出处 + 升级取代巡检含 `rejected/` 复活三态核销）；
  2. 扩展 Gate 13 入口扫描范围并修复 `.agents/skills/report-bug/SKILL.md:44` 断链与过期判断；扩展 Gate 14 禁止随包 `packages/dsh-smart-assistant/README.md` 链接仓内 `notes/`；
  3. 实现 `adrDiscoveryGuardProblems`、`liveNotePointerProblems`（非 Markdown 源码/YAML `notes/` 死指针）与 `noteFormatProblems` 计划体行内词守卫，补全单测负例与 `probe-gates.mjs` 缺失 `.rgignore` 探针，并在 `.github/workflows/ci.yml` 接入 `pnpm probe:gates`；经注入先红后绿并跑满 `pnpm check && pnpm probe:gates`。
- **Slice 3 · `_backlog/` 负知识吐出闭环 + 技能校准 + 五入口冷启动验收 + 全量语料体检 + 毕业收口**：
  1. 更新 `_backlog/AGENTS.md`、`_backlog/README.md`（修 `§〇`）、`_backlog/issues/README.md`（增历史 ADR 与否决边界核对提示）、`_backlog/bugs/README.md`、`_backlog/methods/{requirements-elicitation,requirements-synthesis,issue-to-note,bug-to-fix}.md`（落地四出口与缺陷排查负知识吐出闭环 + 修 `§ When to write one`）；
  2. 校准 `.agents/skills/{agent-note-judgment,semantic-drift-audit,pre-push-evidence}/SKILL.md`（修 `§〇`、补 `rejected/` 复活三态核销与收口清单）；
  3. 执行**五入口零上下文冷启动找法验收**（`AGENTS.md`、`docs/README.md`、`packages/dsh-smart-assistant/AGENTS.md`、`notes/AGENTS.md`、`_backlog/AGENTS.md`）、**全量活跃语料体检**（按 `agent-note-judgment` §6 写入收口卡台账，不另建报告文件）与独立只读子代理 **`semantic-drift-audit`** 跨面语义自审；
  4. 交付毕业 Note `notes/implemented/process/2026-12-04-adr-lineage-dsh-native-ssot.md`（与 [`2026-11-30-agent-note-system-adoption.md`](../../../../notes/implemented/process/2026-11-30-agent-note-system-adoption.md)、[`2026-11-30-note-intake-owner-first.md`](../../../../notes/implemented/process/2026-11-30-note-intake-owner-first.md) 互链并挂入 `docs/policy.md` 与 `notes/README.md`），经用户业务验收后同变更归档问题卡与本调研目录。
