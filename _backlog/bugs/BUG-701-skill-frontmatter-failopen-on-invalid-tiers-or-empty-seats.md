---
status: 排查中
severity: P1
opened: 2026-12-19
source: contract
---

# BUG-701：SKILL.md Frontmatter 对非法 tiers 拼写或空 seats: [] fail-open 为全档位/全席位可见且未拦软链

> 严重级别：P1（配置拼错即把内密/专属技能暴露给 cabinet-external）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：排查中

## 抓法

合同定向探索：用 tsx 临时脚本调用 `parseSkillFrontmatterMeta` 传入 `metadata: { tiers: ['cabinet-seald'], seats: [] }`，实跑返回不含 `tiers`/`seats`（fail-open 为全档位可见）。

## 现象与现场证据
- 读码检查 [capabilities.ts](../../packages/dsh-smart-assistant/src/core/roster/capabilities.ts#L295-L315)、[capabilities.ts](../../packages/dsh-smart-assistant/src/core/roster/capabilities.ts#L422-L455) 与 [skill-provider.ts](../../packages/dsh-smart-assistant/src/host/skill-provider.ts#L120-L175)。
- 实跑 PoC（`P18_skill_meta`）：输入 `metadata: { tiers: ["cabinet-seald"], seats: [] }`，返回 `{ name: "secret-skill", description: "Secret", modelInvocable: true, userInvocable: true }`（`tiers` 与 `seats` 全部变成 `undefined`）。

## 根因（读码确认）
- `parseSkillFrontmatterMeta` 过滤掉未知 tier 名或收到空数组后均转为 `undefined`，被下游当作「无限制」；`scanSkillDirectoryEntries` 与 `skill-provider.ts` 读取 `SKILL.md` 均未做 `lstatSync` 软链拦截。

## 复现
1. 调用 `parseSkillFrontmatterMeta` 传入含 `tiers: ["cabinet-seald"]` 与 `seats: []` 的 frontmatter，观察 `tiers`/`seats` 均被静默丢弃变为无限制。

## 修复方案（候选，未选定）
- 方案 A：当 `metadata.tiers` 或 `metadata.seats` 显式存在但含未知值或为空数组时，将该技能判定无效拒绝加载（fail-closed）并记告警，且在 `scanSkillDirectoryEntries` 拒绝目录/文件软链（代价：拼错配置会立刻隐藏技能直到修正）。
- 方案 B：区分 `undefined`（未声明 = 不限）与 `[]`（显式空集 = 无人可见），对未知 tier 直接拒绝（代价：需更新消费者处理空数组）。
