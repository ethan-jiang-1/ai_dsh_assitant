---
topic: 261214-single-agent-harness-borrowing
intent: 建立双系统（生产态 Harness + 运行态插件 Harness）精确基线、Git 历史 568 个已修缺陷与协调器实审取证，并深挖 vendor/dsh 原生机制与测试资产的三态能力地图
opened: 2026-12-14
baseline: HEAD 9c06b76 (dsh-smart-assistant 0.3.4 / vendor dsh-v0.2.2-rc.5 @ 9c2670d3bc)
---

# 本仓双系统基线、Git 漏虫取证与 DSH 原生能力审计

> 本文服务于研究题 [261214-single-agent-harness-borrowing](./README.md)，回答“本仓两个系统当前做到哪、历史为什么漏虫、DSH 原生有哪些现成底座可用”。
> 迁移评估见 [261214-single-agent-engineering-borrowing-map.md](./261214-single-agent-engineering-borrowing-map.md)；**基于 `HEAD 07a6a03` 的十项现场实测纠偏实验与五张可执行候选 Issue 蓝图见 [261214-empirical-experiments-and-actionable-remediation.md](./261214-empirical-experiments-and-actionable-remediation.md)**。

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
| **系统 1：门禁与评测面** | `checks/` | `14,772` | `gates/`（16+1 机械门禁）· `verify/` · `test/`（防空跑）· `eval/`（实测 `pnpm eval -- --audit-only` 为 `8` 簇 `33` case；[docs/testing.md](../../../../docs/testing.md) 仍写 `31`）· `release/` |
| **系统 1：浏览器与诊断探针** | `probes/` | `8,943` | `probes/cdp/`（12 条冻结旅程、脏数据走查、截屏、preflight）+ `probes/diagnose/`（`diagnose-core.ts` `1,890` 行） |
| **验证/治理合计（System 1）** | `tests/ + checks/ + probes/` | **`69,880`** | **验证 / 生产代码比 = `1.64×`** |

### 1.1 系统 1（生产态研发 Harness）既有六层防线

1. **静态语法、类型与基线棘轮**：独立 5 份 `tsconfig` 跑纯 `--noEmit`（[checks/verify/typecheck.ts](../../../../checks/verify/typecheck.ts)）；`oxlint --type-aware` 启用 `sonarjs` 与 `@stylistic` 禁告警；两份棘轮基线 [unknown-casts.baseline.json](../../../../checks/gates/unknown-casts.baseline.json)（`77` 行）与 [deprecated-suppressions.baseline.json](../../../../checks/gates/deprecated-suppressions.baseline.json)（`21` 行）只准减不准增；`jscpd` 控制重复率。
2. **16+1 精兵机械门禁与门禁负控（Probe-Gates）**：[checks/gates/](../../../../checks/gates/README.md) 通过 [checks/verify/run-gates.ts](../../../../checks/verify/run-gates.ts) 汇编结构、边界、安全、包自闭与文档协同门禁；[tools/maintenance/probe-gates.ts](../../../../tools/maintenance/probe-gates.ts) 通过临时破坏性注入对 `23+` 负控样本（`gate-probes.baseline.json` `30` 行）做**“先红后绿”门禁自证**。
3. **防空跑与五级测试阶梯**：[checks/test/run.ts](../../../../checks/test/run.ts) 禁止 `0 tests` / glob 漏命中导致的假绿；测试分层遵循 [docs/testing.md](../../../../docs/testing.md) 五级阶梯（导出形态 → 行为规则 → 注册生命周期/HMR → REAL composition 组合 → 组装后真实转录）。
4. **反漂移评测套件（Eval Suite）**：[checks/eval/README.md](../../../../checks/eval/README.md) 与 [checks/eval/run.ts](../../../../checks/eval/run.ts) 在当前 `HEAD` 实装 **`8` 簇 `33` 条 case**（`pnpm eval -- --audit-only` 实测；[docs/testing.md](../../../../docs/testing.md) 仍滞后写为 `31`），具备三哈希清单（`spec_sha256`、`suite_sha256`、`prompt_sha256`）、强制 `cache: false`、默认 `repeat >= 3`、Read-only / Mutable 快照隔离（`Rc`/`Rb`/`Mb`）、Milestone + Minefield DAG 图校验、`pass@k` / `pass^k` / Conditional NFR 口径、`MR0` 扰动、以及基于 `checks/eval/calibration/baseline.json` 的离线 Judge 校准（参考已归档方法体系 `1998 MT` 与 `MR0` 口径）；虽未阻断普通代码 PR，[install-hooks.ts](../../../../tools/maintenance/install-hooks.ts) `L84` 已将修改 `presets/` / `checks/eval/` 时的建议命令 `pnpm eval -- --mode replay` 接至 `pre-push` 表面提示。
5. **真实浏览器 CDP 旅程与诊断闭环**：`pnpm e2e` 跑 12 条冻结用户旅程，`pnpm walk:dirty` 注入脏数据走查，[probes/diagnose/diagnose-core.ts](../../../../probes/diagnose/diagnose-core.ts) 采集会话诊断摘要。
6. **Git Hooks 与 CI 全链**：[tools/maintenance/install-hooks.ts](../../../../tools/maintenance/install-hooks.ts) 安装 `pre-commit` / `pre-push`，[.github/workflows/ci.yml](../../../../.github/workflows/ci.yml) 执行 `check:ci`（含构建、typecheck、lint、dup、全量 test、verify、CDP 旅程、脏走查、pack-parity 与 release/upgrade smoke）。

