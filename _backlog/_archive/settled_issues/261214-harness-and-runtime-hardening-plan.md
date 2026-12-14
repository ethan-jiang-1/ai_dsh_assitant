---
status: 已结
opened: 2026-12-14
---

# 收口卡：双系统 Harness（生产研发态 × 插件运行态）全栈加固总方案（S0–S6）

> 立卡：2026-12-14 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：implemented ｜ 审查：agent ｜ 可关闭：是

**问题与期望结果：** 研究专题 [261214-single-agent-harness-borrowing](../../research/261214-single-agent-harness-borrowing/README.md) 通过对历史 568+ 已修缺陷的剖析、`HEAD 07a6a03` 十项只读实测与 3 轮源代码级对抗复核，锁定了双系统“高测试比下仍连漏 Bug”的核心结构根因：① **运行态系统 2**：协调器故障吞错/回退主席、`deleteRoutine` 异步 RMW、丢失子代理启动 `AbortController` 且未调用原生 `subagents.interrupt`、`brain-hooks` 零监听 `compaction/summary` 导致压缩后热记忆与 `sessionMemoryRev` 漂移、7 个异步宿主工具未配 `timeoutMs` 且忽略 `exec.signal`、缺 Ring 2 两段式循环/步数熔断、缺并发子代理共享 `deskDir` 写互斥（须保 `BUG-095/096`）、异步汇报信封无界直嵌正文、以及外部 `mcp__*` HTTP-200 静默失败缺告警；② **研发态系统 1**：缺少基于真实挂载的宿主工具穷举矩阵、缺少环境变量快照刷绿守卫（`DSH_SNAPSHOT=refresh`/`CABINET_UPDATE_SNAPSHOTS=1`/`UPDATE_SNAPSHOTS`/`VITEST_UPDATE_SNAPSHOT`）与 Lossy Printer 必需标记校验、Eval 禁用压缩且缺 `NOT TESTED` 独立分母 / `seed` / Rubric 预检、CDP 六条写旅程（`J1/J3/J4/J5/J7/J8`）重 DOM 轻磁盘/API 落账、客户端新增覆盖脱离 `dsh-client-test-runtime`、缺少门禁词法扩容冻结与正规退役流程、超千行热点缺乏拆瘦以及无夜间确定性 PBT + 离线 trace LTL 检查。本卡经维护者于 2026-12-14 正式批准按六阶段方案（`S0–S6`）立卡并设定 Goal 自主推进。
**当前情况：** `S0–S6` 全部交付，Owner Note 已落库 [`2026-12-14-runtime-circuit-breakers-and-harness-hardening.md`](../../../notes/implemented/architecture/2026-12-14-runtime-circuit-breakers-and-harness-hardening.md) 并从 `docs/contracts/security.md`、`docs/testing.md`、`docs/policy.md` 原地入链；Node `v24.23.0` 六层全量验证地板全绿，`vendor/dsh/` 零字节改动。
**未决问题：** 零未决问题（全部 `S0–S6` 验收标准及六层闭环已实测通过）。
**下一步：** 随本收口卡结案归档至 `settled_issues/`。

## 外部结果三要素

- **触发条件**：运行态出现协调器并发/异常中断、长对话上下文压缩、`mcp__*` 工具 HTTP-200 软失败、工具挂死/换参死循环或并发子代理共享工作区写冲突；以及研发态修改宿主工具、快照、Eval 用例、WebUI 写路径、门禁规则或千行热点文件时。
- **用户得到什么**：
  1. 运行态零静默串主席/假完成/幽灵子代理，压缩后自动无损刷新 Hot Memory，异步工具真超时，死循环先被优雅劝停、再忽视则硬熔断并可诊断，并发子代理写盘互不覆盖，大回执溢流至 `.cabinet-dispatches/`，外部 MCP 200 软故障显式告警；
  2. 研发态物理封禁无授权快照刷绿，工具新增必经契约穷举分类，Eval 可覆盖压缩悬崖与精确分母，CDP 写操作必核落盘状态，客户端新增单测跑在真 runtime（含 409），门禁遵循冻结与正规退役，热点模块瘦身，夜间有零依赖确定性不变量探针；
  3. 每一层加固都对应不可作假的先红后绿实证，且 `vendor/dsh/` 零改动、无新增第三方重依赖。
