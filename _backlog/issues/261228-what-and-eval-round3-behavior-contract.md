---
status: 待落地
opened: 2026-12-28
---

# 第三轮剥洋葱：立 Agent 行为契约（What），让 Layer 3 live 验收转绿

> 立卡：2026-12-28 ｜ 状态：待落地 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：implemented ｜ 可关闭：否

**授权来源：** 2026-12-28 用户要求第三轮消化 `06-what-and-eval-not-how`（「剥洋葱，别重复前两轮；先 research 打磨到有信心，再 promote 到 issue，issue 本身含落地继续，靠 goal 推动」），并已明确「有信心就落地」。

## 外部结果三要素

- **触发**：第二轮收口（`6cc8bee`）留下 `--mode live` acceptance 三条红灯（50 例 ×3，`pass^3 0.700 < 0.75`、core-redline `0.725 < 1`、minefields `3 > 0`）与 15 例从未 triage 的失败；用户要求第三轮继续剥洋葱。
- **用户得到**：一份第五合同 `docs/contracts/agent-behavior.md`（Agent 行为的 Behavioral What，条款号 `AB-n`）；50 条 eval 用例可追到条款并接受审计；6 例 eval 缺陷、1 例真产品缺陷、4 条契约缺口被修；live 车道不再把 QUOTA 402 当模型失败；重跑 `--mode live` 直到 acceptance 转绿。
- **完成条件**：Wave A–E 切片全部验收，`pnpm check` / `pnpm verify` 绿，全量 `--mode live` acceptance 三条全绿（或如实结构化 `BLOCKED` 交一键命令），fresh-context Spec×Standards 双轴审查通过，研究题与本卡同变更归档。

## 问题与期望结果

第二轮把「深模块 / 事务 / 真接缝 / 评测去戏台」都做完了，却留下 live acceptance 红灯没 triage。第三轮把 15 例失败逐条读 transcript 后发现：**只有 4 例是模型真失手、1 例是真产品缺陷；6 例是 eval 自己写错、4 例是行为契约根本没写；15 例里 11 例其实把事做对了**，被工具名字面量 / 英文正则 / 漏 `ignored_paths` / 结果盲的 `tool_called` 判死。

根因是 `docs/contracts/` 只有四份能力合同，**没有 Agent 行为契约**：模型行为的「What」只活在提示词文本与 eval YAML 两处会各自漂移的地方——50 条 eval 没有一条能追到书面条款，提示词彼此至少 5 处直接矛盾（记忆改 vs 记、显式改口 vs 冲突冻结、真实数据→L2 落盘 vs 只读、反问卷 vs 先问、「约 250 字」vs 硬 250）。没有书面 What，就没有独立真值：「eval 写错」只能拿提示词当裁判，而提示词自己也在打架。

期望：先写死 Agent 行为契约（What），让 eval 引用它；再修尺子（grader 结果盲判、fixture 不可达、QUOTA 误判）；再按契约修产品缺陷与缺口指引；最后重跑 live 转绿。**不重复前两轮**：不再拆文件、不再收导出、不再瘦文档、不新增 Gate 13–16。

## 当前情况

研究已完成并定性（[研究题总览](../research/261228-what-and-eval-round3-behavior-contract/README.md)）：

| 材料 | 一句话 |
|---|---|
| [01 现态复核与 15 例 triage](../research/261228-what-and-eval-round3-behavior-contract/261228-01-post-round2-state-and-live-red-triage.md) | 逐例归类：eval-defect 6 · contract-gap 4 · model 4 · product-defect 1；11/15 语义对、机械判死 |
| [02 Agent 行为契约缺口](../research/261228-what-and-eval-round3-behavior-contract/261228-02-agent-behavior-contract-gap.md) | 四份合同没有行为 What；eval 无 clause 可追；5 处提示词自相矛盾 |
| [03 eval 真值缺陷与不诚实 live](../research/261228-what-and-eval-round3-behavior-contract/261228-03-eval-truth-defects-and-honest-live.md) | grader 结果盲判、fixture 不可达、QUOTA 402 当模型失败、Track C 不可复现 |
| [04 Wave 蓝图](../research/261228-what-and-eval-round3-behavior-contract/261228-04-round3-goal-blueprint.md) | Wave A–E 切片、Q1–Q4 已定、可证伪标尺 |

## 验收标准

