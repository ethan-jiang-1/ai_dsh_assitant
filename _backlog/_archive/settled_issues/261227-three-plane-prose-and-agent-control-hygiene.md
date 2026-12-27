---
status: 已结
opened: 2026-12-27
---

# 收口：三面散文卫生、AI 时代控制流派与“先证有效再动手”治理框架

> 立卡：2026-12-27 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 审查：agent ｜ 去向：rejected（[机械剥离源码 BUG-NNN 注释等四项否决](../../../notes/rejected/process/2026-12-27-mechanical-comment-stripping-and-same-model-debate-proof.md)） ｜ 可关闭：是

**问题与期望结果：** 汲取 `pstack` 反影子散文哲学与业界控制 AI Agent 五大流派（含 DSH 自身）的精华，面向本仓“传统代码 × 智能体提示词/配置 × 治理文档”三面完成两件事：① **a. 修原来 repo 里实锤的真问题**；② **b. 往后看，用 L1/L2 有牙机制与持久负知识防复犯**。
**当前情况：** S1–S3 已全部高质量落地并完成收口归档（零碰 `packages/dsh-smart-assistant/` 与 `vendor/dsh/`，零新增 Gate 18）。
**未决问题：** 无。
**下一步：** 已归档至 `_backlog/_archive/settled_issues/`；配套研究目录随最后活消费者同步归档至 `_backlog/_archive/research/`。

## 外部结果三要素

- **触发**：用户确认推动 `261227-three-plane-prose-and-agent-control-hygiene.md` 按 S1–S3 高质量落地并内化长期治理结论，含开工前/收口后对照评估。
- **用户得到**：修好的 `checks/eval/` 真尺子与 L2 防呆（杜绝 `sdk` 静默跳过 `SOUL.md`、漏监控 `patches/` 与 `CEILING_SATURATED` 非劣效死锁）、语义守恒瘦身后的根 `AGENTS.md`、与真实基线 JSON 对账无漂移的 `mistake-classes` / `rule-enforcement` / `2026-12-23` Note，以及固化到 `notes/rejected/` 与 `docs/testing.md` §一.5 的防复犯正本。
- **完成条件**：`## 验收标准` 全绿、S1–S3 逐片证据齐全、零触碰 `packages/dsh-smart-assistant/` 与 `vendor/dsh/`，并同变更完成本卡与研究目录收口归档。

## 已知与未决

- **历史 ADR 与否决边界核对**（ADR 三步找法）：
  - `docs/policy.md` §二.5：已冻结 Gate 13–16 纯文档/账本类词法元门禁扩容。
  - `notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md`：已否决散文数字正则门禁、Note 存在性门禁、配额归档与全仓逐文档词数硬天花板。
  - `notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`：已否决外部重型 Eval 框架、行覆盖率 KPI、CI retry 与未校准 VLM 进 PR 阻断门。
  - `_backlog/bugs/README.md` + `_backlog/triggers.md`：R8（`BUG-1014..1084`，71 张）已归档，当前已至 `BUG-1120`；`mistake-classes` kill criterion 到期点为 **R8–R10 连续三轮完成后**。
  - `vendor/dsh/.agents/skills/dsh-prose-standard/SKILL.md` + Gate 6 `exportJsdocProblems`（仅覆盖 11 文件 / 769 行公开导出）。
- **调研材料入口（5 份完整收齐）**：
  - [研究题名页](../research/261227-prose-hygiene-and-agent-control-schools/README.md)
  - [材料 1：AI 时代坏注释分类学与本仓源码审计](../research/261227-prose-hygiene-and-agent-control-schools/261227-bad-comments-taxonomy-and-repo-audit.md)
  - [材料 2：业界控制流派对标与证明方法论](../research/261227-prose-hygiene-and-agent-control-schools/261227-agent-control-schools-and-proof-ladder.md)
  - [材料 3：治理文档与运行态提示词信噪比审计](../research/261227-prose-hygiene-and-agent-control-schools/261227-governance-and-prompt-snr-audit.md)
  - [材料 4：双路独立红蓝对抗、事前验尸与最终裁决](../research/261227-prose-hygiene-and-agent-control-schools/261227-red-blue-adversarial-review.md)
  - [材料 5：3 项收官只读探针与最终 `a+b` 落地蓝图](../research/261227-prose-hygiene-and-agent-control-schools/261227-final-probes-and-release-blueprint.md)

## 核心主张与 K 表（最终定案）

