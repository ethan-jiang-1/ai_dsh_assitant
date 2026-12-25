---
status: 待落地
opened: 2026-12-25
---

# 收口：审计缺口全量修复（D6/D7/D8/D9/D10/D11/D13/D14/D15）

> 立卡：2026-12-25 ｜ 状态：待落地 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：否 ｜ 审查：未审
> 授权来源：用户 2026-12-25 明确要求「gap 已经 identified……弥补所有的 gap，让整个 harness 的质量提到尽可能最高……set up goal，静默自主推进，遇到困难自行克服」。

## 外部结果三要素

- **触发**：2026-12-25 只读审计（HEAD `882cd48`）识别 D6/D7/D8/D9/D10/D11/D13/D14/D15 九项缺口，其中 D13/D14/D15 为红，D6/D7/D8/D9/D10/D11 为黄。
- **用户得到**：确定性防线可机械验证、历史债有单调退出路径、文档/账本无手抄漂移、Eval 不再泄漏考场词且能留下原始证据。
- **完成条件**：九项均有真实改动与先红后绿证据；`pnpm check`、`pnpm verify` 与受影响车道通过；`vendor/dsh` 零改动；本卡归档。

**问题与期望结果：** 审计暴露了无强制规则、手抄数字漂移、轮次测试债、全量 check 长且 flaky、per-gate 负例地板只看一个 core、棘轮基线可自增、M1 按形状补丁反复复发、Eval cwd 泄题且无真盲评/raw transcript 等缺口。期望在不新增第 18 道门禁、不触碰 `vendor/dsh` 的前提下逐项封死，并留下可复跑证据。

**当前情况：** 审计已锁定 HEAD `882cd48`；九项的具体证据与处方见本轮审计记录。现有 Gate 1–16、5 个棘轮基线、`mistake:classes`、`rule:enforcement` 与 Eval 入口均已读源码核对。

**未决问题：** 无。按审计处方实施；若某处方被真实门禁/测试证伪，回写本卡并改用更强的 L1 重切，不加散文兜底。

**下一步：** 按下方切片台账分批实施、先红后绿、每批跑对应门禁；全部完成后收口归档。

## 已知与未决

- 已核对 `docs/policy.md`、`docs/testing.md`、`_backlog/ledgers/mistake-classes.md`、`_backlog/ledgers/rule-enforcement.md` 与相关 `notes/rejected/` 边界；不重提重型 Eval 框架、覆盖率 KPI、CI retry 与 Gate 13–16 词法扩容。
- `vendor/dsh` 最高宪章：本卡所有改动只在本仓，不改、不 patch、不移动子模块。

## 验收标准

- [ ] D14：所有棘轮基线支持逐条 `reason/approver/expires`，且 CI 对基线增长硬失败；合成新增基线不再能洗绿。
- [ ] D10/D11：`protection-floor` 从每门一个 core 改为逐 core 负例覆盖，并有 2-core 只测 1 个的负例。
- [ ] D13：停止 M1 形状补丁式扩张，落地一个共享 typed fact collector / mutation corpus，覆盖旧 7 个形状。
- [ ] D15：Eval trial 的中性 cwd、无 `cabinet-eval-desk`、无考场词；raw transcript 可留证；judge/A-B 顺序互换要么真实接线，要么删除死旋钮并明确确定性-only。
- [ ] D7：删除可复算的手抄数字（9/35、346、74/657），改链到真源；audit 输出为 10/37。
- [ ] D6：`rule:enforcement --json` 的 `unenforcedQuiet` 归零；无强制规则不再写成常驻硬规则。
- [ ] D8：72 个 round 文件与 654 个 BUG 标题完成并域代谢，`asset-discipline.baseline.json` 归零/退役。
- [ ] D9：两处有界等待收敛为共享条件等待，并在共享主机负载下复跑通过；不引入 retry/sleep。
- [ ] 收口：`pnpm check`、`pnpm verify`、`pnpm verify:fast` 与受影响测试通过；`vendor/dsh` clean；卡归档。

## 方案与取舍

- 采用「先封确定性缺口，再清债」的顺序：D14/D10/D11 → D13 → D15 → D7/D6/D8/D9。
- 不新增第 18 道门禁；需要新约束时优先强化现有 Gate 2、保护地板、Eval self-check 与 CI。
- 需要改历史债时用一次性并域迁移，不以新门禁替代迁移。

## 切片台账

| 片 | 状态 | 范围 | 证据 |
|---|---|---|---|
| S0 锁卡与基线 | 已完成 | 本卡 + 活跃 issues README | 审计 HEAD `882cd48`；工作树 clean |
| S1 D14/D10/D11 | 待办 | 基线单调性、逐条审批元数据、per-core 负例地板 | 待补 |
| S2 D13 | 待办 | M1 共享事实采集器、mutation corpus、旧形状回归 | 待补 |
| S3 D15 | 待办 | Eval 去考场化、raw transcript、judge/淘汰线 | 待补 |
| S4 D6/D7/D8/D9 | 待办 | 规则减法、SSOT 数字、测试资产代谢、共享 condition wait | 待补 |
| S5 收口 | 待办 | 全量验证、归档 | 待补 |

## 关闭条件

上述验收标准全部勾选；各切片有真实命令输出；`pnpm check` 与 `pnpm verify` 通过；`vendor/dsh` 零改动；状态翻 `已结`、`可关闭：是` 后归档。
