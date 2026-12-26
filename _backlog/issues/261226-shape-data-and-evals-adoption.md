---
status: 推敲中
opened: 2026-12-26
---

# 推敲：借鉴 `05-shape-data-and-evals` 收口两头 Schema、运行态杠杆与 Eval/测试防线

> 立卡：2026-12-26 ｜ 状态：推敲中 ｜ 类型：Task ｜ 可关闭：否 ｜ 毕业：未定

**问题与期望结果：** 外部方法包 `pstack/_for_coding_agents/05-shape-data-and-evals` 提出“把 80% 精力押在左头 Data/Schema、中间确定性脚本底座与右头不可作弊行为验收/Eval，放手易折旧的中间 `How`”。本仓虽已有较强的静态门禁、五级插件测试台阶与 `checks/eval/` 骨架，但全仓源码盘点暴露出四类结构债：左头扁平大杂烩类型与边界漏验、运行态派活/回执“散文进散文出”及断链杠杆、Eval 考场词泄漏/提示答案与缺 `explain-the-number` 噪底判定、以及研发态手工脚本与审查口号化风险。期望通过分主题调研做清事实盘点与二选一方案比对，按 ROI 显性 promote 成 2–4 张边界清晰的落地 issue（不值做的明确 `不做`）。
**当前情况：** 已完成全仓四路源码初扫与**实现级深研排雷**（11 处关键陷阱全部查清，结论已回填至 4 份研究材料）；Batch A（[`BUG-1092`](../_archive/fixed_bugs/BUG-1092-brain-hooks-read-safe-utf8-silently-empties-write-path.md)、[`BUG-1093`](../_archive/fixed_bugs/BUG-1093-verification-receipts-and-ifc-audit-skip-entry-validation.md)、[`BUG-1094`](../_archive/fixed_bugs/BUG-1094-ledger-savers-quarantine-instead-of-aborting-on-escaped-or-unreadable.md)）已完成 L1 修复、新鲜上下文 4 枪对抗复核并归档；已显性 promote Wave 1（M3）落地卡 [`261226-eval-hygiene-explain-number-and-probes.md`](261226-eval-hygiene-explain-number-and-probes.md)（`待落地`）；明确否决病毒式品牌 ID（1,805 处调用，改用具名对象参数），并将 M2 切分为零快照扰动的 **M2-A（可落地）** 与需 live Eval 护航的 **M2-B（延后）**。
**未决问题：**
- 仅剩 **M2-B**（`cabinet_ask` 参数扩展 + 4 层分流散文去重 + 4 个 `defineTool` `enum` 的一次性金样刷新）需等待 M3 Eval 净室与 `explain-the-number` 落地后，以 `--mode live` 对拍定性；其余高信心切片均已具备完整测试与回滚计划。
**下一步：** 按风险递增顺序分批推进（步步为营、每批独立验证并过对抗复核）：
1. **Batch A（已完成并归档）**：成组 L1 修复 `BUG-1092` + `BUG-1093` + `BUG-1094`（M3/M4 边界写安全，零快照扰动）；
2. **Batch B（已 promote → [261226-eval-hygiene-explain-number-and-probes.md](261226-eval-hygiene-explain-number-and-probes.md)）**：M3 Eval 净室（`BUG-1095`）+ `explain-the-number` + `asset-discipline`（`BUG-1096`，同时净减 4 处 `unknown-casts`）+ Gate 5/6/7b/12 探针；
3. **Batch C（随后 promote）**：M1 4 个可辨识联合 + `matters`/`routines` 无死锁写锁 + `telemetry` 409 + HTTP 严格枚举；
4. **Batch D（随后 promote）**：M2-A 零快照扰动 4 把确定性杠杆（含修 `BUG-1097`）；
5. **Batch E（随后 promote）**：M4 `pnpm probe:live` + `pnpm backlog:open-bug` + `commit-adversarial-review` 升级 + 净减 ~218 行 `feature-map` 整合；
6. **Batch F（M2-B，延后）**：用升级后的 Eval 尺子护航 `cabinet_ask` / 分流散文去重 / 工具 `enum` 一次性金样演进。

## 已知与未决

- **历史 ADR 与否决边界核对**（已过 ADR 三步找法：受影响域 `docs/{architecture,policy,testing}.md` 合同直链、`notes/rejected/` 全部 7 篇与 `_backlog/triggers.md` 全部 9 行）：
  - **不引入外部 Eval 框架、行覆盖 KPI、CI retry、VLM PR 门或 Zod/fast-check 重包**：受硬规则 8 与 [`2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`](../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md) 约束，重启条件未满足；本轮严守运行期零新增第三方包、`checks/eval/` 原生自研与 `judge.enabled=true` 硬拒红线。
  - **不做 TLA+ / `statechart` 形式验证**：受 [`triggers.md`](../triggers.md) 约束（需自 R8 起连续 3 轮 M7 仍居头号类别且既有棘轮不收敛才重议）。
  - **冻结 Gate 13–16 文档词法扩容，不新增顶层 `evals/` 目录**：受 [`docs/policy.md`](../../docs/policy.md) §二.5 与 Gate 11c 仓根闭集约束。
  - **已内化不必重造**：`ReadResult<T>`、`SafeBoundaryFs`、`shared/dream/` 按实体拆文件+lease、`recordHostVerificationReceipt` 站外 `contentSha256`、`spillOversizedDispatchReply`、`rule-enforcement.md` 强制层升维、`asset-discipline` 棘轮、Rung 5 不动点多轮转录、J1–J12 冻结浏览器旅程与 `runtime/e2e/` 隔离均已就位。
- **调研材料索引**：
  - [左头数据模型、边界校验与并发持久化盘点](../research/261226-shape-data-and-evals/261226-01-left-end-schema-and-state.md)
  - [运行时派活/回执 Schema、断链杠杆与散文去重](../research/261226-shape-data-and-evals/261226-02-agent-delegation-and-levers.md)
  - [Eval 去考场痕、`explain-the-number` 与测试第二刀](../research/261226-shape-data-and-evals/261226-03-eval-hygiene-and-test-ruler.md)
  - [研发态脚本杠杆、反官僚派活与审查升级](../research/261226-shape-data-and-evals/261226-04-coding-agent-middle-and-review.md)

## 方案与取舍

待基于 4 份调研材料逐项拍板并拆分落地 issue；单卡不直接承接跨四面的代码改造，避免违背“小提交”与单责验收原则。

## 关闭条件

- 4 份研究材料均完成证据评审并定性（`调研中 → 已定性`）；
- 决定落地的方向已显性 promote 成独立落地 issue（带非空 `## 验收标准`）或已按缺陷通道转入 `BUG-NNN`；
- 决定不做的方向已记清理由与重启条件（如具持久防复犯价值则按 `issue-to-note` 沉淀至 `notes/rejected/` 或就地更新已有 owner note）；
- 本卡关闭归档时，若 [`261226-shape-data-and-evals`](../research/261226-shape-data-and-evals/README.md) 失去最后一个活消费者，同变更整目录迁入 `_backlog/_archive/research/`。