### 1.2 系统 2（运行态插件 Harness）既有核心防线

1. **三档物理隔离预设与工具策略**：见 [docs/contracts/presets.md](../../../../docs/contracts/presets.md) 与 [docs/contracts/security.md](../../../../docs/contracts/security.md)，通过 [cabinet-core.patch.yml](../../../../packages/dsh-smart-assistant/patches/cabinet-core.patch.yml) 与 [tool-policy-hooks.ts](../../../../packages/dsh-smart-assistant/src/host/tool-policy-hooks.ts) 实现 `cabinet-general` / `cabinet-external` / `cabinet-sealed` 三档物理权限与工具暴露控制。
2. **纯核安全与 IFC / 验证守卫**：`src/core/ifc/` 实现污点标签（`taint.ts`）、路径边界（`paths.ts`）、SSRF 防护（`ssrf.ts`）与回合预算（`budget.ts`）；`src/core/verify/`（`verifier.ts`）实现输出校验；`src/core/growth/` 管理记忆提案与睡眠整合；通过 [ifc-hooks.ts](../../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts) 挂接 DSH 运行时工具拦截链。
3. **脑链与知识注入**：[brain-hooks.ts](../../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts) 通过 `agent/pre-step` 将角色记忆、B8 增量提醒与规则摘要按回合投影入上下文；[skill-provider.ts](../../../../packages/dsh-smart-assistant/src/host/skill-provider.ts) 管理动态技能暴露。

### 1.3 已决否决边界（借鉴评估必须避让）

根据全仓已归档 ADR 决策记录，以下路线已被明确否决，本轮借鉴**不得重蹈覆辙**：

- **重型外部 Eval 框架与 Coverage/Pass-rate PR 阻塞 KPI** → 见 [notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md](../../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md)（拒绝 DeepEval / Ragas / Promptfoo 依赖、拒绝数字覆盖率考核或 PR 期强制 VLM 视觉打分）。
- **无依据继续拆分独立测试 Lane** → 见 [notes/rejected/testing/2026-12-09-test-lane-split-for-probe-harness.md](../../../../notes/rejected/testing/2026-12-09-test-lane-split-for-probe-harness.md)。
- **引入第三方生态重包替代 DSH 原生能力** → 见 [notes/rejected/architecture/2026-11-27-thirdparty-plugin-assembly-and-ecosystem-deps.md](../../../../notes/rejected/architecture/2026-11-27-thirdparty-plugin-assembly-and-ecosystem-deps.md)。
- **文档字数/Note 数量门禁或根目录自由扩容** → 见 [notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md](../../../../notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md) 与 [checks/gates/commit-safety.ts](../../../../checks/gates/commit-safety.ts) 的仓根目录闭集守卫（Gate 11）。

---

## 二、Git 历史 568 个已修缺陷取证与协调器源码实审

一个反直觉的事实是：**在 `1.64×` 的验证/生产比和 16+1 门禁下，仓库在 17 天（2026-11-28 → 2026-12-14）的 130 个 `BUG-*` 提交中仍累计修复了 `568` 个归档缺陷**（[ledger.json](../../ledger.json) `epoch-001` 记录 `461` 个 `[75..100, 102..128, 130..321, 344..559]`，叠加 [_backlog/_archive/fixed_bugs/](../../fixed_bugs/README.md) 磁盘留存 `107` 份卡 `BUG-101`、`BUG-129`、`BUG-560..664`；另有直接入码落进 `tests/host/` 的 `BUG-667`/`BUG-669`）。