| 编号 | 主张摘要 | 最终定案 | 现状 |
|---|---|---|---|
| K1 | 源码 746 行 `BUG-NNN` 注释“触碰即剥号” | **反转否决**：`(BUG-NNN)` 是 L2 冷库 `pnpm backlog:history` 唯一 O(1) 外键，严禁剥除；另探针 1 证实 `src/` 0 死代码、0 抑制、0 无牙 `IMPORTANT`，近 30 提交增量亦接近零坏注释，不做源码注释扫荡 | **证伪** |
| K2 | `exportJsdocProblems` 梳理 + 往 `commit-adversarial-review` 加注释检视 | **撤回**：Gate 6 仅守 11 文件 / 769 行；抑制已由 L2 封死；混入高危 4-Shot 协议会制造软目标替代漏洞 | **证伪** |
| K3 | 精简常驻治理文档与账本漂移 | **收窄采纳（S2）**：只对根 `AGENTS.md` 做文件内 3 组重复消重（硬保 Gate 16g 字面、`#1–#14` 编号与 #2/#9/#10 L2 盲区红线），并修清 `mistake-classes.md:31` 与 `2026-12-23` Note 事实漂移 | **已证（收窄）** |
| K4 | 运行态 `SOUL.md ↔ Tier Persona` / `decision-routing` 去重消融 | **否决去重，转为修真尺子（S1）**：两组靶标实为可插拔蓝图自包含与两级渐进披露，当前不删任何运行态 Prompt/Skills；转而修复对抗中挖出的 `checks/eval/` 3 处确定性真缺陷 | **证伪/转向** |
| K5 | 用统一 6 级实证阶梯替代红蓝对抗 | **重构为 EVOI 三轨制（S3）**：红蓝对抗定位为 L0 排雷滤网；重构为轨道 A（语义守恒纯减法）/ 轨道 B（真实历史 diff 盲标回测）/ 轨道 C（修尺后定向高重复非劣效消融） | **已证（重切）** |
| K6 | R8 前禁止新基建、坚持净减法 | **解耦落地**：R8 已结（到期点 R8–R10）；非 L1 治理改动严守总维护面净增量 ≤ 0，0 新增 Gate 18，同时豁免修 `checks/eval/` 坏尺子 | **已证（修正）** |

## 评审记录

- **双路独立 Fresh-Context 红队 A/B 对抗**：完整炮火、9 项一手源码事实勘误、4 个事前验尸场景与共同残余盲区均已留档于 [材料 4](../research/261227-prose-hygiene-and-agent-control-schools/261227-red-blue-adversarial-review.md)。
- **3 项收官只读探针**：全量实测最近 30 个 `src/` 提交新增注释、36 处 `fail-open-ok` 架构定性（否决抽通用 helper 避免穿孔 M4 棘轮）与 `checks/eval/` 37 题全量 YAML 解析，均留档于 [材料 5](../research/261227-prose-hygiene-and-agent-control-schools/261227-final-probes-and-release-blueprint.md)。

## 方案与取舍（最终 Release 3 切片，待用户拍板）

### 明确不做（已证伪或负 ROI）
1. 不剥除源码 `(BUG-NNN)` 冷库外键、不做全仓注释大扫荡、不硬抽 36 处 `fail-open-ok` 通用 helper；
2. 不往 `commit-adversarial-review` 塞坏注释检查、不新增第 18 道正则门禁；
3. 不删减运行态 `personas/` / `SOUL.md` / `presets/assistant/skills/`；
4. 不新建 L5 官僚验证流程文档、不往 `_backlog/triggers.md` 塞伪触发行。

### 拟落地 3 切片（a 修存量 + b 防未来）

| 切片 | a. 修原来 repo 里的真问题 | b. 往后别再犯（L1/L2 优先） | 改动面 |
|---|---|---|---|
| **S1 · `checks/eval/` 真尺子修复与防呆** | ① `EVAL_PROMPT_WATCH_PATHS` 补齐 `patches/` 与 `headless.patch.yml`；② 6 条无 compaction 非 `chief` 专席用例迁至真绑席位的 `engine: cabinet-host`，并诚实化 `compaction-l2-calc-preserves-hot-memory` 的 `sdk` 席位声明；③ `stats.ts` + `run.ts` 新增显式 `--gate-mode non-inferiority` 打破 `CEILING_SATURATED` 死锁（默认保持 `superiority`） | ① `config-audit.ts` 硬拦 **`engine: sdk` 声明非 `chief` `seat:`**（`pnpm test:checks` 毫秒报红）；② 非劣效门硬守最低样本量门槛 + 0 负翻转 + 0 雷区；③ `--mode replay` 输出明示“仅验接线、非提示词消融证据” | `checks/eval/**` + `tests/checks/**` |
| **S2 · 根 `AGENTS.md` 去重与账本/Note 去漂移** | ① 根 `AGENTS.md` 文件内 3 组重复消重（`runtime/e2e/`、`vendor/dsh`、`packs/`），附逐条语义守恒对账表；② 修正 `_backlog/ledgers/mistake-classes.md:31` 与 `notes/implemented/testing/2026-12-23-...md` 已漂移的事实层 | `tools/maintenance/mistake-classes.ts` 消除手写基线数字漂移（校验或直接指向 `checks/gates/*.baseline.json` 单一事实源） | `AGENTS.md`、`_backlog/ledgers/mistake-classes.md`、`notes/implemented/testing/2026-12-23-...md`、`tools/maintenance/mistake-classes.ts`、`tests/checks/` |
| **S3 · 持久负知识与消融操作口径唯一正本** | — | ① 落 1 篇精炼 `notes/rejected/process/2026-12-27-mechanical-comment-stripping-and-same-model-debate-proof.md` 封死 4 条高诱惑复犯路径，并在 `docs/policy.md` / `docs/testing.md` 原地挂 1 行短指针（满足 Gate 16f）；② `docs/testing.md` §一.5 原地补 2 行定向非劣效消融口径（不改任何 `§` 节号） | `notes/rejected/process/...`、`docs/policy.md`、`docs/testing.md` |