- **完成条件**：`## 验收标准` 全绿，`S0..S6` 全部落库有据，`## 切片台账` 每行填写真实 SHA 与观察数据。

## 目标与自证闭环（Goal & Proof of Correctness）

> **核心原则**：拒绝“只靠写完再跑通过一次”的伪验证；必须从**六个正交证明层**闭环证明每一次改动真的生效、真的抓得住回归、且未误伤既定合同。

| 证明层 | 核心问题（“怎么证明我做对了？”） | 强制交付机制 | 适用阶段 |
|---|---|---|---|
| **L1 · 先红后绿（Red-First Fault Proof）** | 这条测试/门禁如果退回旧代码或注入反例，是否真的会红？ | 每个新缺陷修复、新校验规则或新探针必须先观测到失败/负控拦截，再实现转绿；单测包含明确 negative control（如 `SNAPSHOT` 环境变量拦截、Rubric 缺失拒绝、合成 LTL 违规流） | `S1, S2, S3, S4, S5` |
| **L2 · DSH 真组合与 Cut-Point 重放** | 运行态逻辑在真实 Cordis 容器 + `AgentLoop` + `@deepseek-ai/dsh-llm-replay` 上是否成立，而非手写假 Stub？ | 使用 `createRealCabinetHarness` / `ctx.tools` / `ctx.systemPrompt` / `compaction/summary` 真实事件验证：异步 `TOOL_TIMEOUT`、两段式 Ring 2 熔断、原生 `subagents.interrupt`、协调器失败回滚 | `S1, S2, S3` |
| **L3 · 真实浏览器 + 磁盘落盘一致性** | Web UI 渲染成功时，磁盘与后端 API 是否真正持久化，还是 409/假绿？ | 强化 `webui-frozen-journeys.ts` `J1/J3/J4/J5/J7/J8` 的磁盘 JSON/Markdown/JSONL 验证，加上 `dsh-client-test-runtime` + `dsh-remote-mock` `409` 状态转换断言，跑通 `pnpm check:ui` 与 `pnpm e2e` | `S4, S6` |
| **L4 · Eval 抗过拟合与压缩回归** | 模型长程压缩或故障压力下是否保留核心规则与诚实语义？ | 独立开启 `enable_compaction: true` 专簇，记录 `seed`、独立统计 `notTested`、执行确定性 Rubric 预检，跑通 `pnpm eval -- --audit-only` 与 `--mode replay` | `S3, S6` |
| **L5 · 随机属性 + 离线 LTL 时序不变量** | 在未手工想到的输入组合或真实事件时间线上是否守住安全与活性不变量？ | 零第三方依赖 `Mulberry32` 确定性随机属性（`checkHardGuardSync`/`TurnCircuitBreaker`/`detectSilentMcpFailure`）+ 离线 JSONL `checkTraceInvariants`（lethal trifecta / reject 后终止 / dispatch 闭环），配快测负控 | `S5, S6` |
| **L6 · 全仓机械地板与干净分发闭合** | 类型、Lint、重复度、17+ 门禁、门禁自证负控与安装手册溯源是否全部零警告通过？ | Node `v24.23.0` 实跑 `pnpm check`、`pnpm probe:gates`、`git diff vendor/dsh` 为空；且每逢改动 `packages/dsh-smart-assistant/` 后干净树执行 `pnpm export-dist` 同步 `_dist/安装手册.md` 过 Gate 11d | `S1..S6` |

## 已知与未决