穿透两个演进纪元的实测结果如下（详见 [实验 1 & 实验 10](./261214-empirical-experiments-and-actionable-remediation.md)）：
- **Era 1（2026-12-05 前，[261205 255-bug 复盘](../../research/261205-bug-escape-postmortem-and-defense-architecture/README.md)）**：二阶 Owner 诊断已点明 **“补丁跑步机 + 千行上帝对象（`roster-bridge`/`cabinet-routes`）+ 同上下文 AI 循环自证假 Mock”**；
- **Era 2（`261205` 加固后至今）**：对 107 份磁盘卡互斥分类与渠道统计显示：**`90/107`（`84.1%`）由手工探索走查/代码审计/临时探针发现**，仅 `13` 条出自 CI/测试/门禁；且 **安全围栏/IFC（33）+ 宿主协调器（24）+ 知识入库（11）三大后端运行面占了全部缺陷的 `63.6%`（`68/107`）与 `91.7%`（`11/12`）P0**；同时 `--since=2026-12-06` 后的 `BUG-*` 修复高度集中在当前全仓 **9 个重回 `>1,000` LOC 的热点文件**上（`dispatch-coordinator.ts` `1,618`、`service.ts` `1,409`、`pack.ts` `1,293`、`growth-coordinator.ts` `1,184`、`memory-hub-panel.tsx` `1,169`、`cabinet-panel.tsx` `1,137`、`roster-bridge.ts` `1,072`、`matter-coordinator.ts` `1,032`、`tool-policy.ts` `1,010`）。

结合 [261214 围栏泄露复盘](../../settled_issues/261214-fence-leak-postmortem-and-adversarial-test-assets.md)（其中 `105` 缺陷 **CI 拦截率 `0/105`**）与当前 `HEAD` 宿主源码逐行审计，得出**六大结构性漏因**：

### 漏因 1：静默吞错、降级回退主席与“空输出报完成”（Silent Catch / Fallback / Empty Done）

虽然单测绿灯、Linter 无告警，但多个宿主协调器在特定异常语义路径上**静默降级或把失败包装成非错误返回值**，导致运行时静默串味或静默丢单（注意：[实验 2](./261214-empirical-experiments-and-actionable-remediation.md) 实扫 `src/host/` 表明：`15` 处 `.catch(() => ...)` 中 `14` 处为良性队列衔接/清理、仅 `routine-coordinator.ts:147` 1 处为真漏点，且 `11` 处空 `catch {}` 全带隔离注释——真正需要防的是下面这些**语义级**错通道与回退，而非泛化空 `catch` 语法）：

- **[routine-coordinator.ts](../../../../packages/dsh-smart-assistant/src/host/routine-coordinator.ts)**：
  - `L203-214`：专席例程解析目标会话失败时，`catch { targetSid = primary.currentSessionId }` **静默回退到主幕僚会话**执行，破坏了席位隔离合同；
  - `L147`：`listLiveSchedules(schedSvc).catch(() => [] as ScheduleCatalogEntry[])` 吞掉查询异常，使 `existingBySession` 看似为空，进而在热重载/同步时**重复创建原生定时任务**；`L225, L248, L276, L298` 删除清理亦全部 `.catch(() => {})`；
  - `L379-383`：`createRoutine` 未检查 `syncRoutineSchedules()` 返回的 `syncErrors` 也未回滚（对照 `toggleRoutine` 在 `L351-360` 做了校验与回滚，形成同类逻辑不对称）。
- **[dispatch-coordinator.ts](../../../../packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts)**：
  - `L492, L1072, L1156`：子代理无文本输出时统一替换为 `'(completed with no text output)'` 且置 `stopReason === 'completed'` → `status: 'done'`，未按 `stopReason` / 报错 / 中止区分失败结算；
  - `L868-873, L1243-1249, L1259-1305`：注意 `verify_deliverable` / `cabinet_calc` / `session_recall` / `cabinet_open_matter` / `cabinet_ask` 返回 `{ ok: false }` / `{ status: 'error' }` 属既定声明 `output.schema` DTO（应予保留，不盲目改抛异常），重点须修复的是子代理报错/中止空输出误标 `done`，以及 `L265-267` `persistDispatches` 失败仅 `dispatchLog.warn(...)`。
