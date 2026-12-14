---
topic: 261214-single-agent-harness-borrowing
intent: 建立双系统（生产态 Harness + 运行态插件 Harness）精确基线、Git 历史 568 个已修缺陷与协调器实审取证，并深挖 vendor/dsh 原生机制与测试资产的三态能力地图
opened: 2026-12-14
baseline: HEAD 9c06b76 (dsh-smart-assistant 0.3.4 / vendor dsh-v0.2.2-rc.5 @ 9c2670d3bc)
---

# 本仓双系统基线、Git 漏虫取证与 DSH 原生能力审计

> 本文服务于研究题 [261214-single-agent-harness-borrowing](./README.md)，回答“本仓两个系统当前做到哪、历史为什么漏虫、DSH 原生有哪些现成底座可用”。
> 下一步迁移评估与约束清单见 [261214-single-agent-engineering-borrowing-map.md](./261214-single-agent-engineering-borrowing-map.md)。

---

## 一、双系统基线与既定 ADR 否决边界

本仓（`dsh-smart-assistant 0.3.4`）由**生产态研发 Harness**（System 1）与**运行态桌面幕僚插件 Harness**（System 2）共同构成。截至基线 `9c06b76`，全仓体量实测为：

| 系统面 | 目录归属 | 代码行（LOC） | 核心组成与当前防线 |
|---|---|---|---|
| **系统 2：运行态纯核** | `packages/dsh-smart-assistant/src/core/` | `18,078` | 零 `@deepseek-ai/*` 依赖：`safety/` · `verify/` · `roster/` · `knowledge/` · `growth/` · `brain/` · `ifc/` |
| **系统 2：宿主适配层** | `packages/dsh-smart-assistant/src/host/` | `14,724` | 6 个协调器 + `brain-hooks` / `ifc-hooks` / `tool-policy-hooks` / `skill-provider` / `roster-bridge` / `cabinet-routes` 等 |
| **系统 2：前端与扩展面** | `packages/dsh-smart-assistant/src/client/` | `9,802` | 原生 `ui-sidebar` / `ui-workspace` 槽位扩展 + 客户端状态/卡片界面 |
| **生产代码合计（System 2）** | `packages/dsh-smart-assistant/src/` | **`42,604`** | 另含 `patches/cabinet-core.patch.yml`、`packs/executive-cabinet/`、`presets/` |
| **系统 1：回归测试面** | `tests/` | `46,165` | `core/` · `host/` · `client/` · `composition/` · `checks/`（Vitest 4，无真模型） |
| **系统 1：门禁与评测面** | `checks/` | `14,772` | `gates/`（16+1 机械门禁）· `verify/` · `test/`（防空跑）· `eval/`（8 簇 31 YAML case）· `release/` |
| **系统 1：浏览器与诊断探针** | `probes/` | `8,943` | `probes/cdp/`（12 条冻结旅程、脏数据走查、截屏、preflight）+ `probes/diagnose/`（`diagnose-core.ts` `1,890` 行） |
| **验证/治理合计（System 1）** | `tests/ + checks/ + probes/` | **`69,880`** | **验证 / 生产代码比 = `1.64×`** |

### 1.1 系统 1（生产态研发 Harness）既有六层防线

