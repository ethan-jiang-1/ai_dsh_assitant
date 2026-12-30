---
topic: Wave 1 敲打定论（T1 + T2）：跨档通信信道闭环、蓝图包白名单与 cabinet_calc 沙箱
intent: 固化经主人确认的 Wave 1 L1 架构调整方案、单源不变量、改动面与回归测试清单，供后续落地卡直接消费
---

# Wave 1 敲打定论：安全底线与计算沙箱（已确认）

> 状态：设计已拍板（待转落地卡实施）｜ 覆盖：T1（`B2-P0-1`、`B2-P0-2`）+ T2（`B2-P0-3`、`B2-P0-4`）｜ 依据：[B2 安全与隔离审计](261230-b2-security-ifc-audit.md)

## 一、T1-A · 物理移除 `tool-subagent-control` 并设红线兜底（`B2-P0-1`）

### 核查事实
- `@deepseek-ai/dsh-tool-subagent-control` 不仅注册 `send_message`/`list_agents`/`wait_agent`/`interrupt_agent`，还通过 `subagent:identity` 提示段主动向三档预设（含 `cabinet-sealed` 与 `cabinet-external`）注入「Use `send_message` ... Use `list_agents({})`」的跨档绕过指引。
- `@deepseek-ai/dsh-tool-subagent`（`inject = ['tools', 'subagents', 'systemPrompt']`）与宿主 `dispatch-coordinator.ts`（直调 `ctx.subagents`）对该包**零依赖**；非 fixture 测试中零功能用例调用上述 4 工具（仅 `tests/host/surface-declaration-parity.spec.ts` 做清单对账）。

### L1 方案（已拍板：整行移除）
1. **组合层物理删行**：从 `packages/dsh-smart-assistant/patches/cabinet-core.patch.yml` 的三档预设（`cabinet-general` / `cabinet-external` / `cabinet-sealed`）移除 `tool-subagent-control` 行（保留 `tool-subagent` 供单席同档匿名子代理使用，结果由 DSH 原生自动回传父会话）。
2. **运行时红线兜底**：在 `src/core/ifc/tool-policy.ts` 的 `BUILTIN_TOOL_POLICY_RULES` 与 `src/core/ifc/guard.ts` 将 `send_message`、`list_agents`、`wait_agent`、`interrupt_agent` 设为不可推翻 `deny` 红线，防止用户自定义 overlay 重新挂载该包后悄悄复开跨档信道。
3. **同步资产更新**：更新 `src/core/ifc/tool-catalog.ts`、`tests/host/surface-declaration-parity.spec.ts`、prompt 快照，并重跑 `pnpm docs:atlas` 更新 `docs/reference/customization-atlas.generated.md`。

## 二、T1-B · `cabinet_ask` 向非 external 专席的正向污点传导（`B2-P0-2`）

### 单源不变量
`effectiveSessionTaint` 对宿主绑定专席子代理置 `ancestors = []` 的唯一正当理由是：**跨向 external/internal 席位时已经过了 `evaluateCrossSeatTransfer`（干净公网放行 或 人类 SHA-256 审批脱密）**。凡**未经脱密审批门**的 `cabinet_ask`（目标为 `cabinet-general` 如 `secretary`，或 `cabinet-sealed` 如 `finance`），其 `brief` 属于发起方上下文的延续。

### L1 方案
1. 在 `src/host/dispatch-coordinator.ts` 提取单一 helper：`propagateForwardDispatchTaint(callerSid, targetSeat, dispatchId, targetSessionId)`。
2. 当 `!isDownwardExternalTarget(targetSeat)`（即 `toSeat.clearance !== 'internal' && toSeat.preset !== 'cabinet-external'`）时，在启动前把发起方 `confidentialRead` 与 `untrustedInput` 正向写入目标会话。
3. **三路径全覆盖**：新建 spawn（`startActivation` 前）、既有子代理续聊（`sendMessage` 前）、旧根会话回退（`followup` 前）。
4. **反例核验**：
   - 致命三要素 Matter → `cabinet_ask(secretary)`：启动前即持双污点，`guard.ts` 同步硬拒 `mcp__playwright-mcp__*` 与所有外联 MCP。
   - 外源染污 Matter → `cabinet_ask(finance)`：启动前即持 `untrustedInput`，阻止将外源诱饵静默写入 curated 知识/记忆。
   - 干净 Matter → `cabinet_ask(research)`：保持 `allowed-clean-query`；涉密 Matter → `cabinet_ask(research)`：继续 100% 触发 SHA-256 审批卡。

## 三、T2-A · 蓝图包播种白名单 + `manifest.deskDir` 强校验（`B2-P0-3`）

### 核查事实
- `packs/executive-cabinet/` 除冗余空文件 `shared/conflicts.json`（仅 `[]`）外，全部为纯声明式文件；`loadConflicts` 已原生兼容文件缺失为空列表。