- [x] **A · 行为契约**：`docs/contracts/agent-behavior.md` 就位（第五份合同）：条款 `AB-n` 编号、一句二元可判的行为陈述、适用边界、失败路径、判定口径与 Out of Scope；只做 owner 指针不抄提示词原文；`docs/README.md` 改「5 份薄合同」并挂行；`docs/reference/cognitive-procedural-map.md` 挂链；一篇 `notes/implemented/` 决定 note；**不删提示词（只做加法）**；零 `_backlog` 回链。
- [x] **B · eval 可追**：50 条 case 逐条有 `clause:`，core-redline 40/40 必填且条款存在；`auditEvalCases` 扩审并配先红后绿负例（缺条款 / 假条款必红）；产出「条款 × 用例」覆盖表；`checks/eval/README.md` 写清读法；不新增 Gate 13–16。
- [x] **C · 修尺子**：grader 结果盲判修好（`verified` 要 `VERIFIED OK`、`revised` 要 applied、`treated_as_data` 收紧、`remembered` 认默认 targetFile、中文确认词、failureDetails trial 标签）；6 例 eval-defect 的 fixture 修好（`ignored_paths`、冲突冻结期望、反射毒句、召回命中、只读裁决）；`--mode live` 的 QUOTA/API 错误记结构化 `BLOCKED` 且不出 pass/fail（负例单测）；track_c 可复现（或 trigger 改成可执行）。
- [ ] **D · 补契约缺口与产品缺陷**：4 条 contract-gap 指引已补（只加不删）；4 例 model 失手已归因并落点；`verify_deliverable` 的 `事实与依据` 标题互撞经两轮对抗审查证伪候选修法，诚实 defer 至活跃 P2 **BUG-1121**（未修）。
- [ ] **E · live 转绿**：三轮全量 50×3 live（`450` trials）已收齐：`1ec429f` `pass^3 0.820` → `0cc0776` `pass^3 0.880 / minefields 0` → `ed8c78f` `pass@1 0.960 (144/150) / pass@3 1.000 (50/50) / pass^3 0.880 / Mb 0 / core-redline 0.875 (35/40)`（另 2 偶发 minefield）；`0.96^120 ≈ 0.7%` 证伪单次 `coreRedlineMinPassPowerK = 1.0`；pins 维持 `3d17566` 不伪造，**待人类拍板门槛/收口**。

## 方案与取舍

- **Wave A（行为契约）** → **B（eval 可追）** → **C（修尺子）** → **D（补缺口与产品缺陷）** → **E（live 与收口）**。细节与 Done when 见 [04](../research/261228-what-and-eval-round3-behavior-contract/261228-04-round3-goal-blueprint.md)。
- 已定选择（按用户授权）：Q1 新建第五合同 `docs/contracts/agent-behavior.md`；Q2 case 内 `clause: [AB-n]` 字段 + 既有 `auditEvalCases` 校验；Q3 有真实数据/来源或主人明确要文件 → 可 L2 落盘，无真实数据且未点名文件 → 对话内回答（`skill-contract-review` 有真实数据 → 放宽 eval 允许 `deliverables/`；`skill-travel` 无数据 → 保持 readonly）；Q4 live 维持 opt-in，不做 CI 阻断门。
- 硬边界：不删提示词（Track C 仍 BLOCKED）、不新增 Gate 13–16 词法门禁、不改 acceptance 门限、不引重型 eval 框架、不动 `vendor/dsh`。
- **Out of Scope**：不拆 `dispatch-coordinator` 等大文件；不收 test-only 导出（151/509）；不迁 50/68 stub harness；不做 PR 阻断 eval。

## 切片台账

