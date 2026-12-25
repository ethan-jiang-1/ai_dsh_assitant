---
status: 已修
severity: P1
opened: 2026-12-25
source: gate
classes: [M1, M12]
---

# BUG-1029：`nightly-invariants` 的离线 LTL 检查器对真实会话日志失明——事件名/dispatch 相位/结束标记全是自造词

> 严重级别：P1（文档与 CLI 宣称的「真实 DSH session JSONL 上 lethal-trifecta / hard-deny / dispatch 闭环」离线检查对真实 trace 恒返回 `[]`；4 条不变量 3 条永不触发，真实 fixture 也报 PASS）｜发现：2026-12-25（Round-8 对抗审计 · r8-toolchain-probes）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
按生产者实际发出的事件词表构造「真实形状」trace（`plugin:cabinet/ifc-gate` + `kind:'taint'`；`plugin:cabinet/dispatch` + `phase:'enqueue'`；真实 `turn/end {turn, reason}`），与检查器期望的「合成形状」trace 对照跑 `checkTraceInvariants`；再拿仓库自带真实 fixture 跑 CLI。

## 现象与现场证据
`evidence-output.txt`：

```
===== F1a  real-shaped ifc-gate taint vs synthetic cabinet/taint =====
real ifc-gate trace violations = []
synthetic plugin:cabinet/taint trace violations = [{"invariant":"lethal-trifecta-exfiltration",...}]
===== F1b  real dispatch phases (enqueue) vs synthetic start =====
real dispatch trace violations = []
synthetic phase=start + session/end violations = [{"invariant":"unclosed-dispatch",...}]
===== F1c  real end marker turn/end{reason} does not set endedCleanly =====
phase=start + real turn/end violations = []
===== F1d  circuit-breaker invariant still works (control) =====
real-shaped stage2_reject trace violations = [{"invariant":"post-stage2-reject-step",...}]
```

真实 fixture 实跑：

```
$ node --import tsx/esm probes/diagnose/nightly-invariants.ts --trace tests/fixtures/scenarios/ifc-hard-deny-and-taint/session.v4.jsonl --runs 1
nightly-invariants: seed=20261214 runs=1 checks=5 propViolations=0 traceViolations=0 status=PASS
```

`git grep -n "cabinet/guard\|cabinet/taint" -- ':!vendor'` 只命中探针/单测/归档卡（从未在任何生产者出现）。

## 根因（读码确认）
1. 真实插件迹线类型是 `plugin:cabinet/ifc-gate`（`kind:'hard-deny'|'taint'`，`host/observability.ts:137-156`），检查器读的是 `plugin:cabinet/guard` / `plugin:cabinet/taint` 两个从未存在过的名字（`probes/diagnose/nightly-invariants.ts:482,492`）。
2. 真实 `hard-deny` 数据里没有 `callId`（`host/ifc-hooks.ts:288`），`hardDeniedCallIds` 即便改对事件名也无法与 `tool/result` 关联。
3. 真实 dispatch trace 无 `phase:'start'`/`'error'`（`observability.ts:60-74` 的 union 与 `dispatch-coordinator.ts` 的发射点都没有），`activeDispatches` 永不填充 → `unclosed-dispatch` 恒不触发。
4. 真实结束事件是 `turn/end {turn, reason}`，没有 `session/end` 也没有 `terminated` 字段 → `endedCleanly` 恒 false，`requireDispatchClosure` 分支永不执行。
5. 附带：`OUTBOUND_EXFIL_TOOLS` 只有 `web_search|web_fetch|mcp__fetch__*|mcp__chrome__*`，比运行时 `isBrowserOrWebTool`/`classifyMcpToolName` 的 server/action token 集窄。

## 复现
1. `node --import tsx/esm runtime/tmp/scratch/round8/r8-toolchain-probes/evidence-probe.ts` 看 F1a–F1d。
2. 或直接跑上面的真实 fixture 命令 → `traceViolations=0`。
3. 对照：把 trace 里的事件名换成 `plugin:cabinet/taint` 或把 phase 换成 `start` + `session/end`，立刻出 violation。

## 修复方案（候选，未选定）
- 方案 A（推荐，治本）：探针改读真实词表 —— `plugin:cabinet/ifc-gate` + `data.kind`（`taint` 读 `confidentialRead/untrustedInput`，`hard-deny` 读 `toolName`），dispatch 用真实 phase 集（`enqueue/fifo/…` → 起始，`settled/interrupted/failed/circuit_break` → 终结），结束标记用 `turn/end`；给 hard-deny trace 补 `callId`（或按 turn+toolName 关联）。代价：要动 observability/ifc-hooks 的 trace 形状与快照，中等；收益是 3 条不变量真正复活。
- 方案 B（治标但防复发）：`--trace` 文件里若一个可识别事件都没有，就 exit 2/BLOCKED 而非 PASS；加一个「生产者 `PluginRecordMap`/phase union ↔ 探针词表」的类型级/单测契约。代价：小-中。
- 方案 C：把事件词表抽到 core 单一导出，探针与生产者共用（SSOT），删掉探针里手写的字符串。代价：小，但需改 packages。

## 修好定义
- 值域：真实 `plugin:cabinet/ifc-gate`（`kind:'taint'|'hard-deny'`）、真实 dispatch phase（enqueue…settled）、`turn/end` 结束边界都能触发对应不变量；真实 fixture 两个场景 PASS，翻真实 fixture 的 isError 能报 `hard-deny-bypass`。`tests/checks/nightly-invariants.test.ts` 的「reads real ifc-gate taint, dispatch enqueue, and turn/end vocabulary」「sees the committed ifc-hard-deny-and-taint scenario trace ...」「probe trace vocabulary covers every producer PluginRecordMap type and dispatch phase」覆盖。
- 表示：探针改读真实词表（`plugin:cabinet/ifc-gate` + kind；真实 dispatch phase union；`turn/end`）；hard-deny 无 callId 时按前一条 tool/call（turn+toolName）关联；出站工具复用 `isBrowserOrWebTool`。
- 时序：dispatch 生命周期用真实 enqueue→settled/turn-end 边界；不再用自造 start/session/end。
- 相反证据：BUG-959 只修 tool/result 形状与 approval credit；旧测试用合成 `plugin:cabinet/guard`；真实生产者从未发这些名字。
- 升维：探针词表必须与生产者 union 同源（新增源码契约测试）。
- L1重构：`nightly-invariants` 的 trace 词表改读真实 producer 词表并加「生产者↔探针」契约测试。