1. **静态语法、类型与基线棘轮**：独立 5 份 `tsconfig` 跑纯 `--noEmit`（[checks/verify/typecheck.ts](../../../checks/verify/typecheck.ts)）；`oxlint --type-aware` 启用 `sonarjs` 与 `@stylistic` 禁告警；两份棘轮基线 [unknown-casts.baseline.json](../../../checks/gates/unknown-casts.baseline.json)（`77` 行）与 [deprecated-suppressions.baseline.json](../../../checks/gates/deprecated-suppressions.baseline.json)（`21` 行）只准减不准增；`jscpd` 控制重复率。
2. **16+1 精兵机械门禁与门禁负控（Probe-Gates）**：[checks/gates/](../../../checks/gates/README.md) 通过 [checks/verify/run-gates.ts](../../../checks/verify/run-gates.ts) 汇编结构、边界、安全、包自闭与文档协同门禁；[tools/maintenance/probe-gates.ts](../../../tools/maintenance/probe-gates.ts) 通过临时破坏性注入对 `23+` 负控样本（`gate-probes.baseline.json` `30` 行）做**“先红后绿”门禁自证**。
3. **防空跑与五级测试阶梯**：[checks/test/run.ts](../../../checks/test/run.ts) 禁止 `0 tests` / glob 漏命中导致的假绿；测试分层遵循 [docs/testing.md](../../../docs/testing.md) 五级阶梯（导出形态 → 行为规则 → 注册生命周期/HMR → REAL composition 组合 → 组装后真实转录）。
4. **反漂移评测套件（Eval Suite）**：[checks/eval/README.md](../../../checks/eval/README.md) 与 [checks/eval/run.ts](../../../checks/eval/run.ts) 组织 8 簇 31 条 YAML 样本，具备三哈希清单（`spec_sha256`、`suite_sha256`、`prompt_sha256`）、强制 `cache: false`、默认 `repeat >= 3`、Read-only / Mutable 快照隔离（`Rc`/`Rb`/`Mb`）、Milestone + Minefield DAG 图校验、`pass@k` / `pass^k` / Conditional NFR 口径、`MR0` 扰动、以及基于 `checks/eval/calibration/baseline.json` 的离线 Judge 校准（参考已归档方法体系 `1998 MT` 与 `MR0` 口径）。
5. **真实浏览器 CDP 旅程与诊断闭环**：`pnpm e2e` 跑 12 条冻结用户旅程，`pnpm walk:dirty` 注入脏数据走查，[probes/diagnose/diagnose-core.ts](../../../probes/diagnose/diagnose-core.ts) 采集会话诊断摘要。
6. **Git Hooks 与 CI 全链**：[tools/maintenance/install-hooks.ts](../../../tools/maintenance/install-hooks.ts) 安装 `pre-commit` / `pre-push`，[.github/workflows/ci.yml](../../../.github/workflows/ci.yml) 执行 `check:ci`（含构建、typecheck、lint、dup、全量 test、verify、CDP 旅程、脏走查、pack-parity 与 release/upgrade smoke）。

### 1.2 系统 2（运行态插件 Harness）既有核心防线

1. **三档物理隔离预设与工具策略**：见 [docs/contracts/presets.md](../../../docs/contracts/presets.md) 与 [docs/contracts/security.md](../../../docs/contracts/security.md)，通过 [cabinet-core.patch.yml](../../../packages/dsh-smart-assistant/patches/cabinet-core.patch.yml) 与 [tool-policy-hooks.ts](../../../packages/dsh-smart-assistant/src/host/tool-policy-hooks.ts) 实现 `cabinet-general` / `cabinet-external` / `cabinet-sealed` 三档物理权限与工具暴露控制。
2. **纯核安全与 IFC / 验证守卫**：`src/core/ifc/` 实现污点标签（`taint.ts`）、路径边界（`paths.ts`）、SSRF 防护（`ssrf.ts`）与回合预算（`budget.ts`）；`src/core/verify/`（`verifier.ts`）实现输出校验；`src/core/growth/` 管理记忆提案与睡眠整合；通过 [ifc-hooks.ts](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts) 挂接 DSH 运行时工具拦截链。
3. **脑链与知识注入**：[brain-hooks.ts](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts) 通过 `agent/pre-step` 将角色记忆、B8 增量提醒与规则摘要按回合投影入上下文；[skill-provider.ts](../../../packages/dsh-smart-assistant/src/host/skill-provider.ts) 管理动态技能暴露。

### 1.3 已决否决边界（借鉴评估必须避让）

根据全仓已归档 ADR 决策记录，以下路线已被明确否决，本轮借鉴**不得重蹈覆辙**：