## 切片台账

| 切片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| S1 | `checks/eval/` 真尺子修复与 L2 防呆（`patches/`/`headless.patch.yml` watch、`sdk` 非法专席拦截、7 用例修复与 `dataset_sha` 刷新、`--gate-mode non-inferiority`、`--mode replay` 非消融声明） | 已完成 | 先红后绿（`audit-only` 实报 7 处误配后归零）；`typecheck` 5/5、`lint` 0、`dup` 0、`test:checks` 51 文件 442/442、`eval --audit-only` 37/37、`eval --mode replay --metamorphic` 37/37 + 6/6（附 wiring-only 声明）、`eval --mode noop` 0/37 零泄漏 |
| S2 | 根 `AGENTS.md` 3 组重复语义守恒去重 + `mistake-classes.ts` 基线 JSON 对账守卫 + 账本与 `2026-12-23` Note 事实层去漂移 | 已完成 | `AGENTS.md` 13,967B→13,393B（-574B，语义守恒对账见提交说明）；`mistake:classes` 先红（M3 37 vs 0）后绿（exit 0）；`typecheck` 5/5、`lint` 0、`dup` 0、`test:checks` 51 文件 445/445、`verify` 17/17、`rule:enforcement` 0 MUST HANDLE |
| S3 | `notes/rejected/process/2026-12-27-mechanical-comment-stripping-and-same-model-debate-proof.md` 负知识正本 + `docs/policy.md`/`docs/testing.md` 入链与 Track C 口径内化 + 同变更收口归档 | 已完成 | 负知识正本已落盘并挂链至 `docs/policy.md` §三与 `docs/testing.md` §九；`docs/testing.md` §一.5 内化 Track C 定向非劣效消融口径（不改任何 `§` 节号）；本卡与研究目录随同变更归档；终验 `pnpm check` 216 文件 1707/1707（`checks=51 spec=162 e2e=2 live=1`）+ `verify` 17/17、`pnpm probe:gates` 36/36、`eval --audit-only` 37/37、`mistake:classes` & `rule:enforcement` exit 0、`vendor/dsh` 与 `packages/dsh-smart-assistant/` 零改动 |

## 验收标准

1. **S1 确定性负控与回放全绿**：`tests/checks/` 新增先红后绿单测覆盖 `patches/` pin 过时拦截、`engine: sdk` 非 `chief` `seat:` 拦截、以及 `evaluateMigrationGate` 的 `non-inferiority`（含低样本拒放行、零负翻转、100% vs 100% 通过）与原 `superiority` 行为不退化；`pnpm eval -- --mode replay --metamorphic` 与 `--mode noop` 全绿。
2. **S2 语义守恒与净减法**：提交说明附根 `AGENTS.md` 逐条语义守恒对账表，确认保留 Gate 16g 字面、`#1–#14` 编号与 #2/#9/#10 L2 盲区红线且净字节下降；`pnpm mistake:classes`、`pnpm rule:enforcement`、`pnpm test:checks` 全部通过。
3. **S3 零漂移合规**：新 `notes/rejected/` 严格满足 4 行头、必需小节、重启条件与活 `docs/` 原地直链；不破坏 Gate 16f/16g 与任何代码硬编码 `§` 节号。
4. **全仓门禁收口地板**：`pnpm check`（`build` → `typecheck` → `lint` → `dup` → `test` → `verify` 17/17）与 `pnpm probe:gates`、`commit-evidence` 全绿；`git status` 确认零改动生产运行源码 `packages/dsh-smart-assistant/` 与 `vendor/dsh/`；完成后同变更将本卡与研究目录迁入 `_backlog/_archive/`。

## 关闭条件

- 用户拍板授权落地 → 翻 `待落地`、补 `## 切片台账`、按 S1 → S2 → S3 逐片验证收口后归档；
- 若用户决定仅沉淀负知识不改工具链 → 路由 S3 落盘并归档本卡与研究目录。
