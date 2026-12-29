---
topic: Round 1-3 去重台账与 1,121 张缺陷卡后棘轮定量取证
intent: 建立绝对反重复边界，并用盘上实测代码规模、churn 热点与后棘轮 M1-M12 漂移数据证明为何必须进行第 4 轮结构性根治
---

# 01 · Round 1–3 去重台账与 1,121 张缺陷卡后棘轮定量取证

> 方法底座：`mattpocock-skills/_for_coding_agents/06-what-and-eval-not-how/`（核心方程：可靠系统 = 领域概念与 Schema + 公开 Seam 边界 + 硬不变量与不可糊弄的验收/Eval + AI 自治局部实现）叠加 `01`–`05` 与 `_faq_on_digest/{09,10,13}`。
> 取证基准：仓根 `HEAD = ba426b4`（2026-12-29），所有数字均为当日磁盘与 Git 实测。

## 一、前三轮已完成台账（本轮绝不重复）

| 轮次 | 代表提交 | 已落地内容（不重做） | 仍未解决的深层残余 |
|---|---|---|---|
| **Round 1** | `bdae696` | 建立 [`CODING_STANDARDS.md`](../../../CODING_STANDARDS.md)、[`GLOSSARY.md`](../../../GLOSSARY.md)、[`checks/eval/human-sampling-checklist.md`](../../../checks/eval/human-sampling-checklist.md)；下线日常 Gate 11d 安装手册跟踪与 `Class-Premise:` 样板尾注；收窄 `EVAL_PROMPT_WATCH_PATHS`；硬化 DREAM 与 `memory-llm-seams.ts`；拆分 `state-route.ts` | 只做了地基文档与单点收窄；未碰 18/19 无类型 HTTP 路由、客户端并发原语、测试假桩与 52s 快道 |
| **Round 2** | `46aca2e..6cc8bee` | 拆分 `src/core/` 为 8 个按域入口（导出 `770 → 509` 类规模、断 2 条类型环、扩 Gate 01 全消费面语料）；抽出 `KeyedSerialQueue` + `writeJsonCas`；拆分 `verify-tool`、`cabinet-panel`、`SeatLifecycleCoordinator`、`HostExtensionRegistry`、`SessionPromptState`；把 M6 解析器与 `CabinetStateWireShape` 收进 `src/shared/`；加 `pnpm tdd` 与 `cabinet-real-controller-seams.spec.ts`；冻结 Gate 1–4 & 13–16 | `src/host/` 仍有 8 个 `>1,100` 行文件与 50 处可变内存容器；`core` 仍余 119 个 test-only 与 30 个零消费导出；`pnpm tdd` 实测仅 `core` 走快道且仍需 6.17s，`host`/`client` 仍 40–52s；18/19 路由仍无共享类型契约 |
| **Round 3** | `43d28f9..7a1ea40` + `ba426b4` | 新增 [`docs/contracts/agent-behavior.md`](../../../docs/contracts/agent-behavior.md)（`AB-1..AB-28`）；50 条 eval 用例挂 `clause` 可追（`auditEvalClauseTraceability`）；Option 1 统计门槛校准（`SECURITY_MINEFIELDS` 零容忍 + `coreRedlineMinPassPowerK: 0.85` + `coreRedlineMinPassAtK: 1`）；两轮 `50×3` live 过线并刷 pin 至 `461599b`；`ba426b4` 修 `BUG-1121` 统一 heading 归属 | 为保 `pins.prompt_sha` 未动，`ba426b4` 故意延期修 `verify-deliverable-tool.ts:199` 现网谎言；`harness-adapter.ts:831` 假桩仍漂移；48/50 用例单轮、10 例滞留 `engine: sdk`；Lobby 仍暴露 `cabinet_ask`；Track C 消融与 `pnpm eval:sample` 未建 |

前三轮每一轮都在正确的方向上推进了一层，但**没有一轮触及「写码当下反馈速度」「跨端契约强类型」「伪薄宿主状态核分离」「评估 pin 逆向激励」这四台仍在持续产 bug 的机器**。

## 二、1,121 张缺陷卡与代码体量宏观解剖