- **重型外部 Eval 框架与 Coverage/Pass-rate PR 阻塞 KPI** → 见 [notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md](../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md)（拒绝 DeepEval / Ragas / Promptfoo 依赖、拒绝数字覆盖率考核或 PR 期强制 VLM 视觉打分）。
- **无依据继续拆分独立测试 Lane** → 见 [notes/rejected/testing/2026-12-09-test-lane-split-for-probe-harness.md](../../../notes/rejected/testing/2026-12-09-test-lane-split-for-probe-harness.md)。
- **引入第三方生态重包替代 DSH 原生能力** → 见 [notes/rejected/architecture/2026-11-27-thirdparty-plugin-assembly-and-ecosystem-deps.md](../../../notes/rejected/architecture/2026-11-27-thirdparty-plugin-assembly-and-ecosystem-deps.md)。
- **文档字数/Note 数量门禁或根目录自由扩容** → 见 [notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md](../../../notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md) 与 [checks/gates/commit-safety.ts](../../../checks/gates/commit-safety.ts) 的仓根目录闭集守卫（Gate 11）。

---

## 二、Git 历史 568 个已修缺陷取证与协调器源码实审

一个反直觉的事实是：**在 `1.64×` 的验证/生产比和 16+1 门禁下，仓库在 17 天（2026-11-28 → 2026-12-14）的 130 个 `BUG-*` 提交中仍累计修复了 `568` 个缺陷**（[ledger.json](../../_archive/ledger.json) `epoch-001` 记录 `461` 个 `[75..100, 102..128, 130..321, 344..559]`，叠加 [_backlog/_archive/fixed_bugs/](../../_archive/fixed_bugs/README.md) 磁盘留存 `107` 份卡 `BUG-101`、`BUG-129`、`BUG-560..664`）。结合前期复盘（[261205 255-bug 复盘](../../_archive/research/261205-bug-escape-postmortem-and-defense-architecture/README.md) 与 [261214 围栏泄露复盘](../../_archive/settled_issues/261214-fence-leak-postmortem-and-adversarial-test-assets.md)，后者指出一波 `105` 个真实缺陷中 **CI 事前拦截率为 `0/105`**），结合当前 `HEAD` 协调器与宿主源码逐行审计，得出**六大结构性漏因**：

### 漏因 1：静默吞错、降级回退主席与“空输出报完成”（Silent Catch / Fallback / Empty Done）

虽然单测绿灯、Linter 无告警，但多个宿主协调器在异常路径上**静默降级或把失败包装成非错误返回值**，导致运行时静默串味或静默丢单：

- **[routine-coordinator.ts](../../../packages/dsh-smart-assistant/src/host/routine-coordinator.ts)**：
  - `L203-214`：专席例程解析目标会话失败时，`catch { targetSid = primary.currentSessionId }` **静默回退到主幕僚会话**执行，破坏了席位隔离合同；
  - `L147`：`listLiveSchedules(schedSvc).catch(() => [] as ScheduleCatalogEntry[])` 吞掉查询异常，使 `existingBySession` 看似为空，进而在热重载/同步时**重复创建原生定时任务**；`L225, L248, L276, L298` 删除清理亦全部 `.catch(() => {})`；
  - `L379-383`：`createRoutine` 未检查 `syncRoutineSchedules()` 返回的 `syncErrors` 也未回滚（对照 `toggleRoutine` 在 `L351-360` 做了校验与回滚，形成同类逻辑不对称）。
- **[dispatch-coordinator.ts](../../../packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts)**：
  - `L492, L1072, L1156`：子代理无文本输出时统一替换为 `'(completed with no text output)'` 且置 `stopReason === 'completed'` → `status: 'done'`，掩盖静默失败；
  - `L868-873, L1243-1249, L1259-1305`：多处工具异常在捕获后返回 `{ status: 'error' }` 等普通结构化对象，而非走协议 `isError: true` 通道；`L265-267` `persistDispatches` 失败仅 `dispatchLog.warn(...)`。