- **历史 ADR 与否决边界核对（三步找法）**：
  1. 已核受影响域合同 `docs/contracts/security.md`、`docs/testing.md` 与 `docs/policy.md`；
  2. 已核 `notes/rejected/` 与 `_backlog/triggers.md`：
     - 遵守 `2026-11-29` 否决重型 Eval 框架 / 覆盖率 PR 门 / VLM PR 门；
     - 遵守 `2026-11-27` 否决第三方重包（`S5` 不用 `fast-check`，改用零依赖 `Mulberry32`）；
     - 遵守 `2026-12-09` 否决新增独立 Probe Lane；
     - 遵守 `2026-11-30` 与仓根目录闭集（Gate 11c）：不新增根级目录、不扩 `docs/` 词数检查；
     - 遵守 `triggers.md`：`vendor/dsh` 绝对只读、`checks/verify/run-gates.ts` 保持同步串行、既有 `SKILL.md` 与 `docs/testing.md:11` 合同不破坏。
- **3 轮对抗核查锁定的 12 条源码真相（禁止违背）**：
  1. `growth-coordinator.ts` 9 处 `saveGrowthProposals` 均无跨 `await` 间隙（无需无用 JS 锁）；真实异步 RMW 在 `routine-coordinator.ts:396-402` (`deleteRoutine` `await deleteScheduleById` 后覆盖 `saveRoutines`)；
  2. `compaction/summary` 刷新利用 `agent.ts:682` 既有新请求序列机制与 `systemPrompt.assemble` 早于 `pre-step` 的时序：在 `service.ts` 加 `invalidateSessionPromptSnapshot(sid)`（清 `frozenSnapshots` 且置 `sessionMemoryRev = memoryRev`），由 `brain-hooks.ts` 订阅 `compaction/summary` 调用；
  3. `dispatch-coordinator.ts` 既保留启动 `AbortController` map，也调用原生 `subagents.interrupt(SessionId(childSessionId), { kind: 'user' })`（核自 `vendor/dsh/packages/subagent/subagent/src/types.ts:81-83`）；
  4. `agent.ts:353-357` 对 `agent/pre-step` `{ kind: 'reject' }` 会直接结束回合且零回复，因此 Ring 2 熔断采用两段式（Stage 1 `tools/post-execute` `{ kind: 'block' }` 促优雅总结 → Stage 2 `agent/pre-step` `{ kind: 'reject' }` + trace 兜底）；
  5. 10 个宿主工具分为 **7 个真异步**（`cabinet_ask`, `cabinet_open_matter`, `session_recall`, `kb_search`, `verify_deliverable`, `propose_skill`, `ingest_knowledge` — 设 `timeoutMs` + 响应 `exec.signal`）与 **3 个纯同步**（`remember_preference`, `cabinet_calc`, `read_document` — 禁止伪造 `timeoutMs`）；
  6. 保留 `verify_deliverable`/`cabinet_calc`/`session_recall`/`cabinet_open_matter`/`cabinet_ask` 既定 `output.schema` 领域 DTO，仅修正子代理错误空输出误标 `'done'`，并在 `ifc-hooks.ts:637` 对外部 `mcp__*` HTTP-200 静默故障注入已注册 `MessageSourceMap`（`& ContextFormed`）告警；
  7. 真快照开关为 `DSH_SNAPSHOT=refresh` 与 `CABINET_UPDATE_SNAPSHOTS=1`（加 `UPDATE_SNAPSHOTS` / `VITEST_UPDATE_SNAPSHOT`），由 `checks/test/run.ts` 拦截除非本地显式 `--allow-snapshot-refresh`（CI 永拒）；
  8. 尊重 `docs/testing.md:11`：保留 `@deepseek-ai/dsh-launch-environment`，不采纳 `dsh-loader-smoke`；
  9. 生产无自定义 provider `retryPolicy`，不建空转静态门；
  10. 完整保留 `cabinet-panel.tsx:180-186`（`BUG-659`）与 `ifc-hooks.ts:466-474`（`BUG-095/096` `overflow-allow`），共享 `deskDir` 通过活跃子代理规范写路径冲突互斥隔离；
  11. CDP 写路径盘校验集中在 `webui-frozen-journeys.ts` `J1/J3/J4/J5/J7/J8`，不碰 `webui-ux-walk.ts`；
  12. Gate 13–16 词法冻结及门禁退役规程写入 `docs/policy.md`，与 `tests/checks/protection-floor.test.ts` + `checks/verify/gates.baseline.json` + `notes/rejected/` 协同。

