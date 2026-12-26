---
status: 已结
opened: 2026-12-26
closed: 2026-12-26
---

# 推敲：借鉴 `05-shape-data-and-evals` 收口两头 Schema、运行态杠杆与 Eval/测试防线

> 立卡：2026-12-26 ｜ 状态：已结 ｜ 类型：Task ｜ 可关闭：是 ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent — Waves 1–4 独立 fresh-context 4-shot 审阅 + `pnpm check` 215 文件 1646 用例 / 17 门禁全绿

**问题与期望结果：** 外部方法包 `pstack/_for_coding_agents/05-shape-data-and-evals` 提出“把 80% 精力押在左头 Data/Schema、中间确定性脚本底座与右头不可作弊行为验收/Eval，放手易折旧的中间 `How`”。本仓虽已有较强的静态门禁、五级插件测试台阶与 `checks/eval/` 骨架，但全仓源码盘点暴露出四类结构债：左头扁平大杂烩类型与边界漏验、运行态派活/回执“散文进散文出”及断链杠杆、Eval 考场词泄漏/提示答案与缺 `explain-the-number` 噪底判定、以及研发态手工脚本与审查口号化风险。期望通过分主题调研做清事实盘点与二选一方案比对，按 ROI 显性 promote 成 2–4 张边界清晰的落地 issue（不值做的明确 `不做`）。
**当前情况：** Batch A–E（Waves 1–4）已全部落地、通过独立 fresh-context 4-shot 对抗审阅并归档，全仓活跃 bug 清零：
- **Batch A（已完成并归档）**：成组 L1 修复 `BUG-1092`/`1093`/`1094` + 4 处同族边界邻格（−5 raw-fs、−3 fail-open）与 `BUG-1097`；
- **Wave 1 / Batch B（已归档 → [`261226-eval-hygiene-explain-number-and-probes.md`](./261226-eval-hygiene-explain-number-and-probes.md)）**：`BUG-1095` Eval 净室 + `explain-the-number` + `BUG-1096` `asset-discipline`（−4 unknown casts）+ Gate 5/6/7b/12 探针（33/33）；
- **Wave 2 / Batch C（已归档 → [`261226-m1-schema-unions-and-write-locks.md`](./261226-m1-schema-unions-and-write-locks.md)）**：4 个可辨识联合 + `matters:all` / `routines:sync -> routines:all` 无死锁写锁（−3 fail-open）+ `telemetry` 409 + HTTP/工具严格枚举 + 知识入库原子写；
- **Wave 3 / Batch D（已归档 → [`261226-m2a-deterministic-runtime-levers.md`](./261226-m2a-deterministic-runtime-levers.md)）**：M2-A 4 条零快照运行态确定性杠杆（B15 自动脏源指纹、`DispatchRecord.verificationReceiptSha256`、`glob(path + '/')` 恢复提示、YAML frontmatter 领先交付状态）；
- **Wave 4 / Batch E（已归档 → [`261226-m4-agent-scripts-review-and-subtraction.md`](./261226-m4-agent-scripts-review-and-subtraction.md)）**：`pnpm probe:live` + `pnpm backlog:open-bug` + 反口号对抗审查协议 + `probes/cdp/README.md` 4 节 `feature-map` + 技能/文档净减 108 行。
**未决问题：** 无。仅余 **Batch F（M2-B）** 停泊未做（`cabinet_ask` 参数扩展 + 4 层分流散文去重 + 4 个 `defineTool` `enum` 的一次性 Rung 5 金样演进），重启条件见「收口结论」。
**下一步：** 本卡已收口归档；若具备真模型 API Key，另开新卡按 M2 材料 §五重启 M2-B（已结卡永不重开）。

## 已知与未决