- **[seat-lifecycle.ts](../../../packages/dsh-smart-assistant/src/host/seat-lifecycle.ts)**：
  - `L424-430`：`rotate` 模式下 `archiveSession` 的 `catch (err)` 仅对 `err.name === 'WorkspaceActiveSessionError'` 抛显式处理，**其余所有错误类型被静默吞掉**；
  - `L524-556`：`migrateDeskContents` 对 `lstatSync` 失败静默跳过（`L538`）。
- **[matter-coordinator.ts](../../../packages/dsh-smart-assistant/src/host/matter-coordinator.ts)**、`[roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts)`、`[growth-coordinator.ts](../../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts)`：
  - `matter-coordinator.ts:864-880` 在 `resolveAgent` 失败导致首单 Brief 从未投递时仍提交 `matters.json` 并正常返回 `{ matter }`（仅打 `warn`）；`L858` 清理归档 `.catch(() => {})`；
  - `roster-bridge.ts:919-924` `cabinet_open_matter` 捕获错误后返回 `{ ok: false, error }` 非 `isError` 结果；
  - `growth-coordinator.ts:509-521` `resolveDeliverableCoordinate` 在 `coord.seq` 未命中时静默回退到最新一条 `deliverables/presented` 事件。

### 漏因 2：异步中断悬空与共享工作区写竞态（Unretained Abort & Concurrent Desk Mutation）

- `dispatch-coordinator.ts:1053`：异步激活 `startActivation` 直接传入瞬时 `new AbortController().signal` 而未保留控制器引用；结果 `L786-820` `interruptOpenDispatchesForMatter()` 虽把 `dispatches.json` 置为 `'interrupted'` 并清空内存映射，**却从未真正中止仍在运行的子代理**（幽灵执行 + 迟到结算）。
- `dispatch-coordinator.ts:1050` + [ifc-hooks.ts](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts) `L472` + `vendor/dsh/packages/subagent/subagent/src/index.ts:197`：DSH 原生默认并发上限为 `maxActiveSubagents = 8`，而所有异步专席子代理共享同一个 `cwd: host.deskDir`，且 `ifc-hooks.ts:472` 对 `origin === 'subagent'` 将 `TurnWriteBudget` 降级为 `'overflow-allow'`，导致多专席并发修改工作台文件时缺少写入围栏与冲突仲裁。
- `dispatch-coordinator.ts:985-989`：向既有子会话 `subagents.sendMessage(existingChildId)` 捕获任何异常即删单并立即拉起全新子代理，若异常发生在投递后或超时后，会造成同一任务**双倍执行**。

### 漏因 3：上下文压缩悬崖与评测默认关闭失明（Compaction Cliff & Disabled-in-Eval Blindspot）

- [brain-hooks.ts](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts) 订阅了 `agent/pre-step`（`L156`）、`agent/status` 与 `agent/disposed`，却**未订阅 `compaction/summary`**（对照 [growth-coordinator.ts](../../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts) `L224` 已订阅）。结合 [service.ts](../../../packages/dsh-smart-assistant/src/host/service.ts) `L1370-1395` 的 `sessionMemoryRev` 增量通知机制：一旦在长对话压缩前发过 `user/message` 形式的增量提示且推进了 `sessionMemoryRev`，压缩摘要发生后该增量规则与记忆差异可能被摘要稀释或丢失，但 `sessionMemoryRev` 却不再重发。
- 更隐蔽的是，[checks/eval/lib/harness-adapter.ts](../../../checks/eval/lib/harness-adapter.ts) `L362-364` 在 SDK 评测装配中**显式禁用了 `compaction-basic`、`command-compact`、`tool-result-pruner`**。这导致 `checks/eval` 即使跑全套 31 个 case，也对“长程压缩后策略失效 / 幻觉复发”完全失明。

