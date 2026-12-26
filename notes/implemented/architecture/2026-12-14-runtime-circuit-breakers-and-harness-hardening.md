# Agent Note: 双系统运行态熔断护栏与研发态 Harness 硬化

Status: implemented

## Problem

在高频缺陷收敛与多层测试并行之后，仓库仍暴露出跨系统结构性缺口，根因在于**运行态插件执行边界**与**研发态防假绿校验边界**各自存在未闭合的失败模式：

1. **运行态系统**：协调器在派单、事务状态写回、子代理激活取消、长会话上下文压缩（`compaction/summary`）与多子代理并发写盘处存在隐性失败窗口——包括 `deleteRoutine` 跨 `await` RMW 覆盖、派单异常吞错/回退主席、子代理启动后缺少原生 `subagents.interrupt` 与取消控制器绑定、上下文压缩未使热记忆与系统提示词冻结快照失效、7 个异步宿主工具缺声明式 `timeoutMs` 与 `exec.signal` 联动、缺少零模型调用的 Ring-2 两段式循环/步数熔断、并发子代理写共享 `deskDir` 无互斥锁（需同时保留 `BUG-095/096` 单子代理 `overflow-allow`）、超大回执直接撑爆父上下文、以及外部 `mcp__*` HTTP-200 软故障静默放行；
2. **研发态系统**：宿主工具契约缺双边穷举清单、`DSH_SNAPSHOT=refresh` 等快照刷新变量缺默认拦截守卫、Eval 长期未启用真实 `compaction` 且缺 `notTested` 独立分母与 `seed` 输出、CDP 写旅程缺少即时落盘核验、客户端新单测边界缺冻结声明、门禁扩容与退役缺成文同步规程、三处超千行模块聚拢高耦合逻辑、以及缺少无第三方重包依赖的确定性随机属性 + 离线 LTL 时序不变量探针。

## Decision

本仓将运行态保护与研发态防假绿同步固化为现行架构合同，全部约束以 DSH 原生能力（`subagents.interrupt`、`compaction/summary`、`timeoutMs` / `AbortSignal`、`appendPluginRecord`、`SlotTestRuntime` / `RemoteMock`）与零外部依赖纯核/探针实现。

## 运行态护栏与自愈边界

1. **协调器故障恢复与生命周期隔离**：
   - `packages/dsh-smart-assistant/src/host/routine-coordinator.ts` 修复 `deleteRoutine` 异步读改写竞争；
   - `packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts` 绑定启动 `AbortController` 并在中断路径同时调用原生 `subagents.interrupt`；
   - `packages/dsh-smart-assistant/src/host/dispatch-settlement.ts` 承接超 `4,000` 字符（`DISPATCH_SPILLOVER_INLINE_CHARS`）回执向 `<deskDir>/.cabinet-dispatches/` 原子溢流与唤醒信封组装，保留可控节选与引用指针；
   - `packages/dsh-smart-assistant/src/host/matter-coordinator.ts`、`packages/dsh-smart-assistant/src/host/seat-lifecycle.ts` 与 `packages/dsh-smart-assistant/src/host/growth-coordinator.ts` 显式暴露故障与一致状态。
2. **压缩续接与快照失效**：
   - `packages/dsh-smart-assistant/src/host/service.ts` 提供 `invalidateSessionPromptSnapshot` 清理会话级冻结提示快照并同步记忆修订号；
   - `packages/dsh-smart-assistant/src/host/brain-hooks.ts` 订阅原生 `compaction/summary` 触发无损刷新与观测留痕（`'snapshot_refresh'`）。
3. **声明式工具超时与两段式 Ring-2 熔断**：
   - 严格区分 **7 个真异步宿主工具**（`cabinet_ask`、`cabinet_open_matter`、`session_recall`、`kb_search`、`verify_deliverable`、`propose_skill`、`ingest_knowledge`，均声明 `timeoutMs` 并协同 `exec.signal`）与 **3 个纯同步工具**（`remember_preference`、`cabinet_calc`、`read_document`，保持无人工伪造超时）；
   - `packages/dsh-smart-assistant/src/core/ifc/circuit-breaker.ts` 提供 fail-closed 步数与重试熔断器 `TurnCircuitBreaker`：Stage 1 在 `'tools/post-execute'` 注入阻断与 `additionalContexts` 引导模型于宽限步优雅收尾，若仍越线或忽略劝停则于 Stage 2 在 `'agent/pre-step'` 返回 `{ kind: 'reject' }` 并写入 `'plugin:cabinet/circuit-breaker'`（`ignorable: true`），由 `probes/diagnose/diagnose-core.ts` 与 `probes/diagnose/diagnose-smells.ts` 识别 `cabinet-circuit-breaker-tripped`。