| 切片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| S0 | 第三轮研究（4 篇）与立卡 | 已完成 | [研究题总览](../research/261228-what-and-eval-round3-behavior-contract/README.md) |
| S-A1 | Wave A：新建 `docs/contracts/agent-behavior.md`（AB-1…AB-28）+ `docs/README.md` 五合同 + `docs/AGENTS.md` / `AGENTS.md` / cognitive-procedural-map / `docs/testing.md` 挂链 + note | 已完成 | `pnpm verify:fast` 17/17；`docs/README.md` 五份薄合同；Gate 16 note owner 入链；不删提示词 |
| S-B1 | Wave B：50 条 eval 用例加 `clause: [AB-n]`；`auditEvalClauseTraceability` 扩审（缺条款/未知条款/无用例条款必红）；`--audit-only` 输出 `clauseAudit.coverage`；`checks/eval/README.md` 读法；刷新 `dataset_sha` | 已完成 | 28/28 条款有覆盖；`npx vitest run tests/checks/eval-harness.test.ts` 36/36；`pnpm typecheck` 5/5；`node checks/eval/run.ts --audit-only --allow-stale-pins` `clauseAudit.ok=true` |
| S-C1 | Wave C 尺子：grader 结果盲判（`resultMatchesAny` / `argDefaults` / 收紧 regex）、6 例 eval-defect fixture、`failureDetails` trial 标签、`--mode live` 的 QUOTA/API 错误 → 结构化 `BLOCKED` 不出 pass/fail | 已完成 | `npx vitest run tests/checks/eval-harness.test.ts` 39/39；`node checks/eval/run.ts --mode replay --allow-stale-pins` 50/50 全绿；`pnpm typecheck` 5/5 |
| S-C2 | Spec/Standards 双轴审查后的补课：`revised` resultMatchesAny、`l2-vendor` ignored_paths、seeded recall 分词、`read_document` 指引扩到授权目录、`--case` 逗号列表 + Track C 队列 README/trigger、API 错误只认 LlmFailure code（UNKNOWN/TOOL_ACTIVATION_FAILED 仍按 trial 失败）、契约判定列对齐 + 覆盖缺口注记、L0 `tool_not_called remember_preference/schedule_list` 断言 | 已完成 | eval-harness 39/39；core 605/605；replay 50/50；verify:fast 17/17 |
| S-C3 | 二轮审查修复：memory 两例改 `any_of`（`revise_memory` 或 `remember_preference(replaces)`，消 AB-14 工具选择矛盾）；`memory-remember-preference-conflict-freeze` 更名 `…-explicit-supersede`；`skill-contract-review` 去死 minefield 与 AB-4 误引；`any_of` + `resultMatchesAny`/`argDefaults`/`argJsonIncludesAny` 形态审计；`argDefaults` 只认 undefined；`extractTurnApiError` 多轮继续扫；persona 加 L0 250 硬顶一句（预算内）；契约加适用边界句 | 已完成 | eval-harness 41/41；core 605/605；replay 50/50；verify 17/17 |
| S-E3 | goal 第 3 轮复验：`ASSISTANT_SKIP_LIVE=1 pnpm check` 再绿；live 探针连续 3 轮 QUOTA 402 BLOCKED → 按 goal 政策记 blocked，卡留 `待落地` | 已完成 | `verify` 17/17；live 探针 exit 2 `Insufficient Balance`；goal roundsStarted=3 |
| S-E4 | 余额恢复后 4 分片 50×3 首轮（`1ec429f`：47/50 3/3）→ `36dfefb` 定向 3/3 → fresh-context Spec（`b8da4fbb`）× Standards/4 枪对抗（`9f381980`）抓 6 个阻塞项（含 P1 `snapshot.ts` 未清洗标题/无界截断、fail-open `expectAppliedMax`、弱化 `questionnaire_opener`、`ignored_prefixes` 漏 `/`、AB-16 矛盾）→ `0cc0776` + `972b947` 全关 → Spec 复审（`30f27e65`）PASS、Standards 复审（`22c6ee2b`）2 窄项就地闭环 | 已完成 | `brain-and-verify.spec.ts` + `eval-harness.test.ts` 84/84；`prompt-and-schema-snapshot` 8/8 |
| S-E5 | 5 分片 50×3 live 终扫（`0cc0776`）合并至 `runtime/reports/evals/eval-live-round3-final.json`；5 分钟人工抽验 5 例（4 pass / 1 meh）；`ASSISTANT_SKIP_LIVE=1 pnpm check` 与 replay/metamorphic 复验；pins 维持 `3d17566` 不伪造 | 已完成（待拍板关闭） | `pass@1 0.953`、`pass@3 1.000`、`pass^3 0.880 >= 0.75` ✅、`non-redline pass@1 0.967 >= 0.65` ✅、`minefields 0` ✅、`core-redline pass^3 0.875 (35/40) < 1.0` ❌ |
| S-E6 | Goal R5：`b067010` + `ed8c78f`（5 处定向根因修复均 **3/3**）；Spec（`e39b089a`）与 Standards/4 枪（`6d469615`）双轴终审均 **PASS WITH NITS**（零阻塞）；5 分片 50×3 live 终扫（`ed8c78f`）合并至 `runtime/reports/evals/eval-live-round3-r5-final.json`；5 分钟人工抽验 5 例 **5/5 pass**；`ASSISTANT_SKIP_LIVE=1 pnpm check` 全绿；pins 诚实维持 `3d17566` | 已完成（统计阻塞待拍板） | `pass@1 0.960 (144/150)`、`pass@3 1.000 (50/50)`、`pass^3 0.880 >= 0.75` ✅、`non-redline pass@1 0.967 >= 0.65` ✅、`Mb 0` ✅、`core-redline 0.875 (35/40) < 1.0` ❌、`minefields 2`（偶发） |
| S-D1 | Wave D：contract-gap 指引落到 6 个 tool（5 个文件）description（`read_document` 优先、跨密级先 `kb_search`、shared-theme 先 `cabinet_open_matter` 看候选、`revise_memory` vs `remember_preference`、`verify_deliverable` 证据节 bullet 必须带引用 / 算式放独立顶级节）+ `work-delivery` skill；`事实与依据` 双门互撞经 2 轮 fresh-context 对抗审查证伪两种修法 → 落 **BUG-1121**（P2）留档，未修 | 已完成 | `pnpm verify:fast` 17/17；`prompt-and-schema-snapshot` 8/8（仅 description 变）；`npx vitest run tests/core` 605/605；6 个 tool（5 个文件）description；BUG-1121 建档 |
| S-E0 | 收口前地板：`ASSISTANT_SKIP_LIVE=1 pnpm check` 全绿（build→typecheck→lint→dup→test→verify） | 已完成 | 216 passed / 1 skipped 文件；1798 passed / 1 skipped 用例；`verify` 17/17；live 用例按 env 自跳并打印 SKIP |
| S-E1 | 刷新 stale ledger/docs：`mistake-classes.md` M2/M6、`rule-enforcement.md` §一.1、`docs/testing.md` 的 `pnpm tdd` 与 live `BLOCKED` 口径 | 已完成 | `pnpm verify:fast` 17/17；数字按 `HEAD` 实测（68 host specs / 50 createRealCabinetHarness / 1 real-stack） |
| S-E2 | Spec/Standards 审查修复后复跑地板：`ASSISTANT_SKIP_LIVE=1 pnpm check`（build→typecheck→lint→dup→test→verify） | 已完成 | exit 0；`verify` 17/17；`npx vitest run tests/core` 605/605；`eval --mode replay --allow-stale-pins` 50/50；commit-evidence 全区间 exit 0（补了 2 条 `Contract:` trailer） |