### 漏因 4：参数键/协议语义与上下文汇报通道漏缝（Contract Seam Leaks）

- 从近期 `BUG-652..664` 集中暴露出的围栏漏洞（见 [adversarial-fence-matrix.md](../../methods/adversarial-fence-matrix.md) 与 [261214 围栏泄露复盘](../../_archive/settled_issues/261214-fence-leak-postmortem-and-adversarial-test-assets.md)）可见，静态规则与正向单测覆盖不到协议语义缝隙：例如 MCP 工具名/动词漏表（`BUG-653`/`BUG-655`）、MCP 路径参数键名变体盲区（`BUG-663`）、授权目录加载边界缺失（`BUG-664`）、知识挂载绕过宿主围栏（`BUG-652`）、预设切档未收紧仅禁用原生工具的档位（`BUG-659`）、XLSX 静默截断（`BUG-656`）。
- 同样出现在提示信封边界：`dispatch-coordinator.ts:735-756` 异步结算时在 UI 预览上做了 `slice(0, 240)`（`L502`），但发回给主会话的 `envelope` `sections.push` 直接**无上限嵌入原始 `reply`**，且附上转发指令（`请用中文向主人清晰转述以上幕僚结果与待办`），放大上下文污染（*Orchestrator's Tax*）与转述失真（*Game of Telephone*）。

### 漏因 5：状态持久化与外部副作用顺序倒置（Side-Effect-Before-Persist / No Idempotency）

多条宿主链路**先触发不可逆/重副作用，再落盘状态**，且缺少幂等键或补偿：
- `routine-coordinator.ts:472-489`：`runRoutineNow` 先触发 `resolved.agent.followup(...)`，再写 `commitRoutineFields(..., { lastStatus: 'running' })`；
- `matter-coordinator.ts:424-445`：`answerMatterPendingItems` 先发 `followup` 再 `host.commitMatter(next)`；
- `growth-coordinator.ts:689-748`：`ingestKnowledgeFile` 先执行磁盘拷贝/注入 `ingestFileIntoKnowledgeDir`，再 `saveGrowthProposals`；
- `seat-lifecycle.ts:151-191,614-634`：`reconcileSeats` 在 CAS 提交 manifest 之前就创建原生主会话（与 `L295` `runEnsureSeatSession` 不同，4 次 CAS 失败后未归档已建会话）；`migrateDeskContents` 在执行搬迁标记前提前拷贝文件。

### 漏因 6：Mock 单测与真实 DSH 组合/探索面脱节（Composition & Negative-Control Gap）

在早期多轮回归中，大量测试通过手工 `ctx.plugin()` 注入 stub 对象，掩盖了真实 `cordis` 插件树装配顺序、HMR 重载残留、`export default` 兼容性（已由五级测试阶梯与 `261214` 复盘收口）、以及真实交互流（跨轮取消、热切换预设、脏工作台初始化、长文本截断）中的异常路径。`checks/eval` 虽然严谨，但**只在人工触发与真实 Key 下运行，不参与日常 PR 快速反馈环**。

---

## 三、`vendor/dsh` 原生能力三态审计（DSH-First 底座清点）

遵循“**先吃透 DSH 原生组件、工具与流程，实在不够再在适配层补充**”的准则，对当前钉版本 `vendor/dsh`（`dsh-v0.2.2-rc.5` @ `9c2670d3bc`）做逐一源码级清点：

### 表 3-A：运行态安全、鲁棒性与策略原生机制