### L1 方案
1. **单源路径白名单**：在 `src/core/roster/pack.ts` 定义唯一判定函数 `classifyBlueprintPackPath(relPath)`，由以下三处共用（消除 M8 双实现）：
   - `compilePackDirectory`（编译校验期）
   - `src/core/brain/seed.ts` → `bootstrapCabinetHome`（播种运行期）
   - `src/core/roster/portability.ts` → `collectPackFiles`（3-way 升级对比期）
2. **白名单规则**：
   - **允许**：`pack.yaml`、`USER.md`、`desk/**`、`shared/MEMORY.md`、`shared/commitments.md`、`shared/knowledge/**`、`skills/**`、`advisors/<valid-seat-id>/{seat.yaml,SOUL.md,MEMORY.md}`、`advisors/<valid-seat-id>/{skills,knowledge}/**`。
   - **双期硬拒**：`cabinet.yaml`、`tool-policies.yaml`、`.pack-lock.json`、`dispatches.json`、`audit/**`、`shared/*.json`、`shared/dream/**`、`shared/confidential/**` 以及一切不在白名单内的未知路径。
3. **清理冗余占位文件**：删除 `packages/dsh-smart-assistant/packs/executive-cabinet/shared/conflicts.json`。
4. **强校验 `manifest.deskDir`**：在 `src/core/roster/store.ts`（`validateCabinetManifest` 在提供 `boundaries` 时）与 `src/host/service.ts` 启动加载路径中，把 `manifest.deskDir` 统一接入 `validateDeskDir(...)`，不再仅验 `isAbsolute`。

## 四、T2-B · `cabinet_calc` 跨 realm 异常隔离 + `resourceLimits` + 主线程去阻塞（`B2-P0-4`）

### 核查事实
- 生产代码中 `runOfflineCalc` 仅有 1 个调用点：`src/host/tools/cabinet-calc-tool.ts` 的 `execute`（本身已是 `async`），且未在包公开入口 `src/index.ts` 导出；测试仅 6 个 `tests/core/` 文件直接调用。
- 宿主主线程侧 `hostBridge` 已包 `try/catch`，但 Worker 线程注入进 `vm` 的 `hostBridge` 与 VM 内 `makeReadHelper` 均未包 `try/catch`。

### L1 方案
1. **双向封死跨 realm 异常边界**：
   - Worker 外层 `CALC_WORKER_SOURCE` 的 `hostBridge` 预捕获所需宿主引用并整体 `try { ... } catch { return '{"ok":false,"error":"calculation bridge error"}'; }`；
   - VM 内层 `makeReadHelper` 把 `hostBridge(...)` 调用包入 `try/catch`，任何异常（含 V8 栈溢出 `RangeError`）一律丢弃原对象，仅抛 VM 自己的 `new ErrorCtor(kind + ' failed')`。
2. **内存与栈硬限**：`new Worker(..., { resourceLimits: { maxOldGenerationSizeMb: 64, maxYoungGenerationSizeMb: 16, codeRangeSizeMb: 16, stackSizeMb: 2 } })`。
3. **单一异步实现（零同步/异步双轨）**：
   - 直接将 `runOfflineCalc` 升级为单一异步函数 `Promise<OfflineCalcResult>`（支持可选 `signal?: AbortSignal`）；
   - Worker 线程内部仍用 `Atomics.wait` 保持脚本内 `readText()`/`readCsv()` 同步 API 不变；
   - 宿主主线程彻底移除阻塞式 `Atomics.wait`，改用 `port1.on('message')` 异步响应文件读取 + `Atomics.store`/`Atomics.notify` 唤醒 Worker，同步监听 `worker.on('error'|'exit')`、超时定时器与 `AbortSignal`。
   - 同步更新唯一生产调用方 `src/host/tools/cabinet-calc-tool.ts` 与 6 份 `tests/core/` 测试文件。

## 五、Wave 1 验收与回归矩阵

| 项 | 必补验证 | 对应门禁 / 测试文件 |
|---|---|---|
| T1-A | 三档预设不再挂载 `tool-subagent-control`；强行挂载时 `cabinet-sealed → cabinet-external` 与 `Matter → external` 的 `send_message`/`list_agents` 被同步硬拒 | `tests/host/surface-declaration-parity.spec.ts`、prompt 快照、`pnpm docs:atlas:check`、新增 IFC 跨档负控 |
| T1-B | 致命三要素 Matter → `secretary` 拦 Playwright MCP；外源 Matter → `finance` 保留 `untrustedInput`；干净 Matter → `research` 仍直通 | `dispatch-coordinator` / `ifc-hooks` 集成回归（覆盖 spawn/续聊/旧根三路径） |
| T2-A | 含 `tool-policies.yaml` / 影子 `cabinet.yaml` / 越界 `deskDir` / `shared/session-taint.json` 的恶意蓝图包在 `compilePackDirectory` 与 `bootstrapCabinetHome` 双双被拒 | `pack.spec`、`seed.spec`、`portability.spec`、启动期 `validateDeskDir` 负控 |
| T2-B | 栈耗尽与 `postMessage` 异常不泄漏外层 Worker realm 对象；大数组触发 `resourceLimits` 快速报错不崩宿主；计算超时/取消不阻塞主线程事件循环（并发 timer 响应 < 50ms） | 6 份 `tests/core/` calc 测试迁 `await` + 新增跨 realm/OOM/事件循环非阻塞测试 |