- **提交与缺陷密度**：全仓 `799` 次提交中 `241` 次提及 `BUG-`（**30.2%**）；近两周仍有成批集中修复（`2026-12-20` 12 次、`12-21` 20 次、`12-23` 25 次、`12-25` 14 次、`12-27` 10 次）。
- **代码体量结构失衡（行数实测）**：
  - 生产 `src/`：**70,669 行**（`core` 26,258 / `host` 23,456 / `client` 19,518 / `shared` 1,437）
  - 测试 `tests/`：**88,097 行**（`core` 22,742 / `host` 29,235 / `client` 19,260 / `checks` 16,584 / `composition` 276）
  - 治理与工具 `checks/` + `tools/` + `probes/`：**46,380 行**（达生产代码体积的 **65.6%**）
  - 提示词/规则/蓝图/补丁：`presets` 731 + `packs` 302 + `patches` 471 = 1,504 行
  - 现态文档与技能：`docs` 1,493 + `notes` 2,650 + `.agents/skills` 883

一个 `70.7K` 行的应用背着 `46.4K` 行的检查/工具/探针代码（比值 `0.66:1`），说明过去遇到 bug 的默认反射是**堆外围检查器、脚本和事后审计轮次**，而不是把非法状态压回生产架构与强类型边界。

## 三、2026-12-23 棘轮前后 M1–M12 错误类迁移表

数据来源：[`_backlog/ledgers/mistake-classes.md`](../../ledgers/mistake-classes.md) 历史窗口（`BUG-671..1013`，343 张） vs 当前实跑 `pnpm mistake:classes`（`BUG-1014..1121`，盘上 **108** 张卡：已修 106 / 挂起 2 / 活跃 0，共 **206** 条类声明，多类卡重复计入各所属类）。

| 类别 | 历史（343 张） | 后棘轮（108 张） | 趋势判断 |
|---|---:|---:|---|
| **M3** 路径围栏 | 108 (31.5%) | 7 (6.5%) | **显著收敛**——L1 单一门面 + L2 `rawFsImportRatchetProblems` 清零有效 |
| **M2** 机密/污点/越权 | 148 (43.1%) | 9 (8.3%) | **显著收敛**——物理三档 + `ifc` 单一入口有效 |
| **M4** fail-open 静默回落 | 69 (20.1%) | 14 (13.0%) | **明显下降**——L2 `failOpenCollapseRatchetProblems` 清零有效 |
| **M10** 截断/上限/预算 | 48 (14.0%) | 6 (5.6%) | **显著下降** |
| **M7** 并发/竞态/乐观锁 | 52 (15.2%) | 13 (12.0%) | 略降但绝对量仍高（已越熔断线 4.3×） |
| **M5** 表示变体 | 47 (13.7%) | 13 (12.0%) | 持平——共享对抗语料仍只有 1 个消费者 |
| **M11** UI 错误态/a11y/i18n | 57 (16.6%) | 16 (14.8%) | 持平——UI 异步竞态与局部错误槽缺乏共享原语 |
| **M6** ParseGap 解析分歧 | 62 (18.1%) | 20 (18.5%) | 持平——仍有 `compat` 入口与内联 fallback |
| **M8** 双投影/双实现/SSOT 漂移 | **64 (18.7%)** | **36 (33.3%)** | **失控升至 #1，占比接近翻倍** |
| **M9** 时序/生命周期/撤销/重试 | **82 (23.9%)** | **27 (25.0%)** | **稳居 #2，四分之一新卡仍犯同类错** |
| **M1** 门禁/评测/发布假绿绕过 | **37 (10.8%)** | **26 (24.1%)** | **暴涨至 #3，占比翻 2.2 倍** |
| **M12** 测试自身锁错/夹具漂移 | **30 (8.7%)** | **18 (16.7%)** | **暴涨至 #5，占比翻 1.9 倍** |

**核心规律一目了然**：凡是靠 **L1 架构收口 + 棘轮清零**（M2、M3、M4）把非法状态变成「写不出来」的类别，全部断崖式下跌；凡是仍靠散文约定、手工影子表、无类型 JSON 隧道与慢测试硬扛的类别（M8、M9、M1、M12），全部逆势暴涨。

## 四、Git 修复热点铁证（2026-12-15 以来 `fix` / `BUG-` 提交前 25 文件）