| DSH 原生能力 / 包 | 当前状态 | 源码事实与隐藏陷阱（实测） | 本仓优化利用空间（零改 `vendor/dsh`） |
|---|---|---|---|
| `agent/pre-step` 与 `agent-loop` | **部分使用** | [agent.ts](../../../vendor/dsh/packages/core/agent-loop/src/agent.ts) `turn()` 主循环是**无固定 `maxSteps` / token 硬上限**的 `while(true)`；但 `agent/pre-step` hook **原生支持返回 `{ kind: 'reject' }` 中止当前轮**。 | 在 `brain-hooks`（`agent/pre-step`）中即可实现零侵入的**单轮步数/重复签名/token 硬熔断**，无需改 `agent-loop` 源码。 |
| `guard/timeout-policy` | **空转挂载** | [timeout-policy/src/index.ts](../../../vendor/dsh/packages/guard/timeout-policy/src/index.ts) 已在 `base` 激活，包裹 `tools/execute` 报 `TOOL_TIMEOUT`，**但仅当工具定义显式携带 `timeoutMs` 时才触发**；本仓宿主工具普遍未设 `timeoutMs`。 | 无需自写工具超时器，只需在宿主工具定义层统一补齐按操作类别分级的 `timeoutMs` 并加门禁卡控缺失。 |
| `guard/repeat-tool-reminder` | **软提醒漏环** | [repeat-tool-reminder/src/index.ts](../../../vendor/dsh/packages/guard/repeat-tool-reminder/src/index.ts) 已在 `base` 激活，按严格 canonical 相同参数连续 `[3, 5, 8]` 次插入软提示，**换一个参数或插一次别的工具即清零**，且仅劝阻不阻断。 | 需保留其劝阻语义，同时在宿主或 `brain-hooks` 叠加**“同目标/滑动窗口无进展（non-identical arg）重试熔断”**，把软提醒补成硬收敛。 |
| `llm/llm-retry` | **潜在风险点** | 原生默认 `normal` 模式按白名单安全重试（最多 5 次）；若配置成 `mode: 'always'` 则存在无限重试风险。 | 在静态配置门禁审计本仓/bundle 配置禁止出现 `llmRetry.mode === 'always'`。 |
| `tools/pipeline` & `mcp-client` | **半盲区** | `core/tools/src/pipeline.ts` 捕获工具异常转 `isError: true`；`mcp-client/src/tools.ts` 检查 schema 与 `isError: true`，**不识别 HTTP-200 / `isError: false` 载荷里的 `partial_success` / `quiet_value` / `{ ok: false }`**。 | 在 `ifc-hooks` / `tool-policy-hooks` 工具后置观察点统一规范化本仓工具错误通道（禁非 `isError` 伪成功）并对外部 MCP 返回做轻型结构嗅探。 |
| `subagent` 生命周期 | **未控并发与中断** | `subagent/src/index.ts:197` 原生允许 `maxActiveSubagents = 8`、`maxDepth = 1`、子代理 `approvalPolicy = 'never'`；原生支持 `AbortSignal` 取消。 | 只需在 `dispatch-coordinator` 真正保存并传递 `AbortController`，并用原生能力/围栏控制共享 `deskDir` 并发写冲突。 |
| `compaction-basic` & `compaction/summary` | **挂载未接管** | `cabinet-core.patch.yml` 三档均已挂载 `compaction-basic`；`growth-coordinator.ts:224` 已监听 `compaction/summary`，**但 `brain-hooks.ts` 未监听**，且 `checks/eval` 适配器将压缩禁用。 | 让 `brain-hooks` 订阅原生 `compaction/summary` 重置/重注关键不变量与 `sessionMemoryRev`；并在专用 Eval 场景开启真实压缩测试。 |
| `vendor/dsh/docs/defensive-patterns/` | **现成规范待对齐** | [README.zh.md](../../../vendor/dsh/docs/defensive-patterns/README.zh.md) 等 5 个主题提供经 DSH 验证的防御模式（含生命周期、会话、包边界、远程与客户端）。 | 将本仓协调器常见 5 类吞错/顺序问题对照 DSH 官方防御模式沉淀为本仓静态/结构门禁规则。 |

### 表 3-B：研发期调试、测试支撑与可观测性原生资产