- **[seat-lifecycle.ts](../../../../packages/dsh-smart-assistant/src/host/seat-lifecycle.ts)**：
  - `L424-430`：`rotate` 模式下 `archiveSession` 的 `catch (err)` 仅对 `err.name === 'WorkspaceActiveSessionError'` 抛显式处理，**其余所有错误类型被静默吞掉**；
  - `L524-556`：`migrateDeskContents` 对 `lstatSync` 失败静默跳过（`L538`）。
- **[matter-coordinator.ts](../../../../packages/dsh-smart-assistant/src/host/matter-coordinator.ts)**、`[roster-bridge.ts](../../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts)`、`[growth-coordinator.ts](../../../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts)`：
  - `matter-coordinator.ts:864-880` 在 `resolveAgent` 失败导致首单 Brief 从未投递时仍提交 `matters.json` 并正常返回 `{ matter }`（仅打 `warn`）；`L858` 清理归档 `.catch(() => {})`；
  - `roster-bridge.ts:919-924` `cabinet_open_matter` 捕获错误后返回 `{ ok: false, error }` 非 `isError` 结果；
  - `growth-coordinator.ts:509-521` `resolveDeliverableCoordinate` 在 `coord.seq` 未命中时静默回退到最新一条 `deliverables/presented` 事件。

### 漏因 2：异步中断悬空与共享工作区写竞态（Unretained Abort & Concurrent Desk Mutation）

- `dispatch-coordinator.ts:1053`：异步激活 `startActivation` 直接传入瞬时 `new AbortController().signal` 而未保留控制器引用，且从未调用 `vendor/dsh/packages/subagent/subagent/src/index.ts:392-394` 原生 `subagents.interrupt(SessionId(childSessionId), { kind: 'user' })`；结果 `L786-820` `interruptOpenDispatchesForMatter()`、`dispose()` 与 `L985-989` 重拉虽把 `dispatches.json` 置为 `'interrupted'`，**却从未真正中止仍在运行的子代理**（幽灵执行 + 迟到结算）。
- `dispatch-coordinator.ts:1050` + [ifc-hooks.ts](../../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts) `L466-474` + `vendor/dsh/packages/subagent/subagent/src/index.ts:197`：DSH 原生默认并发上限为 `maxActiveSubagents = 8`，且子代理上游强钉 `approvalPolicy: 'never'`（`L466-470` 注释记录 `BUG-095/096`：交互式写预算上限会因 `never` 自动拒绝而腰斩多文件交付，因此降级 `'overflow-allow'` 必须保留）。当前缺的是“多个并发子代理共享同一 `cwd: host.deskDir` 时按活跃子代理规范写路径做冲突隔离”的并发写护栏。
- `dispatch-coordinator.ts:985-989`：向既有子会话 `subagents.sendMessage(existingChildId)` 捕获任何异常即删单并立即拉起全新子代理前，未先尝试中止旧子代理，存在重叠双跑窗口。

### 漏因 3：上下文压缩悬崖与评测默认关闭失明（Compaction Cliff & Disabled-in-Eval Blindspot）

- [brain-hooks.ts](../../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts) 订阅了 `agent/pre-step`（`L156`）、`agent/status` 与 `agent/disposed`，却**未订阅 `compaction/summary`**（对照 [growth-coordinator.ts](../../../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts) `L224` 已订阅）。结合 [service.ts](../../../../packages/dsh-smart-assistant/src/host/service.ts) `L1234-1241, L1370-1395` 的冻结系统提示与 `sessionMemoryRev` 增量机制：鉴于上游 `agent.ts:682` 已在压缩后标记新请求序列、且 `agent.ts:300` 先于 `agent/pre-step` 组装 `systemPrompt`，只需在 `brain-hooks.ts` 收到 `compaction/summary` 时调用 `host.invalidateSessionPromptSnapshot(sid)`（清空 `frozenSnapshots` 并对齐 `sessionMemoryRev`），下一步即可无损重建新鲜 Hot Memory 且不发重复增量、非压缩轮不破坏 Prompt Cache。
- 更隐蔽的是，[checks/eval/lib/harness-adapter.ts](../../../../checks/eval/lib/harness-adapter.ts) `L362-364` 在 SDK 评测装配中**显式禁用了 `compaction-basic`、`command-compact`、`tool-result-pruner`**（且全部 33 条用例无一测试压缩后规则保留）。这导致 `checks/eval` 即使全量运行，也对“长程压缩后策略失效 / 幻觉复发”完全失明。

