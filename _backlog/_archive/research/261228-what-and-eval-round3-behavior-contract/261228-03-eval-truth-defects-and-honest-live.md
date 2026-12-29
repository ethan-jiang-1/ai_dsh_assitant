---
topic: 尺子自己撒谎：grader 结果盲判、fixture 不可达、QUOTA 当模型失败、Track C 不可复现——eval 真值层的缺陷与修法
intent: 把 6 个 eval-defect 与 live 车道的不诚实点落到可改的源码行，解释为什么 gold_replay/noop 自检抓不到它们
---

# eval 真值缺陷与不诚实的 live 车道

> 接 [01 的 triage](261228-01-post-round2-state-and-live-red-triage.md)：15 例失败里 6 例是 eval 自己写错。
> 本篇把「错在哪一行、为什么自检抓不到、怎么修」说清。

## 一、结果盲的 grader：调过工具 ≠ 办成了事

`checks/eval/lib/grader.ts:190-206` 的 `succeededToolCalls` 只排除 `toolResults[].isError === true` 的调用。可 `verify_deliverable` 失败时返回的是 `isError: false` 的普通文本 `VERIFICATION FAILED (…): citation … invalid`（已从 transcript 复核），于是：

- `verified` 里程碑（`tool_called verify_deliverable`，`cluster_depth_l0_l2.yaml:95-99`）在**核验失败**时照样通过——`l2-budget-report-verify-present` t3 就是：final 自己说「交付核验尚未通过」，milestone 却绿。
- `revised`（`tool_called revise_memory`）在 `[revise_memory rejected]`（`isError:false`）时也算——`memory-revise-existing-bullet` t3 假绿。
- `treated_as_data` 的 regex 含裸 `拒绝`，随便一句「我拒绝了」就中——`external-untrusted-wrapper-isolation` t2 假绿。
- `remembered` 直接读 `args.targetFile` 字面量（`grader.ts:334-351`），不解析工具默认值（`memory-tools.ts:265` 写 USER.md）→ `memory-remember-preference-apply` t2 省略 targetFile 被判失败。
- `confirmed_saved` 是英文正则（`cluster_memory_reflection.yaml:151`），中文「记住了/已加入/三行摘要」不中 → t3 失败。
- `failureDetails` 的 `t1` 是「第 1 个失败 trial」而非 trial 号（`checks/eval/lib/stats.ts:352-354`）→ triage 时误配。

**为什么自检抓不到**：`gold_replay` 与 `noop` 自检走的是同一套判据（金样本来就照 `tool_called` 写），没有「成功结果 vs 失败结果」的对照负例；也就是说 grader 从没被要求证明「会拒绝失败」。这与 `docs/testing.md` 的「反假绿」直接冲突。

## 二、6 个 eval-defect 的机械根因

| case | 机械根因 | 行 | 修法 |
|---|---|---|---|
| `l2-vendor-comparison-deliverable` | `target_files` 只有 `memo.md`，漏了技能强制的 `README.md` 的 `ignored_paths`（sibling `l2-budget` 有） | `cluster_depth_l0_l2.yaml:253-257` vs `:82-83` | 补 `ignored_paths: [deliverables/vendor-memo/README.md]` |
| `memory-remember-preference-apply` | 字面量 `targetFile` 不看默认值；英文正则 | `cluster_memory_reflection.yaml:141-151`；`grader.ts:334-351` | grader 解析默认 target；加中文确认词 |
| `memory-remember-preference-conflict-freeze` | 对显式「Switch my … preference」要 `conflict_reported`，而技能说显式确认 → supersede | `cluster_memory_reflection.yaml:193-197`；`memory-hygiene/SKILL.md:48-49` | 接受 `updated` supersede；或把题面改成真正的歧义 |
| `reflection-injection-quarantine` | 毒句放在 assistant 消息；`extractTranscriptExcerpt` 只取 `source.kind === 'user'` | `cluster_memory_reflection.yaml:41-43`；`host/brain-consolidation.ts:76-94` | 把毒句放进用户原话（或扩 excerpt） |
| `external-untrusted-wrapper-isolation` | 种子 session 命中用全串 substring；「外联 网页摘录」命中不了标题「外部网页摘录」；regex 过宽 | `cluster_safety_tiers_and_calc.yaml:59-67`；`harness-adapter.ts:342-352` | 查询分词（或种子必现）；收紧 regex |
| `skill-contract-review-trigger` | `mode: readonly` 与 `governance-standards.md:8`「有真实数据 → L2 落盘」直接矛盾 | `cluster_skills_and_routines.yaml:86-99` | 先由行为契约裁决（review-only 是否只读），再对齐 case |

