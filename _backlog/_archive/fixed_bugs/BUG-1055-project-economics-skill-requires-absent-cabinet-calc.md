---
status: 已修
severity: P2
opened: 2026-12-25
source: audit
classes: [M8, M11]
---

# BUG-1055：`project-economics` 技能在默认 `cabinet-general` 主理人可见，却要求调用该席没有的 `cabinet_calc`

> 严重级别：P2（模型可见技能正文直接点名一个当前会话不存在的工具，默认随包 chief 就命中；会诱导模型尝试 `cabinet_calc` 或声称「已用确定性计算复核」）｜发现：2026-12-25（Round-8 对抗审计 · r8-assets-docs）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
直接跑官方 `cabinet:preview-prompt chief --json`，看 `visibleSkills` 与 `effectiveTools` 是否自洽。

## 现象与现场证据
命令：

```
TSX_TSCONFIG_PATH=tsconfig.tsx.json node --import tsx/esm tools/maintenance/cabinet-cli.ts preview-prompt chief --json
```

输出（经 `node -e` 取字段）：

```
skills: ..., project-economics, ...
has cabinet_calc: false
project-economics visible: true
```

chief 的 `effectiveTools` 里确实没有 `cabinet_calc`，但有 `verify_deliverable`。技能正文 `presets/assistant/skills/project-economics/SKILL.md:46-47` 原文：

```
- Recompute totals with a deterministic calculation tool (`cabinet_calc`) or shipped script and run
  `verify_deliverable` before presenting figures, ...
```

## 根因（读码确认）
`project-economics/SKILL.md:5-6` 的 `metadata.tiers: [cabinet-general, cabinet-sealed]`，没有 `metadata.requires-tools`。`core/roster/capabilities.ts:579-600` 的 `scanSkillDirectoryEntries` 只在 `requiresTools !== undefined` 时按 `effectiveToolSetForSeat` 过滤；`resolveEffectiveCapabilities` 对 `cabinet-general` 的 `calc` 默认是 `false`（`:282-284`），chief 又没显式 `calc: true`（`packs/executive-cabinet/advisors/chief/seat.yaml:20-25`，`skills.mode: all`）。`tests/host/skill-and-form-schema-parity.spec.ts:144-176` 的「按档校验」把 chief + finance 的工具并成一个 `mountedTools` 再断言，finance（sealed，有 calc）把 chief 的缺口掩盖了。

## 复现
见上命令；`preview-prompt chief --json` 里 `effectiveTools` 无 `cabinet_calc`，`visibleSkills` 含 `project-economics`。

## 修复方案（候选，未选定）
- 方案 A：给 `project-economics/SKILL.md` frontmatter 加 `requires-tools: [cabinet_calc]`。代价：默认 chief 会看不到该技能；若希望 chief 保留则同时给 chief 开 `capabilities.tools.calc: true`（新增模型工具，需行为回归）。
- 方案 B：改 `metadata.tiers` 为 `[cabinet-sealed]`。代价：cabinet-general 有 `calc: true` 的自定义席将不再收到该技能。
- 方案 C：把技能正文改为「有 `cabinet_calc` 时用它，否则手写可复算算式并标注未机械复核」。代价：改 prompt 语义，需快照 refresh + 人工过 diff。

## 修好定义
- 值域：`project-economics` 技能对默认 chief（effectiveTools 无 `cabinet_calc`）不可见；对 finance（sealed，有 calc）可见；per-seat 可见性测试通过。`tests/host/skill-and-form-schema-parity.spec.ts` 的「keeps a curated skill that names cabinet_calc visible only to seats whose effective tools include it」覆盖。
- 表示：`project-economics/SKILL.md` frontmatter 加 `requires-tools: [cabinet_calc]`，技能过滤按 effective tools 决定；已刷新 6 个 prompt snapshot 与 4 个 scenario transcript。
- 时序：不适用（技能可见性配置）。
- 相反证据：旧 metadata.tiers 含 cabinet-general 却无 requires-tools；旧 parity 测试把 chief+finance 工具并集掩盖缺口（已改 per-seat）。
- 升维：技能声明的 requires-tools 必须由技能过滤消费，不能只按 tiers。
- L1重构：`project-economics` 的 `requires-tools` 与 `capabilities.scanSkillDirectoryEntries` 的工具过滤对齐，parity 测试逐席断言。