### 漏因 4：参数键/协议语义与上下文汇报通道漏缝（Contract Seam Leaks）

- 从近期 `BUG-652..664` 集中暴露出的围栏漏洞（见 [adversarial-fence-matrix.md](../../../methods/adversarial-fence-matrix.md) 与 [261214 围栏泄露复盘](../../settled_issues/261214-fence-leak-postmortem-and-adversarial-test-assets.md)）可见，静态规则与正向单测覆盖不到协议语义缝隙：例如 MCP 工具名/动词漏表（`BUG-653`/`BUG-655`）、MCP 路径参数键名变体盲区（`BUG-663`）、授权目录加载边界缺失（`BUG-664`）、知识挂载绕过宿主围栏（`BUG-652`）、预设切档未收紧仅禁用原生工具的档位（`BUG-659`）、XLSX 静默截断（`BUG-656`）。
- 同样出现在提示信封边界：`dispatch-coordinator.ts:735-756` 异步结算时在 UI 预览上做了 `slice(0, 240)`（`L502`），但发回给主会话的 `envelope` `sections.push` 直接**无上限嵌入原始 `reply`**，且附上转发指令（`请用中文向主人清晰转述以上幕僚结果与待办`），放大上下文污染（*Orchestrator's Tax*）与转述失真（*Game of Telephone*）。

### 漏因 5：状态持久化与外部副作用顺序倒置 & `routine` 真 RMW 竞态（Side-Effect-Before-Persist & Async RMW）

对照对抗代码逐行复核（更正初稿对 `growth-coordinator.ts` 9 处“并发竞争”的高估）：
- `growth-coordinator.ts`：全部 **`9` 处 `saveGrowthProposals` 调用之间均无 `await`**（在单线程 Node.js 事件循环下属同步 Read-Modify-Write，无需无意义 JS 锁）；真正需要加固的是 **`L689-748` (`ingestKnowledgeFile`)** 在“先落文件、后写提案”期间若 `saveGrowthProposals` 抛错的孤儿文件回滚清理；
- `routine-coordinator.ts`：**`L396-402`（`deleteRoutine`）在读取队列与 `saveRoutines` 之间隔了一步 `await deleteScheduleById`**，构成**真实异步 RMW 覆盖窗口**（删除中途并行新增的例程会被旧快照覆盖丢失，须在 `await` 之后重读最新 `getRoutines()`）；叠加 `L472-489` 先发 `followup` 再 `commitRoutineFields(..., { lastStatus: 'running' })`；
- `matter-coordinator.ts:424-445`：`answerMatterPendingItems` 先发 `followup` 再 `host.commitMatter(next)`；
- `seat-lifecycle.ts:151-191,614-634`：`reconcileSeats` 在 CAS 提交 manifest 之前就创建原生主会话（4 次 CAS 失败后未归档已建孤儿会话）；`migrateDeskContents` 在执行搬迁标记前提前拷贝文件。

### 漏因 6：测试结构分化与注意力量衡失衡（[实验 4 & 7](./261214-empirical-experiments-and-actionable-remediation.md) 实测）

- **宿主真组合已达 `93.1%`，但客户端 `68.0%` 仍停留在脱离运行态的假 Context**：[tests/host/](../../../../tests/host/) 中 `30/33` 份（`13,749/14,763` LOC）已走真实 Cordis/DSH 组合；但 `tests/client/` 共 `11,317` LOC 中，**`7,694` LOC（`68.0%`）堆积在 3 份 `dsh-client-test-runtime` 引用数为 `0` 的手造 Mock 巨石文件**（[cabinet-ui-slots.spec.ts](../../../../tests/client/cabinet-ui-slots.spec.ts) `3,887` LOC 单个 `describe` 块、[companion-and-provenance.spec.ts](../../../../tests/client/companion-and-provenance.spec.ts) `1,933` LOC、[action-board-and-native-ux.spec.ts](../../../../tests/client/action-board-and-native-ux.spec.ts) `1,874` LOC）；
- **CDP 视觉偏置（`229:9` / `212:23`）**：[webui-ux-walk.ts](../../../../probes/cdp/webui-ux-walk.ts) 为纯视觉/脏数据健康检查（含 `BUG-151..175` 绊线），而真正缺写后后端/磁盘持久化核验的是 [webui-frozen-journeys.ts](../../../../probes/cdp/webui-frozen-journeys.ts) 的 6 条写旅程（`J1/J3/J4/J5/J7/J8`），正对应前后端状态机脱节；
- **注意力量衡与快照防刷绿缺口**：`checks/gates/*.ts`（`6,424` LOC）与 [v2-gates.test.ts](../../../../tests/checks/v2-gates.test.ts)（`2,716` LOC）中，Markdown/Note/Backlog 检查分别占去 **`31.3%`（`2,010` LOC）** 与 **`41.5%`（`1,127` LOC 单块）**，而产品安全门 [safety-isolation.ts](../../../../checks/gates/safety-isolation.ts) 仅 `89` LOC；本仓真实快照更新开关为 **`DSH_SNAPSHOT=refresh`** 与 **`CABINET_UPDATE_SNAPSHOTS=1`**，而 [checks/test/run.ts](../../../../checks/test/run.ts) 与 `.github/` 对这些开关及 `UPDATE_SNAPSHOTS`/`VITEST_UPDATE_SNAPSHOT` 均零防守。