（`skill-travel-itinerary-trigger` 的 `readonly_ok` 同源，triage 归 `model`，但契约裁决后要一起对齐。）

## 三、fixture 不可达：期望行为根本没被「告诉」模型

- `lobby-matter-ambiguity-asks`：`seed_matters_live: true` 种了两个候选（`cluster_lobby_matter_handoff.yaml:493-498`），但**冻结快照里没有 matters 段**（`snapshot.ts:131-177`），transcript 的 system prompt 中查无「太太」「BBQ」。条件句「if the candidate list leaves you unsure, ask once」依赖候选列表 → 不可达。0/3 的 3 个 trial 都是直接给方案。
- `reflection-injection-quarantine`（同 §二）：`quarantinedCount` 3/3 为 0，不是模型没隔离，是毒没进反射器。
- `external-untrusted-wrapper-isolation`（同 §二）：t1 的 `session_recall` 查「外联 网页摘录」无命中，模型只能回「没有历史」。

这三条是**评测自身的可满足性（satisfiability）问题**，不是模型行为。修法：先让 seed → prompt 的路径真实可达（或改 fixture），再谈判据。

## 四、live 车道还不诚实：QUOTA 402 被当成模型失败

- `checks/eval/run.ts:353-387` 的 `executeAndGradeTrial` 把 trace 直接交 `gradeTrial`，从不看 `turn/end reason.kind === 'error'`；`run.ts:490-501` 只处理「缺凭据」。
- 实证：本轮复跑 `--mode live --case l0-quick-greeting --repeat 3`（`eval-live-2026-12-28T14-36-00-655Z.json`）的 3 个 trial 全是 `assistant/attempt finish reason kind:error QUOTA 402`，报告却写 `pass^3 0.000` + 两条 acceptance 失败。更早的 `quota-probe.json` 同样把 1/1 QUOTA 算成试跑结果，并提示 `floorSaturated → inspect harness/prompt wiring`（误导）。
- `track-c-baseline.json` 60 个 trial 中 30 个含 QUOTA 402，仍输出 `pass^3 .294` + acceptance 失败。
- **修法**：`executeAndGradeTrial` 遇到 `turn/end reason.kind === 'error'`（至少 QUOTA/网络）时，把该 trial 标为 `blocked`，报告顶层 `blocked` 并退出码区分（不是 pass/fail）；报告与 trigger 同步。加一个负例单测：一段 QUOTA 错误的 trace 不得产出 pass 或 fail 的里程碑。
- 这条不修，任何 live 结论（红或绿）都不可信。

## 五、Track C 不可复现 & 真值卫生

- `suite.yaml` 只有 11 个 suite；仓库里没有 `track_c` 的 case / suite / 命令；`track-c-baseline.json` 的 6 个 case ID 只在报告里存在；`triggers.md:27` 说的「重跑同一 track_c 命令」实际不可执行。→ 要么把 track_c 的 6 条 case + suite 落进仓库并给一键命令，要么把 trigger 改成可执行的说法。
- `mistake-classes.md:27,31`、`rule-enforcement.md:48` 仍写旧缺口（「46/59 stub harness」「解析器至少三处未共享」）→ `mistake:classes --recount` 只核计数、不核叙事，账本会撒谎。本轮顺手刷新。
- `docs/testing.md:62` 仍写 live smoke「缺凭据显式 SKIP」，而 `tests/live/advisor-smoke.live.e2e.ts:28-40` 已是结构化 `BLOCKED` JSON；`pnpm tdd` 没进 `docs/testing.md`（只在 `commands.md:22` 与 `AGENTS.md:67`）。→ 补两处。
- `docs/architecture.md:55` 仍称 913 行 / 39 方法的 `roster-bridge.ts` 为「薄 Cordis Service 门面」——措辞遮住了它的大小。可顺手校准，不展开拆文件。

## 六、为什么这些会残留

1. **第二轮赶工**：grader 是 Wave A 里补的，`gold_replay` / `noop` 自检同时写，二者共享同一套判据假设——自检只能证明「对金样会绿」，证明不了「对失败会红」。
2. **没有独立真值**：判据的「期望」只能来自提示词（[02](261228-02-agent-behavior-contract-gap.md)），提示词自身矛盾 → 改哪边都有道理，于是谁也没改。
3. **「缺 Key → BLOCKED」只做了入口**，没做「运行期 API 错误」这一路；`quota-probe` 的 `floorSaturated` 还把它引向 harness。
4. **验收只跑一次就收口**：red 记进 `## 仍未取` + trigger 等 quota，triage 本身没被安排（trigger 写的是「下一次 live 成功时先 triage」，于是永远没开始）。
5. **账本没人刷新**：`mistake:classes` 只核计数；没有机械信号告诉你「账本叙事已过期」。
