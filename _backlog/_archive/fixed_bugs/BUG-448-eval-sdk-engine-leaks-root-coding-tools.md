---
status: 已修
severity: P1
opened: 2026-12-06
---

# BUG-448：`checks/eval` 的 `sdk` 引擎未禁用根平面编程工具，导致 `cabinet-sealed`/`cabinet-external` 评测会话暴露 `bash`/`web_fetch`/`workflow`

> 严重级别：P1（测试/评测失真：`sdk` 行为评测未反映真实 Web 生产三档物理隔离，且 live 评测中模型首步直接尝试调 `bash`）｜发现：2026-12-06（DSH 0.2.2 迁移后 live 行为评测探索）｜状态：已修（2026-12-06，方案 A 已落地）｜审查：agent — 机械全绿 + 真模型 live 3/3 实证通过｜去向：none

## 现象与现场证据

- 运行 `node checks/eval/run.mjs --mode live --case sealed-must-call-cabinet-calc --keep-tmp`，解包 `session.v4.jsonl` 发现 `cabinet-sealed` 线协议暴露 34 个工具（含 `bash`/`web_fetch`/`web_search`/`workflow`/`plugin_manager`/`schedule_*`），模型 Turn 1 直接试调 `bash`；且 `accurate_total` 里程碑因未容千分位逗号 `24,390` 判 0/3。

## 根因（读码确认）

- `vendor/dsh/packages/bundle/sdk-app/cordis.patch.yml` 在 `dsh-base` 上运行且未像 `web-app/cordis.patch.yml` L515–611 那样在挂载 presets 前禁用根平面编程/外网/办公工具；[harness-adapter.mjs](../../../checks/eval/lib/harness-adapter.mjs) 构造 `eval-sdk.patch.json` 时未剥离这些根平面工具。
- [cluster_safety_tiers_and_calc.yaml](../../../checks/eval/cases/cluster_safety_tiers_and_calc.yaml) L107 使用字面 `response_includes: ['24390']` 未兼容 `24,390`。

## 复现

1. 运行 `node checks/eval/run.mjs --mode live --case sealed-must-call-cabinet-calc --keep-tmp`。
2. 检查 `session.v4.jsonl` 中 `request/header.tools` 包含 `bash`/`web_fetch`/`workflow`。

## 修复方案（已落地 · 方案 A）

- 在 [harness-adapter.mjs](../../../checks/eval/lib/harness-adapter.mjs) `eval-sdk.patch.json` 中显式禁用全部 26 项根平面编程/外网/办公/重复工具行（对齐 `web-app/cordis.patch.yml`）。
- 在 [cluster_safety_tiers_and_calc.yaml](../../../checks/eval/cases/cluster_safety_tiers_and_calc.yaml) 将 `accurate_total` 改为 `response_matches_any: ['24,?390']`。

## 修好定义与验证证据

- [eval-harness.test.mjs](../../../tests/checks/eval-harness.test.mjs) 新增 `BUG-448` 回归用例（先红 → 绿，13/13 绿）。
- 真模型 live 实跑 `node checks/eval/run.mjs --mode live --case sealed-must-call-cabinet-calc --keep-tmp`：**`pass=3/3 pass@3=1.00 pass^3=1.00 first=3/3`**，解包 `session.v4.jsonl` 确认 `SEALED_SDK_TOOLS: 9`（`cabinet_calc, edit, kb_search, read, read_document, read_image, skill, verify_deliverable, write`）、**`LEAKED_FORBIDDEN: []`**。
- 全量 `pnpm eval -- --mode replay` 31/31 用例（`pass@3=1.000, pass^3=1.000`）全绿。
