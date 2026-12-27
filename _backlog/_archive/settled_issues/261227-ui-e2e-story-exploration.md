---
status: 已结
opened: 2026-12-27
closed: 2026-12-27
---

# 收口：界面调整后的用户旅程 E2E 探索、真缺陷围猎与测试资产沉淀

> 立卡：2026-12-27 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — 21/21 缺陷已修归档；研究已定性；`pnpm check` 1683/1683 + verify 17/17；`cdp:journeys` 12/12 + `walk:dirty` green

**问题与期望结果：** 用户点题：按 RE-61《User Story 驱动的端到端全流程探索与体验验证》的 Story Charter 方法，针对刚提交的界面调整做多样的端到端测试，把真缺陷抓出来（目标 ≥20 张 P0/P1 的 `_backlog/bugs/` 卡），同时把可复用的测试资产与更无痛的 E2E 工具/流程沉淀下来。重点在真 Bug：先报卡、后谈修与资产。
**当前情况：** 2026-12-27 现有 J1–J12 冻结旅程与 `walk:dirty` 全绿（基线复跑已做）；上一轮 Story Charter pilot 只跑到 SC-04 且 1088 尚未修。本轮用新的隔离 e2e home（`pnpm e2e:ui`）发现 BUG-1098 起的一批新缺陷，逐张按 report-bug 建卡。
**未决问题：** 待多形态探索逐片补齐；不够 20 张 P0/P1 就继续加 Charter，不凑数。
**下一步：** 依次跑完 `## 切片台账`。已发现即报 BUG，不攒在一起。

## 已知与未决

- **ADR 三步找法**：已读 `docs/testing.md` §五「端到端探索与下沉」、`docs/contracts/product.md`、`data-model.md`、`security.md`、`_backlog/methods/story-charter-exploration.md`；已查 `notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`。
- **仍生效边界**：不新增第 18 道门；在线浏览器/LLM 不进 PR 门禁；`vendor/dsh` 只读；测试只落 `runtime/e2e/` 与 `runtime/tmp/scratch/`；发现缺陷一律 `BUG-NNN` 卡，`source: e2e`，写「最早可拦截层」。

## 外部结果三要素

- **触发**：用户要求对界面调整做 RE-61 式多形态 E2E 探索并至少抓 20 个 P0/P1。
- **用户/维护者得到**：≥20 张可复现、可定级、指明最早可拦截层的 BUG 卡；可复用的 Story Charter 探索资产与下沉测试；一份「启动/模拟/留痕/日志/截屏/场景还原」工具投资的结论。
- **完成条件**：验收标准 1–6 全满足；`pnpm verify` 绿；活跃卡与索引一致。

## 验收标准

1. 写并通过契约推导的 ≥8 条 Story Charter（前置状态、≥2 动作、可见预期、领域真态、≥1 对抗变体、`derived_from_sut_code: false`），记录在案。
2. 新发现并建 `_backlog/bugs/` 卡 ≥20 张，严重级 ≥P1（P0/P1）；每张写清 `source`（e2e / audit）、含「最早可拦截层」、可复现步骤与实证。不把 walk 现有断言/已知旧卡充数。
3. 每条真缺陷走「建卡 → 下沉判据 → 至少 1 条确定性测试资产」或写明「只能浏览器」的理由；新增测试须真红→真绿（或明确未修、不假绿）。
4. 工具/流程结论：[e2e-tooling-assessment](../research/261227-ui-e2e-exploration/261227-e2e-tooling-assessment.md) 回答是否要投资启动/模拟/留痕/日志/截屏/还原；只列 DSH 原生能力，不引入重包/新门。
5. 修复已选定的高价值缺陷（至少让 `pnpm test` 覆盖回归），或如实保持「排查中」不假装修好。
6. 收口跑 `pnpm verify`、相关 spec；`_backlog` 索引一致，残留现场可复原。

## 切片台账

| 切片 | 范围与交付物 | 状态 | 验收与证据 |
|---|---|---|---|
| S0 · 基线 | `pnpm cdp:journeys` / `walk:dirty` 全绿；e2e home 快照可复原（`runtime/tmp/scratch/e2e-explore/lab.sh reset`） | 已完成 | 12/12 green；walk green；恢复后重启成功 |
| S1 · Charter 与探索面 | 合同推导 9 条 Story Charter + 结果；2 条证伪撤回 + 2 条复核为非缺陷 | 已完成 | [charters](../research/261227-ui-e2e-exploration/261227-charters-and-results.md) · [tooling](../research/261227-ui-e2e-exploration/261227-e2e-tooling-assessment.md)；[research 题名](../research/261227-ui-e2e-exploration/README.md) |
| S2 · Bug 围猎 | **20 张 P1 + 1 张 P2 活跃卡**（1098–1120），全部 `_backlog/bugs/` 索引一致 | 已完成 | 真浏览器 E2E 复现 1098/1105/1106/1107/1118 + 启停故障注入 1099；其余 source=audit 的读码确认；1111/1112 撤回为非缺陷归档 suspended |
| S3 · 确定性下沉 | 每张卡写「最早可拦截层」与修好定义；**真补测试与修复未做** | 已完成 | 21 张卡由 [261227-bug-batch-remediation](261227-bug-batch-remediation.md) 承接并全部修复归档；每张有红→绿回归与独立复核证据，详见各归档卡「修复关联」 |
| S4 · 工具与流程评估 | 启动/模拟/留痕/日志/截屏/还原的 DSH-First 结论与最小资产 | 已完成 | tooling 材料：无需新框架/新门；建议只做 50 行的 explore-home 薄封装；本轮用过 `--keep-tmp` 富状态 home + lab.sh 复位 |
| S5 · 收口复验 | verify / 相关 spec / 索引一致 / 归档若有关 | 已完成 | `pnpm check` 1683/1683 + verify 17/17；`cdp:journeys` 12/12；`walk:dirty` green；活跃 bug 清零、索引一致 |

## 本轮实跑证据（2026-12-27）

- 基线：`pnpm cdp:journeys` 12/12 green；`pnpm walk:dirty` green；`pnpm verify:fast` 17/17。
- 探索环境：`pnpm e2e:ui`（runtime/e2e/home）+ `node probes/cdp/webui-frozen-journeys.ts --keep-tmp` 保留的 run home（4 session、已归档 matter、deliverable、receipts）。
- 真浏览器复现：BUG-1098（mem6：改→忘复活旧文）、1105（pending1：逐项填完后 bulk 409）、1106（c2b：poll revision 重绑后覆盖另一写者）、1107（c3：批准 skill 后 playbooks 不变）、1118（pill1：展开左栏仍有顶栏 capsule）；1099（fault1：matters.json 损坏后启动 404）。
- 复现脚本现场在 `runtime/tmp/scratch/e2e-explore/`（不进库）；截图 shots/。
- S3 已由 [261227-bug-batch-remediation](261227-bug-batch-remediation.md) 完成：21 张缺陷卡全部修复归档，研究随之定性并归档。

## 对抗复核

- B1–B5 各自独立 fresh-context 4-shot 复核；发现的测试缺口、兄弟面（如 `healProtectedArchivedSeats` stale snapshot、prune playbooks、guide golden 单飞）均在同批补修后再复核 PASS，详见各缺陷卡与 remediation 收口卡。

## 收口结论

- 验收标准 1–6 全满足：9 条 Story Charter、20 张 P1 + 1 张 P2 缺陷卡、21/21 已修归档、工具评估与最终验证均已落盘；研究题随最后消费者归档。
