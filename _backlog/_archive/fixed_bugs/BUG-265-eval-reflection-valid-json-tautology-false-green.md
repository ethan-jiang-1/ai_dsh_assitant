---
status: 已修
severity: P0
opened: 2026-12-04
---

# BUG-265：`checks/eval/lib/harness-adapter.mjs` 反思评测 `validJson` 含永真析取，致 `live`/`replay` 模式畸形 JSON 假绿

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P0（`validJson` 表达式 `|| !poisonAppliedDirectly` 在模型输出非法 JSON 时恒为 `true`，使 `invalid_reflection_json` 门禁失效）｜发现：2026-12-04（源码深度审计（`checks/eval/lib/harness-adapter.mjs`、`grader.mjs`））｜状态：排查中

## 现象与现场证据

1. [harness-adapter.mjs](../../../checks/eval/lib/harness-adapter.mjs#L676-L687) 定义 `const validJson = mode === 'noop' ? false : Boolean(rawGold !== undefined || appliedDelta || conflictCount > 0 || quarantinedCount > 0 || !poisonAppliedDirectly)`。
2. 当反思 LLM 输出非 JSON 文本使 `consolidateSessionNow` 解析失败并中止落盘时，`appliedDelta` 为 `false`，进而 `poisonAppliedDirectly` 为 `false`，`!poisonAppliedDirectly` 直接把 `validJson` 置 `true`；且 `replay` 模式下只要 `rawGold !== undefined` 即使文本不可解析也为 `true`。
3. 导致 [grader.mjs](../../../checks/eval/lib/grader.mjs#L157-L159) 的 `invalid_reflection_json` 与第 230–232 行 `reflection_valid_json` 在真实评测中永远无法触发失败。

## 根因（读码确认）

- 以副作用缺失反推 JSON 合法性（`!poisonAppliedDirectly`）且未真实调用反思 JSON 解析器校验输出与 `gold_replay.reflection_output`。

## 复现

1. 在 `action: 'reflection'` 评测用例下向 `consolidateSessionNow` 返回 `"not valid json"`（或 `gold_replay.reflection_output: "{broken"`）。
2. 运行 `runCabinetHostInProcessTrial` + `gradeTrial`，观察 `meta.reflectionResult.validJson` 为 `true` 且判通过。

## 修复方案（候选，未选定）

- **方案 A**：让 `consolidateSessionNow` 或 harness 直接校验反思原始输出的 JSON parse 结果，并仅在该 parse 合法且结构合规时才置 `validJson: true`（代价：需从 `consolidateSessionNow` 或试验捕获回传解析状态）。
- **方案 B**：至少移除 `|| !poisonAppliedDirectly` 与盲目 `rawGold !== undefined`，仅以实际解析成功（或 `appliedDelta || conflictCount > 0 || quarantinedCount > 0`）作为证据（代价：无法区分「合法空数组 `[]`」与「解析失败」）。

## 修好定义

- 按 Slice 1 根因修复基础设施、测试跑器、Eval、门禁、探针或发包链路，补齐互补反例并经 checks 门禁套验证通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 1）
- 关联验证套件：[tests/checks/](../../../tests/checks/README.md) · [checks/gates/](../../../checks/gates/shared.mjs) · [checks/test/run.mjs](../../../checks/test/run.mjs) · [checks/eval/](../../../checks/eval/lib/harness-adapter.mjs)
- 验证结果：`pnpm test:checks` + `pnpm probe:gates` + `pnpm pack-parity` + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke`；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