## 方案与取舍

按垂直切片 `S0 → S6` 递进交付（详见研究结论与每片实施计划）：
- **S0**：同步 12 项对抗审查修正、建本总收口卡 + Goal 自证矩阵、双向登记后**立即落盘提交**；
- **S1（P0 · 宿主协调器止血 & 压缩延续）**：`routine-coordinator` / `dispatch-coordinator` / `matter-coordinator` / `seat-lifecycle` / `growth-coordinator` / `service` + `brain-hooks`；故障矩阵与压缩刷新真组合单测先红后绿；
- **S2（P0 · 异步超时 / 两段式熔断 / 多写者隔离 & 信封界限 / MCP 200）**：7 异步工具 `timeoutMs`+`exec.signal`、`src/core/ifc/circuit-breaker.ts` + `ifc-hooks` / `brain-hooks` / `observability` / `diagnose-core`、活跃子代理规范路径互斥 + `4,000` 字符溢出 `.cabinet-dispatches/`、外部 `mcp__*` 静默告警；
- **S3（P1 · 快照防刷绿 / 工具清单 / Eval 精度与压缩簇）**：`checks/test/run.ts` + `prompt-and-schema-snapshot.spec.ts` + `host-tool-contract-inventory.spec.ts` + `checks/eval/`（`enable_compaction`, `cluster_compaction_and_chaos.yaml`, `notTested`, `seed`, Rubric preflight）+ `docs/testing.md`；
- **S4（P1 · CDP 写旅程真态 & 客户端真运行时）**：`probes/cdp/webui-frozen-journeys.ts`（`J1/J3/J4/J5/J7/J8`）、`tests/README.md` 冻结 `MockCtx`、`tests/client/cabinet-panels-runtime.spec.ts`（含 409 冲突）；
- **S5（P2 · 规则冻结退役 / 热点拆解 / 零依赖 Nightly 探针）**：`docs/policy.md`、拆出 `dispatch-settlement.ts` / `memory-hub-panel` 子视图助手 / `diagnose-smells.ts`、`probes/diagnose/nightly-invariants.ts` + `tests/checks/nightly-invariants.test.ts`；
- **S6（闭环 & 归档）**：`notes/implemented/architecture/2026-12-14-runtime-circuit-breakers-and-harness-hardening.md` 原地入链 `security.md` & `testing.md`、Node 24 全量 6 层验收地板跑通、刷新 `_dist/安装手册.md`、同变更结案归档 `settled_issues`。

**重要流程纪律（Gate 11d）**：凡涉及改动 `packages/dsh-smart-assistant/` 的切片（`S1, S2, S4, S5`），代码提交后须于干净工作树运行 `pnpm export-dist` 刷新 `_dist/安装手册.md` 并落单独随包溯源提交，确保全程满足 Gate 11d。

## 验收标准