- **历史 ADR 与否决边界核对**（已过 ADR 三步找法：受影响域 `docs/{architecture,policy,testing}.md` 合同直链、`notes/rejected/` 全部 7 篇与 `_backlog/triggers.md` 全部 9 行）：
  - **不引入外部 Eval 框架、行覆盖 KPI、CI retry、VLM PR 门或 Zod/fast-check 重包**：受硬规则 8 与 [`2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`](../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md) 约束，重启条件未满足；本轮严守运行期零新增第三方包、`checks/eval/` 原生自研与 `judge.enabled=true` 硬拒红线。
  - **不做 TLA+ / `statechart` 形式验证**：受 [`triggers.md`](../../triggers.md) 约束（需自 R8 起连续 3 轮 M7 仍居头号类别且既有棘轮不收敛才重议）。
  - **冻结 Gate 13–16 文档词法扩容，不新增顶层 `evals/` 目录**：受 [`docs/policy.md`](../../../docs/policy.md) §二.5 与 Gate 11c 仓根闭集约束。
  - **已内化不必重造**：`ReadResult<T>`、`SafeBoundaryFs`、`shared/dream/` 按实体拆文件+lease、`recordHostVerificationReceipt` 站外 `contentSha256`、`spillOversizedDispatchReply`、`rule-enforcement.md` 强制层升维、`asset-discipline` 棘轮、Rung 5 不动点多轮转录、J1–J12 冻结浏览器旅程与 `runtime/e2e/` 隔离均已就位。
- **调研材料索引**：
  - [左头数据模型、边界校验与并发持久化盘点](../research/261226-shape-data-and-evals/261226-01-left-end-schema-and-state.md)
  - [运行时派活/回执 Schema、断链杠杆与散文去重](../research/261226-shape-data-and-evals/261226-02-agent-delegation-and-levers.md)
  - [Eval 去考场痕、`explain-the-number` 与测试第二刀](../research/261226-shape-data-and-evals/261226-03-eval-hygiene-and-test-ruler.md)
  - [研发态脚本杠杆、反官僚派活与审查升级](../research/261226-shape-data-and-evals/261226-04-coding-agent-middle-and-review.md)

## 方案与取舍

已按 4 份调研材料逐项拍板，并拆成 Wave 1–4 归口卡全量落地；M2-A 与 M2-B 的边界按 M2 §五切分，其中 M2-B 停泊未做。单卡不直接承接跨四面的代码改造，避免违背“小提交”与单责验收原则。

## 关闭条件

- 4 份研究材料均完成证据评审并定性（`调研中 → 已定性`）；
- 决定落地的方向已显性 promote 成独立落地 issue（带非空 `## 验收标准`）或已按缺陷通道转入 `BUG-NNN`；
- 决定不做的方向已记清理由与重启条件（如具持久防复犯价值则按 `issue-to-note` 沉淀至 `notes/rejected/` 或就地更新已有 owner note）；
- 本卡关闭归档时，若 [`261226-shape-data-and-evals`](../research/261226-shape-data-and-evals/README.md) 失去最后一个活消费者，同变更整目录迁入 `_backlog/_archive/research/`。

## 收口结论

- **Batch A–E（Waves 1–4）全部落地并归档**：Wave 1–4 的 4 张归口卡与 BUG-1092–1097 均已归档；全仓活跃 bug 清零。
- **Batch F（M2-B）停泊未做**：`cabinet_ask` 参数扩展 + 4 层分流散文去重 + 4 个 `defineTool` `enum` 的一次性 Rung 5 金样演进需要真模型 `--mode live` 对拍护航；当前无可用真模型 Key，本轮不做，不以未实测改动触碰 Rung 5 金样。**重启条件**：具备真模型 API Key 时，读 [M2 材料](../research/261226-shape-data-and-evals/261226-02-agent-delegation-and-levers.md) §五并另开窄卡，按升级后的 `pnpm eval -- --mode live`（`--pilot` / `explain-the-number` / `--export-blind-pairs`）定性后再落地。
- **去向：none** — 四波结果已住归档 issue、代码与测试；不另建 note。研究题 `261226-shape-data-and-evals` 的 `status` 翻 `已定性` 并随最后一个消费者同变更归档。