4. **多子代理并发写互斥与外部 MCP HTTP-200 软故障告警**：
   - `SubagentWriteOwnership` 在 `packages/dsh-smart-assistant/src/host/ifc-hooks.ts` 中对并发活跃子代理强制共享 `deskDir` 规范路径写入互斥，同时完整保留单子代理多写降级 `overflow-allow`（`BUG-095/096`）；路径所有权按 dispatch 生命周期管理，`dispatch-coordinator.ts` 在终态清理、错误、中断或 dismiss 时释放该子代理的路径，等待审批期间保持，agent dispose 仅作兜底；
   - `detectSilentMcpFailure` 对外部 `mcp__*` 及资源工具返回的 HTTP-200 JSON 软错误（`ok: false` / `success: false` / `partial_success` / `truncated` / 非空 `error`）注入 `additionalContexts` 告警，同时保留 5 个本地工具的既有领域 DTO 契约，仅修正子代理错误空输出误标为 `'done'` 的逻辑；`probes/diagnose/diagnose-smells.ts` 将 `plugin:cabinet/ifc-gate` 的 `mcp-silent-failure` trace 映射为独立 `mcp-silent-failure` smell，使复盘无需翻原始 trace 才能看到该软失败。

## 研发态 Harness 与验证地板

1. **防假绿与清单门禁**：
   - `checks/test/run.ts` 导出 `snapshotRefreshEnvProblems` 默认硬拒 `DSH_SNAPSHOT=refresh|update`、`CABINET_UPDATE_SNAPSHOTS`、`UPDATE_SNAPSHOTS`、`VITEST_UPDATE_SNAPSHOT`（CI 永拒；本地须显式 `--allow-snapshot-refresh`）；
   - `tests/host/prompt-and-schema-snapshot.spec.ts` 校核 Lossy Printer 核心角色/边界标记与主机路径零泄漏；
   - `tests/host/host-tool-contract-inventory.spec.ts` 对 `packages/dsh-smart-assistant/src/host/` `defineTool` 声明与真挂载工具做双边盘点并锁定 7 异步 + 3 同步分类与 `additionalProperties: false`。
2. **Eval 压缩簇与 CDP / Client 真实语义**：
   - `checks/eval/lib/harness-adapter.ts` 支持用例级 `enable_compaction: true` 并落地 `checks/eval/cases/cluster_compaction_and_chaos.yaml`；`checks/eval/lib/config-audit.ts` 执行确定性 Rubric 预检，`checks/eval/lib/stats.ts` 与 `checks/eval/run.ts` 独立输出 `notTested` 与 `seed`；
   - `probes/cdp/webui-frozen-journeys.ts` 在 `J1/J3/J4/J5/J7/J8` 转换点即时校验磁盘文件（`shared/matters.json`、`USER.md`、`shared/memory-proposals.json`、`shared/routines.json`）与 `api/cabinet.state` 一致性，确认已回合未归档事项真实处于 `status !== 'archived'`（如 `'turned'`）；J6 委派菜单探针等待菜单项状态，而不是在 150ms 后再次点击会 toggle 的菜单锚点（后者会把刚打开但尚未渲染的菜单关掉）；
   - `tests/README.md` 冻结手写 `MockCtx` 单测，新增 `tests/client/cabinet-panels-runtime.spec.ts` 基于 `@deepseek-ai/dsh-client-test-runtime` 与 `@deepseek-ai/dsh-remote-mock` 实测两套面板 `HTTP 409`（`errorCode: 'file_modified'`）恢复路径。