1. `S0` 落盘后即刻提交，且 `git status` 干净、仅含 `_backlog/` 改动、`pnpm verify:fast` 绿；
2. 宿主 5 协调器故障恢复、`routine-coordinator` 真 RMW、原生 `subagents.interrupt` + `AbortController`、以及 `compaction/summary` 快照刷新全部通过真实组合/replay 先红后绿；
3. 7 个异步宿主工具真接 `timeoutMs` + `exec.signal`（真异步工具可触发 `TOOL_TIMEOUT`），两段式 Ring 2 熔断工作且产生 `plugin:cabinet/circuit-breaker` trace 与 `diagnose` 识别，多子代理 `deskDir` 并发写互斥且 `BUG-095/096` 保持有效，超 4,000 字符汇报落盘 `.cabinet-dispatches/`，外部 `mcp__*` HTTP-200 软故障触发 `additionalContexts` 告警；
4. `DSH_SNAPSHOT=refresh` 等四项开关被 `checks/test/run.ts` 默认阻断（exit 2），`host-tool-contract-inventory` 穷举全工具，`checks/eval` 覆盖 `enable_compaction` 专簇且通过 `--audit-only` & `--mode replay`；
5. CDP `webui-frozen-journeys.ts` 6 条写旅程验证后端磁盘/API 状态，`pnpm check:ui` 与 `pnpm e2e` 全绿；新增 `dsh-client-test-runtime` 客户端单测验证 409 冲突；
6. `docs/policy.md` 登记冻结与退役机制，3 处热点完成保行为拆解，`probes/diagnose/nightly-invariants.ts --seed 20261214 --runs 200` 与负控单测全绿；
7. 全仓 Node 24 地板：`pnpm check`、`pnpm probe:gates`、`pnpm check:ui`、`pnpm e2e`、`pnpm eval -- --audit-only`、`pnpm eval -- --mode replay`、`nightly-invariants.ts` 全绿，`git diff vendor/dsh` 为空，owner Note 原地挂链且 Gate 15/16/11d 绿。

## 切片台账

