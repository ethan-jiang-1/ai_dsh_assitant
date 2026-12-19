---
status: 已修
severity: P1
opened: 2026-12-19
source: contract
---

# BUG-701：SKILL.md Frontmatter 对非法 tiers 拼写或空 seats: [] fail-open 为全档位/全席位可见且未拦软链

> 严重级别：P1（配置拼错即把内密/专属技能暴露给 cabinet-external）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S10 回归 3 绿 · 相关 core suite 83/83 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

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

## 修好定义

1. parseSkillFrontmatterMeta 对显式 tiers/seats 做严格校验：空数组、未知 tier、非法类型一律返回 undefined（拒绝加载），只有字段缺省才视为不限。
2. scanSkillDirectoryEntries 对 rootDir、目录 entry 与 SKILL.md 文件逐层 lstat 拒软链；skill-provider.get 读文件前再核 lstat 拒 symlink/非 regular。
3. 回归覆盖 invalid tiers/empty seats、symlink file/dir。

## 修复落地（2026-12-20）

- 变更：`src/core/roster/capabilities.ts` `parseSkillFrontmatterMeta` 对显式 tiers/seats 严校验：空数组/未知 tier/非法类型返回 undefined；`scanSkillDirectoryEntries` 增 root/entry/文件 lstat 软链拒绝；`src/host/skill-provider.ts` get 读前 lstat 拒 symlink/非 regular。
- 回归：`tests/core/round1-s10-skill-and-lock.spec.ts` BUG-701 两例（invalid tiers/empty seats、symlink file/dir）；`v6-slice1-foundations` / `v6-slice2-growth-core` 等 83/83 绿。
