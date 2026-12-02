---
status: 已修
severity: P1
opened: 2026-12-02
---

# BUG-162：`diagnose-core.mjs` 仍匹配已废弃 `'cabinet-dispatch-result'` 致合法财务汇报 100% 误报 `v5-skipped-cabinet-calc` 且丢失 `linkedDispatchIds`，并漏检 `request/header.header.system` 泄漏

> 严重级别：P1（离线诊断探针与 Eval 规则核契约漂移：100% 假阳性且漏检系统提示泄漏）｜发现：2026-12-02（RE-03 探索式测试 E5 实跑探针确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
[data-model.md](../../docs/contracts/data-model.md) §四与 [sources.ts:16](../../packages/cabinet-core/src/roster/sources.ts#L16) 已将派单回传消息的 `source.kind` 改为中文常量 `'派单回传'`（由 `roster-bridge.ts:1153` 实际写入会话日志）。但 `probes/diagnose/diagnose-core.mjs` 仍写死旧英文值 `'cabinet-dispatch-result'`，导致现网真实会话中所有先等财务官测算再汇报的合规轮次均被误报 `v5-skipped-cabinet-calc` 且无法关联 `linkedDispatchIds`；同时 `request/header` 泄漏检查遗漏了 DSH v4 实际嵌套字段 `data.header?.system`。

## 现象与现场证据

运行 `node runtime/tmp/explore/e5-dirty-home-ops/probe3-diagnose-probe.mjs`（Test 3A & Test 3E）实测输出：

1. **Test 3A（真实 `'派单回传'` 100% 误报 + 断链）**：主理人先调用 `cabinet_ask(to="finance")`，等待收到 `source.kind: "派单回传"`（`dispatchIds: ["dsp-fin-001"]`）后再汇报财务官 `cabinet_calc` 结果：
   - 实际 `linkedDispatchIds`: **`[]`**（预期 `["dsp-fin-001"]`）；
   - 实际 `smells`: 误报 **`v5-skipped-cabinet-calc`**（`"Coordinator estimated/wrote financial figures in acknowledgement before cabinet_calc specialist result arrived"`）。
2. **Test 3E（`data.header.system` 泄漏漏检）**：构造 DSH v4 `request/header` 事件将 `AGENTS.md —— 本 repo` 放在 `data.header.system`（与同块第 389/391 行读 `data.header?.config`/`tools` 对齐）→ 实际 `smells: []`（完全漏检 `context-leak`）。

## 根因（读码确认）

1. [diagnose-core.mjs:428-435](../../probes/diagnose/diagnose-core.mjs#L428-L435)：硬编码 `} else if (sourceKind === 'cabinet-dispatch-result')`，未同步 [sources.ts:16](../../packages/cabinet-core/src/roster/sources.ts#L16) 的 `DISPATCH_RESULT_SOURCE_KIND = '派单回传'`。
2. [diagnose-core.mjs:397](../../probes/diagnose/diagnose-core.mjs#L397)：`scanLeakedMarkers(extractText(data.system ?? data.systemPrompt ?? ''))` 遗漏 `data.header?.system`。

## 复现

1. 在仓库根目录执行 `node runtime/tmp/explore/e5-dirty-home-ops/probe3-diagnose-probe.mjs`。
2. 观察 Test 3A 输出：`linkedDispatchIds: []` 且 `smells` 误报 `v5-skipped-cabinet-calc`。
3. 观察 Test 3E 输出：`data.header.system` 含 `AGENTS.md —— 本 repo` 时 `smells: []`。

## 修复方案（候选，未选定）

- **方案 A（推荐：同时兼容新旧常量 + 补 `data.header?.system` + 回归引用真常量）**：在 `diagnose-core.mjs:428` 用 `new Set(['派单回传', 'cabinet-dispatch-result'])` 兼容现网与历史归档日志；第 397 行补 `data.header?.system`；在 `tests/host/session-diagnose.spec.ts` 中导入 `cabinet-core` 的真实 `DISPATCH_RESULT_SOURCE_KIND` 常量做回归测试，杜绝二次漂移。代价：极小。
- **方案 B（增加机械门禁校验影子常量同步）**：除方案 A 外，额外加静态校验确保 `diagnose-core.mjs` 与 `sources.ts` 常量一致。优点：永久防漂移；缺点：增加一条门禁维护项。

## 修好定义

- `probes/diagnose/diagnose-core.mjs` 识别现网 `source.kind = '派单回传'`（与 `packages/cabinet-core/src/roster/sources.ts` 的 `DISPATCH_RESULT_SOURCE_KIND` 同值），并继续兼容历史归档值 `'cabinet-dispatch-result'`：两类派单回传 `user/message` 都会置位本轮「已收到专家结果」，并把 `source.dispatchIds` 汇入 `linkedDispatchIds`。
- 合规轮次（主理人 `cabinet_ask` 财务官 → 收到 `'派单回传'` → 再汇报 `cabinet_calc` 数字）不再误报 `v5-skipped-cabinet-calc`，且 `linkedDispatchIds` 含对应 dispatchId。
- `request/header` 的泄漏扫描覆盖 DSH v4 历史嵌套字段 `data.header?.system`（与 `data.system` / `data.systemPrompt` 一并提取），命中 `AGENTS.md —— 本 repo` 等开发标记时报 `context-leak`。
- `tests/host/session-diagnose.spec.ts` 直接导入 cabinet-core 的真实常量 `DISPATCH_RESULT_SOURCE_KIND` 构造事件；常量改名或探针影子值漂移都会让该测试失败（无需新增门禁项）。

## 验收证据

- 代码：
  - [diagnose-core.mjs](../../probes/diagnose/diagnose-core.mjs)：新增 `DISPATCH_RESULT_SOURCE_KINDS = new Set(['派单回传', 'cabinet-dispatch-result'])`（注释指向 `sources.ts`，由测试钉住真实常量）；`user/message` 分支改用该集合识别派单回传并汇入 `linkedDispatchIds`；`request/header` 泄漏扫描改为 `extractText([data.system, data.systemPrompt, data.header?.system])`。
  - [session-diagnose.spec.ts](../../tests/host/session-diagnose.spec.ts)：新增两个回归用例 `recognizes the shared 派单回传 dispatch-result source kind without a false-positive cabinet_calc smell (BUG-162)` 与 `scans the historical data.header.system field for dev-instruction leaks (BUG-162)`。
- 命令与结果：
  - `node checks/test/run.mjs --lane spec tests/host/session-diagnose.spec.ts` → `tests/host/session-diagnose.spec.ts (11 tests) 24ms`；`test: 11 executed (11 passed, 0 failed) across 1 file(s)`。
  - `pnpm typecheck` → exit 0（两包 `tsc --noEmit`、`tsconfig.test.json`、`tsconfig.scripts.json` 全部通过）。
- 断言内容：
  - `expect(DISPATCH_RESULT_SOURCE_KIND).toBe('派单回传')` 先钉住真实常量；随后用该常量构造派单回传消息，断言 `linkedDispatchIds` 关联 `dsp-fin-001`，且财务官回传后的合规汇报不再出现 `v5-skipped-cabinet-calc`；历史值 `'cabinet-dispatch-result'` 同样完成关联与抑制（防归档日志回归）。
  - `data.header.system` 含 `AGENTS.md —— 本 repo` 时 `smells` 含 `context-leak`；干净 system 文本不误报。