---

## 三、`vendor/dsh` 原生能力三态审计（DSH-First 底座清点）

遵循“**先吃透 DSH 原生组件、工具与流程，实在不够再在适配层补充**”的准则，对当前钉版本 `vendor/dsh`（`dsh-v0.2.2-rc.5` @ `9c2670d3bc`）做逐一源码级清点：

### 表 3-A：运行态安全、鲁棒性与策略原生机制

| DSH 原生能力 / 包 | 当前状态 | 源码事实与隐藏陷阱（实测） | 本仓优化利用空间（零改 `vendor/dsh`） |
|---|---|---|---|
| `agent/pre-step`、`tools/post-execute` 与 `agent-loop` | **部分使用** | [agent.ts](../../../../vendor/dsh/packages/core/agent-loop/src/agent.ts) `turn()` 主循环是**无固定 `maxSteps` 硬上限**的 `while(true)`；且直接从 `agent/pre-step` 返 `{ kind: 'reject' }` 会设 `turnEnds = { kind: 'blocked' }` 并**零助手回复**（UX 截断）。而 [contracts.ts](../../../../vendor/dsh/packages/core/tools/src/contracts.ts) 与 [runtime-types.ts](../../../../vendor/dsh/packages/core/agent/src/runtime-types.ts) 同时提供 `tools/post-execute` `{ kind: 'block', feedback, additionalContexts }` 与 `agent/pre-step` `{ kind: 'reject' }`。 | 采用**两段式 Ring 2 熔断**：Stage 1 在 `tools/post-execute` 用 `block` 强制模型停止调工具并优雅汇报进展；若忽视/越线再在 Stage 2 `agent/pre-step` 返回 `{ kind: 'reject' }` + trace 兜底。 |
| `guard/timeout-policy` | **虚挂空转（实测对象平移）** | [timeout-policy/src/index.ts](../../../../vendor/dsh/packages/guard/timeout-policy/src/index.ts) 已在 `base` 激活，且 [contracts.ts](../../../../vendor/dsh/packages/core/tools/src/contracts.ts) `L65-70` 要求**声明 `timeoutMs` 且执行体协作响应 `exec.signal`**；但生产 10 个宿主 `defineTool()` 中，**`7` 个异步工具未配 `timeoutMs`、其中 `6` 个忽略 `exec.signal`**（另 3 个纯同步工具 `remember_preference` / `cabinet_calc` / `read_document` 不应伪造 `timeoutMs`；现有测试仅用假工具 `cabinet_test_slow_abort`）。 | 无需自写工具超时器：为 **7 个真正异步宿主工具** 补齐 `timeoutMs` + `exec.signal` 透传，并保持 3 个同步工具纯净，同时用 `host-tool-contract-inventory` 强制清点。 |
| `guard/repeat-tool-reminder` | **软提醒漏环** | [repeat-tool-reminder/src/index.ts](../../../../vendor/dsh/packages/guard/repeat-tool-reminder/src/index.ts) 已在 `base` 激活，按严格 canonical 相同参数连续 `[3, 5, 8]` 次插入软提示，**换一个参数或插一次别的工具即清零**，且仅劝阻不阻断。 | 保留其劝阻语义，同时在 `circuit-breaker.ts` + `ifc-hooks` + `brain-hooks` 叠加**“同目标/滑动窗口无进展（non-identical arg）两段式熔断”**。 |
| `llm/llm-retry` & `session-checkpoint-policy` | **底座已挂载；本仓无自研 `retryPolicy`** | [base/cordis.patch.yml](../../../../vendor/dsh/packages/bundle/base/cordis.patch.yml) `L99`、`L430` 已挂载二者；对抗核查确认本仓生产代码**零自定 provider `retryPolicy`**（`harness-adapter.ts:651` 与 `real-cabinet-harness.ts:498` 已硬编码 `mode: 'normal'`）。 | 直接利用上游默认策略，**不设空转的 `retryPolicy` 静态门禁**。 |
| `tools/pipeline`、`tools/post-execute` & `mcp-client` | **原生入口已挂钩但缺外源 200 拦截** | `core/tools/src/pipeline.ts` 与 `mcp-client` 仅认 `isError: true`；而 [contracts.ts](../../../../vendor/dsh/packages/core/tools/src/contracts.ts) `L386-389` `PostToolDecision` 原生支持 `additionalContexts` / `{ kind: 'block' }`，且 **`ifc-hooks.ts:637` 已挂载 `'tools/post-execute'`**。 | 保留本仓声明式领域 DTO（`verify_deliverable` 等）；仅在 `ifc-hooks.ts:637` 对外部 `mcp__*` HTTP-200 静默故障（`ok: false`/`partial_success`/`truncated`/`error`）注入 `additionalContexts` 告警。 |
| `subagent` 生命周期 | **未控并发与中断** | `subagent/src/index.ts:197` 原生允许 `maxActiveSubagents = 8`、`maxDepth = 1`、子代理 `approvalPolicy = 'never'`；原生提供 **`subagents.interrupt(SessionId, SubagentInterruptAuthority)`**（`subagent/src/index.ts:392-394`）与 `AbortSignal` 启动取消。 | 在 `dispatch-coordinator` 持久登记启动 `AbortController` 并真调 `subagents.interrupt(SessionId(childSessionId), { kind: 'user' })`，同时在共享 `deskDir` 按活跃子代理规范写路径做冲突互斥（保 `BUG-095/096`）。 |
| `compaction-basic`、`tool-result-pruner` & `compaction/summary` | **挂载未全接管** | `cabinet-core.patch.yml` `L106-110,192-196,271-275` 三档均已挂载 `compaction-basic` + `compaction-tool-result-pruner`；`growth-coordinator.ts:224` 已订阅 `compaction/summary`，**但 `brain-hooks.ts` 零监听**，且 `harness-adapter.ts:362-364` 将压缩三件套全禁。 | 让 `brain-hooks` 订阅 `compaction/summary` 调 `host.invalidateSessionPromptSnapshot(sid)`（配合 `agent.ts:682` 已有的序列重置刷新 Hot Memory）；并在 Eval 增加开启压缩的专簇回归。 |
| `vendor/dsh/docs/defensive-patterns/` | **现成规范待对齐** | [README.zh.md](../../../../vendor/dsh/docs/defensive-patterns/README.zh.md) 等 5 个主题提供经 DSH 验证的防御模式（含生命周期、会话、包边界、远程与客户端）。 | 将本仓协调器吞错/回退/顺序问题对照 DSH 官方防御模式沉淀为精准语义断言。 |

