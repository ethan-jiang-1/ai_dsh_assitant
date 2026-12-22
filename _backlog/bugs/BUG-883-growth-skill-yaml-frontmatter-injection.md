---
status: 排查中
severity: P0
opened: 2026-12-23
source: contract
---

# BUG-883：composeSkillMarkdown 未校验 seats/tiers 换行，HTTP save-skill 可注入任意 YAML frontmatter

> 严重级别：P0（YAML 注入 / 权限边界篡改）｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：排查中

## 抓法
对 `src/core/growth/proposals.ts` 与 `src/host/routes/growth-routes.ts` 做参数边界审计，并实跑 Node 24 探针调用 `composeSkillMarkdown`。

## 现象与现场证据
- 源码 `packages/dsh-smart-assistant/src/core/growth/proposals.ts:133-140` 直接字符串拼接 `- ${t}` / `- ${s}`，未做 `SEAT_ID_RE`、换行或 YAML 转义。
- HTTP 入口 `packages/dsh-smart-assistant/src/host/routes/growth-routes.ts:268` 仅过滤非空字符串 `typeof s === 'string' && s.trim() !== ''`；`isGrowthProposalRecord`（`proposals.ts:283`）亦未校验换行。
- 实跑探针输出（`composeSkillMarkdown` 传入含换行的 `seats[0]`）：`\nname: undefined\ndescription: "D"\nmetadata:\n  title: "T"\n  seats:\n    - alpha\n  tiers:\n    - cabinet-general\n  requires-tools: []\ndisable-model-invocation: true\n`。

## 根因（读码确认）
- `composeSkillMarkdown`（`src/core/growth/proposals.ts:133-140`）对 `tiers` 和 `seats` 采用裸 YAML 列表拼接而非 `stringify` / 白名单正则校验。
- 上层路由 `routes/growth-routes.ts:268` 与提案校验 `isGrowthProposalRecord`（`:283`）未拒绝包含控制符/换行的值。

## 复现
1. 向 HTTP `save-skill` 路由提交 `seats: ["alpha\n  tiers:\n    - cabinet-general\n  requires-tools: []\ndisable-model-invocation: true"]`。
2. 打开落盘的 `<cabinetHome>/skills/<slug>/SKILL.md` frontmatter，确认任意键（`tiers`/`requires-tools`/`disable-model-invocation`）已被注入。

## 修复方案（候选，未选定）
- 方案 A：用 `yaml` `stringify` 序列化 frontmatter，并在 `growth-routes.ts`、`isGrowthProposalRecord` 与 `composeSkillMarkdown` 三处统一以 `SEAT_ID_RE` 和 `CABINET_PRESET_IDS` 校验（代价：极小，需补负例单测）。
- 方案 B：仅在 `composeSkillMarkdown` 内调用 `yamlQuote`（代价：若不同步收紧 HTTP 入口，仍可能把非法 seatId 写入提案账本）。