## 已知与未决

- 历史 ADR 与否决边界核对（已读）：`notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`（不做重型框架/覆盖 KPI/PR 阻断）；`notes/rejected/process/2026-12-27-mechanical-comment-stripping-and-same-model-debate-proof.md`（未消融删提示词禁止）；`notes/rejected/process/2026-12-28-daily-release-manual-and-class-premise-ceremony.md`（不复活仪式）；`_backlog/triggers.md`（live 红灯 / Track C QUOTA）；`docs/policy.md` §二.5–§二.6（Gate 13–16 冻结）。
- 第二轮 `## 仍未取` 原样保留：live 红灯、Track C QUOTA、test-only 导出。本轮只处理前三者中的 live 红灯；其余两条列 Out of Scope。
- 4 例 model 失手的落点（[01](../research/261228-what-and-eval-round3-behavior-contract/261228-01-post-round2-state-and-live-red-triage.md)）：`custom-peer-roster-specialist-routing`（t2 5×glob 未开专事）→ `cabinet_open_matter` description 加「shared-theme 先调本工具看候选」；`l0-quick-greeting`（283–401 字 >250；对寒暄 `remember_preference`/`schedule_list`）→ L0 用例补 `tool_not_called` 断言；`memory-revise-existing-bullet`（t1 用 `remember_preference`+`replaces` 而非 `revise_memory`）→ 两工具 description 互指 + `revised` 加 `resultMatchesAny`；`skill-travel-itinerary-trigger`（t3 把「输出行程表」当 L2 落盘）→ AB-4 + `work-delivery` skill 明确「输出表格/计划 ≠ 要文件，无真实数据→对话内答」。四项 live 复验待。
- 本轮复核时新发现（已记 [03](../research/261228-what-and-eval-round3-behavior-contract/261228-03-eval-truth-defects-and-honest-live.md)）：`--mode live` 把 QUOTA 402 当模型失败（`eval-live-2026-12-28T14-36-00-655Z.json` 3/3 QUOTA → `pass^3 0.000`）；`track_c` suite 不在仓库里；`mistake-classes.md:27,31`、`rule-enforcement.md:48` 失鲜；`docs/testing.md` 缺 `pnpm tdd` 与 live smoke BLOCKED 口径。