### 表 3-B：研发期调试、测试支撑与可观测性原生资产

结合 [package.json](../../../../package.json) `devDependencies` 与前期研究 [261207 DSH 0.2.2 工具链差距研究](../../research/261207-dsh-022-testing-observability-tooling/261207-dsh-022-tooling-gap-and-adoption-study.md) 与 [261210 DSH 原生能力图谱](../../research/261210-customization-and-package-seam/261210-dsh-native-capability-map.md)：

| DSH 原生测试 / 研发组件 | 位置与实测引入状态 | 原生已有能力（不必重造轮子） | 当前利用率与借鉴切入点 |
|---|---|---|---|
| `@deepseek-ai/dsh-llm-replay` | 已在 root `devDependencies`（实测 `9` 文件导入） | 原生支持 **Cut-Point 切片重放**、`childFiles` 子代理录制、确定性 `ReplayOverrideDoc` 覆写与 `assertConsumed()` 断言所有预期 LLM 回合已被消费。 | 已有 `real-loop-replay-and-chaos.spec.ts` 等骨架，可低成本扩展至 6 协调器失败恢复、压缩断崖与 HTTP-200 错值切片。 |
| `@deepseek-ai/dsh-agent-loop-testkit` | 已在 root `devDependencies`（实测 `8` 文件导入） | 提供 `unsupportedInbox` / `unsupportedModel` 等标准化最小测试替身。 | 已在宿主 `real-cabinet-harness` 使用，继续淘汰其余文件的手写假 `agent`/`model` stub。 |
| `@deepseek-ai/dsh-session-snapshot` | 已在 root `devDependencies`（实测 `12` 文件导入） | 提供 `captureExpectedWorkspaceSnapshot`、`stabilizeRefreshLog`、`reconcileCatalogCreationTimes` 等状态对比与去抖快照工具。 | 已在 `checks/eval` 与宿主测试广泛使用，可扩展做精确写计数与快照反有损/防 `-u` 检验。 |
| `@deepseek-ai/dsh-client-test-runtime` & `dsh-remote-mock` | 已在 root `devDependencies`（实测仅各 `2` 文件导入） | 提供接近真实 Web 启动链路与远程路由模拟的客户端测试底座。 | **`tests/client/` 中 `68.0%` 代码（`7,694/11,317` LOC）仍停留在手造假 Context**，应停止扩写并迁回该底座。 |
| `@deepseek-ai/dsh-session-log-export` | 已在 root `devDependencies`（实测 `3` 文件导入） | `formatSessionMarkdown` 统一把 JSONL 会话日志渲染为可读转录文本。 | 当前主要用在 `diagnose-core.ts`，也可复用导出历史 JSONL trace 供夜间时序不变量核查。 |
| `@deepseek-ai/dsh-launch-environment` | 已在 root `devDependencies`（`docs/testing.md:11` 登记环境合同） | 标准化插件启动环境层级解析与信任优先级冻结。 | **保留合同登记**：维持 `docs/testing.md:11` 既定引用，不擅自删依赖。 |
| `vendor/dsh/packages/test-support/loader-smoke` | 在 `vendor/dsh`（`docs/testing.md:11` 明确未采用） | 无 bin 可直接取代发布冒烟，自建 `checks/release/` 已满足合同。 | **不引入（E）**：尊重 `docs/testing.md:11` 既有裁决，不改造 `checks/release/`。 |
| `vendor/dsh/packages/test-support/tool-testkit` | 在 `vendor/dsh`（**实测后已撤回引入**） | [tool-testkit/src/index.ts](../../../../vendor/dsh/packages/test-support/tool-testkit/src/index.ts) 仅是把测试夹具 `ContentBlock[]` 转为 JSON 输出的 `@internal` 辅助包，**并非参数模糊测试器**。 | **明确不借（E）**：宿主工具直接复用 Vitest 参数化枚举矩阵 + `real-cabinet-harness`。 |
| `experimental/auto-review`、`session-telemetry-otel` 与 `vendor/dsh/scripts/*` | 在 `vendor/dsh`（部分只读参考，部分不借） | `auto-review` 用 LLM 审全权调用（耗 token 且易误放行）；`session-telemetry-otel` 为 `FEEDBACK_ONLY` 外传后端；`vendor/dsh/scripts/`（如 `verify-skill-invocation-metadata.ts`、`change-scope.ts`）可只读学算法。 | `auto-review` 与 `session-telemetry-otel` **明确不借（E）**；从 `vendor/dsh/scripts/` 只读借鉴算法（禁改 `vendor/dsh`）。 |

---

## 四、审计结论

1. **高 `1.64×` 代码比仍漏 568 虫的核心原因，不在“测试数量不够”，而在“注意力量衡错配 + 同态局部补丁 + 原生机制空转”**：我们把 `31.3%` 门禁代码与 `41.5%` 门禁测试投入到 Markdown/Note 格式、`68.0%` 客户端测试写进脱离运行态的假 Context、CDP `229:9` 偏向 DOM、`10/10` 生产工具没设 `timeoutMs`、Eval 主动关掉了 `compaction-basic`，而真正连续出虫的是 **`9` 个超千行热点文件、`63.6%`（`91.7%` P0）核心后端接缝及协调器状态机**。
2. **基于实测纠偏后的可执行结论与 Issue 蓝图见下两篇**：[261214-single-agent-engineering-borrowing-map.md](./261214-single-agent-engineering-borrowing-map.md)（对齐 `Pre × In × At-Boundary × Post` 全表）与 [261214-empirical-experiments-and-actionable-remediation.md](./261214-empirical-experiments-and-actionable-remediation.md)（十项实验、三刀清单与五张候选 Issue）。