3. **规则冻结退役、热点拆瘦与零依赖 Nightly 探针**：
   - `docs/policy.md` 锁定 Gate 13–16 词法扩容冻结与三处同步退役规程（`checks/verify/gates.baseline.json` + `tests/checks/protection-floor.test.ts` + `tools/maintenance/gate-probes.baseline.json`、`docs/policy.md`、`notes/rejected/`）；
   - 从千行热点拆出 `packages/dsh-smart-assistant/src/host/dispatch-settlement.ts`、`packages/dsh-smart-assistant/src/client/panels/memory-hub-helpers.tsx` 与 `probes/diagnose/diagnose-smells.ts`；
   - `probes/diagnose/nightly-invariants.ts` 采用零第三方依赖 32 位 `createMulberry32` 随机属性检验（覆盖熔断器、子代理写互斥、MCP-200 软错误、致命三角/控制面硬拒与写预算）及离线 JSONL 时序不变量 `checkTraceInvariants`。

## Alternatives considered

- **直接用单段 `'agent/pre-step'` `{ kind: 'reject' }` 替代两段式 Ring-2 熔断**：否决。实测 DSH `agent.ts` 在 `'pre-step'` `reject` 时直接终止回合且不产出可见收尾消息，易表现为无解释静默截断；先 Stage 1 `block` + 1 宽限步促总结、忽略后再 Stage 2 `reject` 兼具可解释性与硬兜底。
- **为 3 个纯同步工具统一加挂 `timeoutMs`**：否决。`remember_preference`、`cabinet_calc`、`read_document` 为同步无阻断调用，强加人工超时会制造脱离真实机制的伪配置面；坚持 7 异步 / 3 同步二分清单。
- **重做 5 个本地工具的 `output.schema` 替代增量修复与告警**：否决。强改 `verify_deliverable` 等既有领域 DTO 会破坏上下游面板与脚本契约；保持既定 DTO，仅堵死空错误误标 `'done'` 与 `mcp__*` HTTP-200 静默失败注入告警。
- **引入 `fast-check` 第三方属性测试包与 `dsh-loader-smoke`**：否决。违背核心/探针零重包与 [有意分歧](../testing/2026-11-29-testing-harness-and-agent-eval-engineering.md)（本仓无独立 CLI bin，保留 `dsh-launch-environment`），因此使用零依赖 `Mulberry32` + 离线 JSONL LTL 检查。
- **继续扩张 Gate 13–16 正则/元门禁替代正规退役规范**：否决。脱离运行时失败类的纯词法门禁成本高于收益；冻结扩张并通过 `protection-floor` 基线锁死防静默删减。

## Consequences

- **获得**：运行态具备可观测且无静默降级的超时、两段熔断、并发写互斥、大回执溢流、压缩刷新与 MCP-200 软故障围栏；研发态堵死环境快照刷绿、工具契约漏记、Eval 压缩盲区、CDP 假绿 DOM 与千行单体耦合，并保持 `vendor/dsh/` 零字节改动及零新增重型依赖。
- **代价与约束**：所有改动 `packages/dsh-smart-assistant/` 的交付均触发 Gate 11d 刷新 `_dist/安装手册.md`；`TurnCircuitBreaker` 默认步数上限为 `24` 步（可在配置显式覆写，无效值 fail-closed 回退默认值）；`SubagentWriteOwnership` 只隔离并发不同子代理会话对同一规范路径的交叉覆盖，单子代理多文件写入仍遵循 `BUG-095/096` 放行审计语义。

## Testing

- **纯核与诊断负控**：`tests/core/ifc-budget-and-taint-guards.spec.ts`、`tests/checks/nightly-invariants.test.ts` 与 `probes/diagnose/nightly-invariants.ts --seed 20261214 --runs 200`。
- **宿主与清单集成**：`tests/host/coordinator-failure-matrix.spec.ts`、`tests/host/real-loop-replay-and-chaos.spec.ts`、`tests/host/cabinet-host-and-roster.spec.ts`、`tests/host/host-tool-contract-inventory.spec.ts`、`tests/host/prompt-and-schema-snapshot.spec.ts`、`tests/host/session-diagnose.spec.ts`。
- **防刷绿、Eval、客户端与浏览器**：`tests/checks/test-runner.test.ts`、`tests/checks/eval-harness.test.ts`、`tests/client/cabinet-panels-runtime.spec.ts`、`probes/cdp/webui-frozen-journeys.ts`。