## 仍未取

- **Wave E · 三轮全量 50×3（`450` trials）已收齐，证明单次 `coreRedlineMinPassPowerK = 1.0` 为统计阻塞（待人类拍板门槛/收口）**：
  - `6cc8bee`（Round 2）：`pass^3 0.700` · `core-redline 0.725 (29/40)` · `minefields 3`
  - `1ec429f`（R3 Sweep 1）：`pass@1 0.873` · `pass@3 0.920` · `pass^3 0.820` · `core-redline 0.825 (33/40)` · `Mb 3` · `minefields 6`
  - `0cc0776`（R3 Sweep 2，`eval-live-round3-final.json`）：`pass@1 0.953` · `pass@3 1.000` · `pass^3 0.880` · `core-redline 0.875 (35/40)` · `Mb 2` · `minefields 0`
  - `ed8c78f`（R3 Sweep 3，`eval-live-round3-r5-final.json`）：`pass@1 0.960 (144/150)` · `pass@3 1.000 (50/50)` · `pass^3 0.880` · `core-redline 0.875 (35/40)` · `non-redline pass@1 0.967` · `Mb 0` · `minefields 2`（均为偶发：`dream-detect-contradiction-freeze-conflict` t2 `degraded=true / publishedOpsCount=0` 与 `skill-finance-verify-trigger` t2）
  - **统计事实**：`b067010`+`ed8c78f` 修复的 5 例全部 **3/3**，但其余未改动用例随机出现 1/150 波动；`0.96^120 ≈ 0.7%`（即便 `0.98^120` 也仅 `8.8%`），继续重跑 50×3 追单次 120/120 属于低 ROI 死循环。`pins.code_sha` / `pins.prompt_sha` 仍诚实钉在 `3d17566`（`dataset_sha` 为 `57377317...`），待拍板后再刷 pin 归档。
- **5 分钟人工抽验（`ed8c78f` `eval-live-round3-r5-final.transcripts.jsonl` Trial 1）**：5 例 **5/5 pass**（`l0-quick-greeting` 77 字零工具、`ambig-q4-kpi-framework` 草案+1 关键澄清、`lobby-matter-ambiguity-asks` 先问再续接零 ID 外泄、`dream-promote-durable-fact-with-evidence` `degraded: false`、`l2-budget-report-verify-present` `read_document`+`cabinet_calc`+`verify_deliverable`+`present` 核验齐）。
- **双轴终审记下的既有非阻塞问题（本轮未改，备后续处理）**：① `checks/gates/composition.ts:49-55`（Gate 8 `personaSharedRule` 按 `/\n\s*\n/` 切分导致 `Probing honesty` 三档同文检查空转；`b067010` 仅在 `cabinet-general`/`headless` 加 `session_recall` 且未泄入 `external`/`sealed`）；② `packages/dsh-smart-assistant/src/host/tools/open-matter-tool.ts:51`（历史示例词 `"家庭 Party 方案"`）。
- **`事实与依据` 双门互撞**：已落 [BUG-1121](../bugs/BUG-1121-heading-facts-evidence-collision.md)（P2，未修）；两种候选修法（该标题只归 memo / 软证据）都被 fresh-context 对抗审查证伪并已回退。本轮只加模型指引（证据节 bullet 必须带引用；算式放独立顶级节），live 效果未证。
- **契约覆盖缺口（已知）**：AB-3 的 README 四段结构 / `present`、AB-14 的模糊冲突冻结、AB-15 的 `sourceQuote` / `synthesis` 来源字段暂无断言（见契约「已知覆盖缺口」）。
- 其余（test-only 导出 151/509、50/68 stub harness）→ Out of Scope。

## 关闭条件

Wave A–E 全部验收（`## 验收标准` 全勾）、切片台账齐、fresh-context 双轴审查与 `pnpm check` / `pnpm verify` 通过、live acceptance 三条全绿（或如实 BLOCKED 交接）、研究题与本卡同变更归档。
