---
status: 已修
severity: P2
opened: 2026-12-09
---

# BUG-612：子会话（never 席位）的「写盘额度 4/5」提示没说明超限会放行，模型误以为会被拦而自缩交付

> 严重级别：P2（提示文案缺口，影响模型行为，不丢数据）｜发现：2026-12-09（财务官子会话 `833e91e2-…` step 19–20）｜状态：已修 ｜ 审查：agent — pnpm check（625/625 tests、17/17 gates）；跨面语义自审：改动只触报错/提示文案与工具 description，判定逻辑未动 ｜ 去向：none

## 现象与现场证据

- step 19 后收到 `写盘额度提示：本回合已自动写入 4/5 次，请保持后续修改聚焦。`
- step 20 模型推理（原文）：「Beyond 5 perhaps blocked… I have 8 files to create plus 4 README edits… That's way more than 5.」随后开始考虑压缩交付结构、节省写入。任务简报本要求 00–07 + README 共 9 个文件。
- 事后复核（2026-12-09 20:57，`ls` 交付目录）：该会话最终写出 `00`–`06` 共 7 个文件加 `scratch.md`，远超 5 次，没有被拦——模型的担心没有发生，缩减交付纯属被提示误导。
- 实际规则（读码）：subagent origin 会话 `never` 审批，超限后放行并审计，不拦。

## 根因（读码确认）

- [`ifc-hooks.ts#L610-L622`](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts)：免费带内的提示只写「已写入 N/cap 次，请保持后续修改聚焦」；「本席位无审批通道，已放行并审计」只在**越过上限之后**才出现。越线前模型看不到后果。
- [`packages/cabinet-core/src/ifc/budget.ts#L5-L8`](../../../packages/cabinet-core/src/ifc/budget.ts)：never 席位 `count >= hardLimit` 走放行分支（BUG-096）。

## 复现

1. 起一个 `cabinet-sealed` 子会话（`cabinet_ask` 派单），让它连续 `write` 4 次。
2. 第 4 次后看注入的 `写盘额度提示`，其中不含「超限会放行」的信息。

## 修复方案（已选）
- **选定：方案 A**——never 席位（subagent origin）的免费带外预警文案补一句「本席位无审批通道：超限不会被拦截，仅审计；请照常写完全部交付文件」。`summary`（`写盘额度 N/5`）与交互席位文案不变。

## 修好定义
1. 子会话（`origin: subagent`）写第 4、5 次后的提示文本含「不会被拦截」类说明（`tests/host/cabinet-host-and-roster.spec.ts` 既有写盘额度 spec 加断言）。
2. 交互席位的预警文案保持原样（不含该句），`summary` 字段不变，既有断言保持绿。
3. 提示仍是中文（BUG-105 约束）。

<details><summary>原候选方案（保留）</summary>

- 方案 A：never 席位的预警文案补一句「无审批通道，超限仅审计不拦截；多文件交付请照常完成」。代价：小；改的是模型可见文本，需 live probe 证明到达请求（`repo-live-probe`）。
- 方案 B：never 席位在免费带内不发预警，只在审计里记。代价：失去「聚焦」的节制作用。
- 方案 C：按简报声明的文件数动态放宽上限。代价：新机制，需 notes 与人拍板，不建议。

</details>

## 修复落地

- 改动：[`ifc-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts) 免费带外的预警，对 `origin: subagent` 席位改为「本席位无审批通道：超过 5 次不会被拦截，仅放行并审计；请照常写完全部交付文件」；交互席位文案与 `summary` 字段不变。
- 红→绿：`tests/host/cabinet-host-and-roster.spec.ts` 既有写盘额度用例加断言 `toContain('不会被拦截')`，先红（`请保持后续修改聚焦。`）后绿；原有 `写盘额度 N/5` 与「已放行并审计」断言保持绿。
- 修好定义 1–3 全部满足。