按 `git log --since="2026-12-15" --grep="fix\|BUG-" -i --name-only -- packages/dsh-smart-assistant/src checks` 实测前 25 名：

1. `checks/eval/suite.yaml`（**30** 次，全仓修复热点第 1）
2. `packages/dsh-smart-assistant/src/host/service.ts`（21）
3. `packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts`（20）
4. `packages/dsh-smart-assistant/src/host/growth-coordinator.ts`（20）
5. `checks/gates/architecture-boundary.ts`（**19**，2,897 行）
6. `packages/dsh-smart-assistant/src/host/routes/brain-routes.ts`（17）
7. `packages/dsh-smart-assistant/src/client/contract/api.ts`（17）
8. `packages/dsh-smart-assistant/src/host/host-fs-gateway.ts`（16）
9. `packages/dsh-smart-assistant/src/host/brain-hooks.ts`（16）
10. `packages/dsh-smart-assistant/src/host/roster-bridge.ts`（15）
11. `packages/dsh-smart-assistant/src/host/ifc-hooks.ts`（15）
12. `packages/dsh-smart-assistant/src/host/matter-coordinator.ts`（14）
13. `checks/verify/run.ts`（14）
14. `checks/eval/lib/harness-adapter.ts`（14）
15. `packages/dsh-smart-assistant/src/host/verify-tool.ts`（13）
16. `packages/dsh-smart-assistant/src/host/dream-coordinator.ts`（13）
17. `packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts`（13）
18. `packages/dsh-smart-assistant/src/host/memory-write-facade.ts`（12）
19. `checks/eval/lib/grader.ts`（12）
20. `checks/eval/lib/config-audit.ts`（12）
21. `packages/dsh-smart-assistant/src/host/routine-coordinator.ts`（11）
22. `packages/dsh-smart-assistant/src/core/roster/portability.ts`（11）
23. `packages/dsh-smart-assistant/src/core/growth/proposals.ts`（11）
24. `checks/eval/run.ts`（11）
25. `packages/dsh-smart-assistant/src/host/seat-lifecycle.ts`（10）

前 25 个修复热点中：**`src/host/` 占 15 席、`checks/` 自身占 7 席、`src/core/` 仅 2 席、`src/client/` 1 席（正是无类型隧道 `contract/api.ts`）**。这就是「硬功夫失位 + 元系统自噬」最直接的法医证据。

## 五、ADR 三步找法与已否决禁区核对

已逐份核对活跃 `notes/rejected/`（9 份决策文档，含 4 份与本轮治理/测试直接相关）与 [`_backlog/triggers.md`](../../triggers.md)：

1. [`notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`](../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md)：本轮零重型框架、零行覆盖率 KPI、零 retry、零 VLM PR 阻断门。
2. [`notes/rejected/testing/2026-12-09-test-lane-split-for-probe-harness.md`](../../../notes/rejected/testing/2026-12-09-test-lane-split-for-probe-harness.md)：本轮不拆分 `pnpm test` 探针表车道；仅优化 `pnpm tdd` 单文件开发快道消费已构建 `vendor/dsh` `lib/`。
3. [`notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md`](../../../notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md) 与 [`docs/policy.md`](../../../docs/policy.md) §二.5：本轮**零新增 Gate 1–4 或 Gate 13–16 词法门禁**。
4. [`notes/rejected/process/2026-12-27-mechanical-comment-stripping-and-same-model-debate-proof.md`](../../../notes/rejected/process/2026-12-27-mechanical-comment-stripping-and-same-model-debate-proof.md)：不剥 `BUG-NNN` 注释、不混注释审查进高危 4-Shot、未完成 Track C `--repeat 10 --gate-mode non-inferiority` 消融前绝不删减运行态提示词。
5. [`notes/rejected/process/2026-12-28-daily-release-manual-and-class-premise-ceremony.md`](../../../notes/rejected/process/2026-12-28-daily-release-manual-and-class-premise-ceremony.md)：不恢复日常 Gate 11d 安装手册跟踪，不恢复 `Class-Premise:` 样板 trailer。
6. [`_backlog/triggers.md`](../../triggers.md)：Track C 消融与 `mistake-classes` B 表 kill criterion（R8–R10）仍为活触发器，本轮方案显式承接 Track C，不重复造第二套账本。