| 切片 | 状态 | 交付面与锚点 | 验证证据（先红 → 转绿 → 地板） |
|---|---|---|---|
| **S0：研究定性与立卡建 Anchor** | 已完成 | `_backlog/research/261214-single-agent-harness-borrowing/`、`_backlog/issues/261214-harness-and-runtime-hardening-plan.md`、`_backlog/issues/README.md` (`3ff935b`) | 12 项对抗复核全校平；`pnpm verify:fast` 16 checks passed，立卡即时落盘提交 |
| **S1：协调器故障 / 真 RMW / 原生中断 / 压缩快照刷新** | 已完成 | `src/host/{routine-coordinator,dispatch-coordinator,roster-bridge,matter-coordinator,seat-lifecycle,growth-coordinator,service,brain-hooks,observability}.ts`、`tests/host/{coordinator-failure-matrix,real-loop-replay-and-chaos}.spec.ts` (`fb18a47` + `_dist` `aae7960`) | 先红 6/6 失败 → 修复后 `pnpm build` + `typecheck` 5/5 + `oxlint --deny-warnings` + `tests/host` 33 文件 205/205 全绿 |
| **S2：7 异步超时 / 两段 Ring 2 熔断 / 多写者隔离 / 信封溢出 / MCP 200** | 已完成 | `src/core/{ifc/circuit-breaker,index,knowledge/index-engine,verify/verifier}.ts`、`src/host/{service,observability,verify-tool,growth-coordinator,roster-bridge,matter-coordinator,dispatch-coordinator,ifc-hooks,brain-hooks}.ts`、`probes/diagnose/diagnose-core.ts`、`tests/{core/ifc-s2-guards,host/{session-diagnose,real-loop-replay-and-chaos,observability}}.spec.ts` (`7fc1934` + `_dist` `1fd049d`) | 先红 6/6 失败 (`task-811`) → 修复后 S2 核心/宿主/诊断 37/37 + 全仓 `pnpm check` 101 文件 815/815 全绿，0 lint/0 clones/5 tsconfigs 全过 |
| **S3：快照刷绿守卫 / Lossy Printer / 工具清单 / Eval 压缩簇** | 已完成 | `checks/test/run.ts`、`checks/eval/{suite.yaml,run.ts,README.md,lib/{config-audit,harness-adapter,stats}.ts,cases/cluster_compaction_and_chaos.yaml}`、`tests/{checks/{test-runner,eval-harness}.test.ts,host/{host-tool-contract-inventory,prompt-and-schema-snapshot}.spec.ts}`、`docs/testing.md` (`9e7fd3d`) | 先红 8 fail (`test-runner` exit 2 / `eval-harness`) → 转绿后 `pnpm check` + `pnpm probe:gates` + `pnpm eval -- --audit-only` + `pnpm eval -- --mode replay` (9 簇 35/35 · `tested=35 notTested=0` · `seed=20261214`) 全绿 |
| **S4：CDP 写路径盘核验 & Client Runtime 迁移** | 已完成 | `probes/cdp/webui-frozen-journeys.ts`、`tests/README.md`、`tests/client/cabinet-panels-runtime.spec.ts` (`2c98be9`) | 先红超时排查锁定真实 `MatterStatus='turned'`；修定 `J7/J1/J3/J4/J5/J8` 磁盘 JSON/`USER.md` + `api/cabinet.state` 实时持久化断言、`MockCtx` 冻结及 `SlotTestRuntime` + `RemoteMock` 409 乐观锁测试：`tests/client` 12 文件 129/129、`pnpm check:ui` 绿、`pnpm e2e` 12/12 绿、`pnpm verify` 17/17 全绿 |
| **S5：政策冻结退役 / 热点拆瘦 / Nightly Mulberry32 + LTL 探针** | 已完成 | `docs/policy.md`、`src/host/dispatch-settlement.ts`、`src/client/panels/memory-hub-helpers.tsx`、`probes/diagnose/{diagnose-core,diagnose-smells,nightly-invariants}.ts`、`tests/checks/nightly-invariants.test.ts` (`8042caf` + `_dist` `922efbb`) | Gate 13–16 冻结与三处退役规程入库；3 处热点保行为拆解（0 clones）；先红锁定 `advisors/seat-a/seat.yaml` 真实路径并配 3 条负控单测：`nightly-invariants.ts --seed 20261214 --runs 200` 1000/1000 checks 0 violations、`pnpm check`（5 tsconfigs / 0 lint / 0 clones / 104 文件 825 测 / 17 门禁）与 `pnpm e2e` 12/12 全绿 |
| **S6：Owner Note / 全量 6 层验收 / 结案归档** | 已完成 | `notes/implemented/architecture/2026-12-14-runtime-circuit-breakers-and-harness-hardening.md`、`docs/{contracts/security.md,testing.md,policy.md}`、`_backlog/_archive/settled_issues/261214-harness-and-runtime-hardening-plan.md` | Owner Note 原地三文档入链并过 Gate 16；Node `v24.23.0` 全量七项实跑全绿：`pnpm check`（5 tsconfigs 5.74s、0 lint、0 clones across 206 files、104 文件 825/825 含 `live`、17/17 verify）、`pnpm probe:gates` 26/26、`pnpm check:ui`（12 文件 129/129 + `cdp:journeys` 12/12 + `walk:dirty` 绿）、`pnpm e2e` 12/12、`pnpm eval -- --audit-only` ok、`pnpm eval -- --mode replay` 9 簇 `tested=35 notTested=0 pass@1=1.000 pass@3=1.000 pass^3=1.000 Mb=0 minefields=0`、`nightly-invariants.ts --seed 20261214 --runs 200` 1000/1000 PASS、`git diff vendor/dsh` 空 |

## 关闭条件

全部 `S0..S6` 切片交付并经 Node 24 六层自证地板全绿、owner Agent Note 已写并与 `docs/` 原地互链、`_dist/安装手册.md` 溯源一致、`vendor/dsh` 零改动，同变更更新本卡状态为 `已结`、`可关闭：是` 并 `git mv` 归档至 `_backlog/_archive/settled_issues/`。