结合 [package.json](../../../package.json) `devDependencies` 与前期研究 [261207 DSH 0.2.2 工具链差距研究](../../_archive/research/261207-dsh-022-testing-observability-tooling/261207-dsh-022-tooling-gap-and-adoption-study.md) 与 [261210 DSH 原生能力图谱](../../_archive/research/261210-customization-and-package-seam/261210-dsh-native-capability-map.md)：

| DSH 原生测试 / 研发组件 | 位置与引入状态 | 原生已有能力（不必重造轮子） | 当前利用率与借鉴切入点 |
|---|---|---|---|
| `@deepseek-ai/dsh-llm-replay` | 已在 root `devDependencies` | 原生支持 **Cut-Point 切片重放**、`childFiles` 子代理录制、确定性 `ReplayOverrideDoc` 覆写与 `assertConsumed()` 断言所有预期 LLM 回合已被消费。 | 当前多数测试手工 stub LLM 或跳到昂贵真实模型，极低成本即可落地“零美元/高确定性 Cut-Point 切片行为测试”。 |
| `@deepseek-ai/dsh-agent-loop-testkit` | 已在 root `devDependencies` | 提供 `unsupportedInbox` / `unsupportedModel` 等标准化最小测试替身。 | 替换散落各单测文件里的手写假 `agent`/`model` stub，降低测试维护漂移。 |
| `@deepseek-ai/dsh-session-snapshot` | 已在 root `devDependencies` | 提供 `captureExpectedWorkspaceSnapshot`、`stabilizeRefreshLog`、`reconcileCatalogCreationTimes` 等状态对比与去抖快照工具。 | 极契合替代手写时间/路径脆弱断言，且可用于重构跨端一致性对拍与回归夹具。 |
| `@deepseek-ai/dsh-session-log-export` | 已在 root `devDependencies` | `formatSessionMarkdown` 统一把 JSONL 会话日志渲染为可读转录文本。 | 可复用做“双打印/有损打印（Lossy Printer）”或可读转录回归基线，直接对齐原生日志模型。 |
| `@deepseek-ai/dsh-launch-environment` | 已在 root `devDependencies` | 标准化插件启动环境构造与隔离注入。 | 收口组合测试与 CLI 探针里的环境启动差异，消除平台/环境变量泄露。 |
| `vendor/dsh/packages/test-support/tool-testkit` | 在 `vendor/dsh`，**未进 root `devDependencies`** | 提供 DSH 工具注册、参数校验、上下文模拟的标准 test harness（详见其包内 `README.md`）。 | 按需引入即可用统一原语批量跑工具契约边界（含参数键变体、`isError`、超时）而不手写工具调度壳。 |
| `vendor/dsh/packages/experimental/inspector` 与 `vendor/dsh/scripts/*` | 在 `vendor/dsh` 只读参考 | 内含 `change-scope.ts`、`verify-skill-invocation-metadata.ts`、`coverage-fork-diagnostics.ts`、`test-fixture-cleanup.ts` 等经过 DSH 打磨的门禁与探针脚本。 | **只读借鉴思路**（禁改 `vendor/dsh`），可参考 `change-scope`、`verify-skill-invocation-metadata` 算法直接强化本仓门禁与技能 linting。 |

---

## 四、审计结论（衔接下一篇借鉴评估矩阵）

1. **高 `1.64×` 代码比仍漏 568 虫的核心原因，不在“测试数量不够”，而在“盲区错位”**：测试强于正向静态边界与单模块纯逻辑，弱于**协调器吞错/回退路径、副作用先于持久化、异步并发取消/共享写、Compaction 后的长期规则衰减、以及协议边角（MCP 参数键/HTTP 200 伪成功）**。
2. **Dsh-First 先手棋空间极大**：至少 `agent/pre-step` 拦截、`timeout-policy` 挂载激活、`compaction/summary` 订阅、`dsh-llm-replay` Cut-Point 重放、`dsh-session-snapshot`、`dsh-session-log-export` 均已在依赖或源码中就绪，无需大动干戈引入外部依赖即可先补齐一批高杠杆防线。
