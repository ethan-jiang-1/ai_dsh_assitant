---
status: 已结
opened: 2026-12-25
---

# 收口：审计缺口全量修复（D6/D7/D8/D9/D10/D11/D13/D14/D15）

> 立卡：2026-12-25 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — 9 项缺口均有源码/测试/文档改动与复跑证据；`pnpm check` 1617/1617 + verify 17/17
> 授权来源：用户 2026-12-25 明确要求「gap 已经 identified……弥补所有的 gap，让整个 harness 的质量提到尽可能最高……set up goal，静默自主推进，遇到困难自行克服」。

## 外部结果三要素

- **触发**：2026-12-25 只读审计（HEAD `882cd48`）识别 D6/D7/D8/D9/D10/D11/D13/D14/D15 九项缺口，其中 D13/D14/D15 为红，D6/D7/D8/D9/D10/D11 为黄。
- **用户得到**：确定性防线可机械验证、历史债有单调退出路径、文档/账本无手抄漂移、Eval 不再泄漏考场词且能留下原始证据。
- **完成条件**：九项均有真实改动与先红后绿证据；`pnpm check`、`pnpm verify` 与受影响车道通过；`vendor/dsh` 零改动；本卡归档。

**问题与期望结果：** 审计暴露了无强制规则、手抄数字漂移、轮次测试债、全量 check 长且 flaky、per-gate 负例地板只看一个 core、棘轮基线可自增、M1 按形状补丁反复复发、Eval cwd 泄题且无真盲评/raw transcript 等缺口。期望在不新增第 18 道门禁、不触碰 `vendor/dsh` 的前提下逐项封死，并留下可复跑证据。

**当前情况：** 审计已锁定 HEAD `882cd48`；修复已落在 `82f4c45` 起的连续提交，覆盖 Gate 2 棘轮治理、保护地板、Eval 可见面、文档/账本、测试资产与共享条件等待。

**未决问题：** 无。按审计处方实施；若某处方被真实门禁/测试证伪，回写本卡并改用更强的 L1 重切，不加散文兜底。

**下一步：** 按下方切片台账分批实施、先红后绿、每批跑对应门禁；全部完成后收口归档。

## 已知与未决

- 已核对 `docs/policy.md`、`docs/testing.md`、`_backlog/ledgers/mistake-classes.md`、`_backlog/ledgers/rule-enforcement.md` 与相关 `notes/rejected/` 边界；不重提重型 Eval 框架、覆盖率 KPI、CI retry 与 Gate 13–16 词法扩容。
- `vendor/dsh` 最高宪章：本卡所有改动只在本仓，不改、不 patch、不移动子模块。

## 验收标准

- [x] D14：4 份 fingerprint 基线 + 16 条 inline 豁免均有逐条审批元数据；Gate 2 与 HEAD/HEAD^ 比较，基线增长硬失败；合成新增基线不再能洗绿。
- [x] D10/D11：`protection-floor` 从每门一个 core 改为逐 core 负例覆盖，并有 2-core 只测 1 个的负例。
- [x] D13：ReadResult 事实解析支持 alias、destructure、conditional-return 与旧 7 形状；新增负例 4 类，且不再用新门禁替代前提重切。
- [x] D15：Eval trial 改中性 `work` cwd、无 `cabinet-eval-desk`、无考场词；raw transcript 单独落盘；`acceptance` 预注册淘汰线；`judge.enabled=true` 被拒绝，确定性-only 口径已写实。
- [x] D7：删除可复算的手抄数字（9/35、346、74/657），改链到真源；audit 输出为 10/37。
- [x] D6：`rule:enforcement --json` 的 `unenforcedQuiet` 归零；无强制规则不再写成常驻硬规则。
- [x] D8：72 个 round 文件与 654 个 BUG 标题完成并域代谢，`asset-discipline.baseline.json` 归零。
- [x] D9：两处有界等待收敛为共享条件等待，并在共享主机负载下复跑通过；不引入 retry/sleep。
- [x] 收口：`pnpm check`、`pnpm verify`、`pnpm verify:fast` 与受影响测试通过；`vendor/dsh` clean；卡归档。

## 方案与取舍

- 采用「先封确定性缺口，再清债」的顺序：D14/D10/D11 → D13 → D15 → D7/D6/D8/D9。
- 不新增第 18 道门禁；需要新约束时优先强化现有 Gate 2、保护地板、Eval self-check 与 CI。
- 需要改历史债时用一次性并域迁移，不以新门禁替代迁移。

## 切片台账

| 片 | 状态 | 范围 | 证据 |
|---|---|---|---|
| S0 锁卡与基线 | 已完成 | 本卡 + 活跃 issues README | 审计 HEAD `882cd48`；工作树 clean |
| S1 D14/D10/D11 | 已完成 | 基线单调性、逐条审批元数据、per-core 负例地板 | 5 份基线 `_approvals` + 16 条 inline；`v2-gates` 65/65；`protection-floor` 9/9；`test-runner` 22/22 |
| S2 D13 | 已完成 | ReadResult 别名/解构/条件返回识别与旧形状回归 | `v2-gates` 65/65；新增 4 类负例；4 个先前漏形状探针由 0 变 1 |
| S3 D15 | 已完成 | Eval 去考场化、raw transcript、acceptance、judge 死旋钮 | `eval-harness` 20/20；`audit-only` 10/37；`transcriptPath` + `acceptanceFailures` 报告字段 |
| S4 D6/D7/D8/D9 | 已完成 | 规则减法、SSOT 数字、测试资产代谢、共享 condition wait | `rule:enforcement` unenforcedQuiet 0；72 文件改名、654 标题剥离；`asset-discipline` 基线归零；两处 host 回归 19/19 |
| S5 收口 | 已完成 | 全量验证、归档 | `pnpm check` 1617/1617 + verify 17/17；`pnpm verify:fast` 17/17；typecheck 5/5；lint/dup 0；`vendor/dsh` clean |

## 关闭条件

上述验收标准全部勾选；各切片有真实命令输出；`pnpm check` 与 `pnpm verify` 通过；`vendor/dsh` 零改动；状态翻 `已结`、`可关闭：是` 后归档。

## 收口结果（2026-12-25）

- **D14/D10/D11**：新增 `_approvals` 逐条审批、历史对比 monotonic guard、`protection-floor` 逐 core 负例地板；合成新增 baseline 与无负例 core 均会红。
- **D13**：`collectFailOpenCollapses` 增加 ReadResult kind 别名/解构与条件返回识别，旧 7 形状回归保留。
- **D15**：Eval 改 `runtime/tmp/work` 不透明 cwd、`cabinet-desk` 中性 marker、`transcriptPath` 原始 trace、`acceptance` 预注册线；`judge.enabled=true` 由配置审计拒绝。
- **D6/D7/D8/D9**：规则台账 0 条 `unenforcedQuiet`；手抄计数改链；72 round 文件与 654 BUG 标题清零；共享 `waitForCondition`；全量 `pnpm check` 1617/1617 + verify 17/17、typecheck 5/5、lint/dup 0。
- **发布面**：`pnpm export-dist` 刷新 `_dist` 手册；`vendor/dsh` 零改动；本卡归档。