## 六、实施与对抗审查补遗（Wave 1 落地记录）

> 落地验证：`pnpm check` 1844/1844 tests 全绿、17/17 gates 全绿；`pnpm pack-parity`、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke` 全绿；Rung-5 金标双次 `DSH_SNAPSHOT=replay` 通过；`vendor/dsh` 零改动。

### 6.1 实施中额外收口项

- **`session_send_message` 同族红线**：`@deepseek-ai/dsh-tool-session-control` 虽默认关闭，但任意 overlay 强制挂载时会打开无门控跨会话发送信道。`session_send_message` 已纳入 `SUBAGENT_CONTROL_TOOLS` 红线、三档 `TIER_FORBIDDEN_PLUGIN_SLUGS`、`HEADLESS_CODING_PACKAGES`，并由 `ToolPolicy` / `checkHardGuardSync` 全局硬拒。
- **正向污点只对 `cabinet-external` 放宽**：`propagateForwardDispatchTaint` 原拟在目标 `clearance === 'internal'` 时也跳过 `confidentialRead`；fresh-context 审查证明这会给 `cabinet-general` + `clearance: internal` 的专席留下向 external 洗白旁路。修正为仅 `targetSeat.preset === 'cabinet-external'`（已经过跨档审批门）可跳过；其余目标一律正向传导 `confidentialRead`、`untrustedInput` 及 `contextFiles`（含 `expandTildePath`）。spawn 失败回滚仅在 `!activationStarted` 时清除新 `childSid` 污点。
- **蓝图包白名单保留已声明的扩容语义**：`classifyBlueprintPackPath` 对 `advisors/<declared-seat>/**` 允许非控制面新文件（保住 BUG-813 “上游为已删专席新增文件仍按 `deleted-by-user` 规划”的行为）；`shared/**` 仍严格限于 `MEMORY.md`、`commitments.md`、`knowledge/**`。旧格式无 `pack.yaml` seed 的控制面拒绝做了大小写折叠并补 `pack.yaml` / `advisors/*/seat.yaml`。`manifest.deskDir` 在 `validateCabinetManifest` 经 `validateDeskDir` 校验并支持 `packageDir` 边界；`service.ts` 启动前对 loaded/config/env 三个来源均做 `validateDeskDir` + canonical 化。
- **`cabinet_calc` 内存隔离的 Node/V8 怪癖兜底**：当继承环境含 `NODE_OPTIONS=--max-old-space-size=…` 时，V8 会忽略 Worker `resourceLimits`（实测 worker 可涨到 ~5GB 不报 `ERR_WORKER_OUT_OF_MEMORY`）。新增宿主侧 `process.memoryUsage().rss` 100ms 轮询观察器（增长超过 512MiB 即终止 Worker 并报 `calculation exceeded memory limit`），`settle()` 清理 timer；`worker.on('exit')` 加 50ms 宽限避免与已排队 done 消息竞态。clean-env 仍由 `resourceLimits`（64/16/16/2）在 ~150ms 内终止；e2e 覆盖继承 `NODE_OPTIONS` 场景（< 7s 内失败）。
- **测试与门禁同步**：`HEADLESS_CODING_ROWS` 加入 `tool-subagent-control`，同步 `headless.patch.yml`、`headless-guard.ts`、三档预设删行、atlas 与 Rung-5 金标（仅移除 4 个 control 工具 schema 与 `subagent:identity` 段）；`checks/eval/suite.yaml` 的 `prompt_sha` 随模型可见面更新为 `e290b8a0…`；新增 `pack.spec` 恶意包矩阵、`roster-config` / `cabinet-bootstrap-order` deskDir 负控、`tool-policy` 红线负控、`ifc-taint-hardening` 强制挂载与三路径正向污点回归、`ifc-and-calc` 跨 realm/事件循环/中止回归、`calc-unhandled-rejection.e2e` 双环境 OOM 回归。

### 6.2 Fresh-context 4 枪审查处置

- **结论**：首次审查（diff 快照 16:07）`FAIL`；指出两处 P1（`confidentialRead` 未传导至 `clearance:internal` general 目标、Worker `resourceLimits` 被 `NODE_OPTIONS` 覆盖）及三处 P2（`session_send_message` 未覆盖、`validateCabinetManifest` 边界/`packageDir` 缺口、部分测试断言过弱），并确认 bridge 无死锁、红线上不可放宽、白名单无路径逃逸、金标仅预期差异。
- **处置**：两处 P1 已按上述修正并补回归；`session_send_message`、`packageDir`、测试断言均已补齐。复审修复后 `pnpm check` 全绿。
- **诚实边界**：审查为同厂模型（deepseek-v4.1-flash）fresh context，非跨厂独立评审；`validateCabinetManifest` 在**未提供完整 boundaries** 的纯核/旧 helper 调用上仍保持跳过（服务启动路径与所有 HTTP/service 调用已带 boundaries 并校验，已记录为低风险 defense-in-depth 缺口）。
