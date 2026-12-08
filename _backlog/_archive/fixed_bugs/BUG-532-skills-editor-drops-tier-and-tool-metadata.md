---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-532：「微调」技能会重写 SKILL.md，静默丢掉 metadata.tiers / requires-tools / invocation 开关

> 严重级别：P1（层级隔离被悄悄放宽到所有档位，且原文件不可恢复）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- memory-hub-panel.tsx:28-49/322-331 保存只提交 title/description/body/scope/seats；HubSkillItem 不含 tiers。
- growth-routes.ts:198-223 不读取 body.tiers；proposals.ts:337-345 只写 title/description/body/tiers(undefined)/seats。
- skill-provider.ts:132-134 按 tiers 过滤；丢失后技能对所有 preset 可见。

## 根因（读码确认）

编辑表单只覆盖四个字段，宿主按新对象重写 Markdown，未保留未渲染的 frontmatter。

## 复现

1. 给一个共享技能加 metadata.tiers: [cabinet-sealed] 与 requires-tools: [schedule_create]。
2. 在打法库点微调，改一行正文并保存。
3. 检查 SKILL.md：tiers/requires-tools 消失。

## 修复方案（选定）

编辑时携带原 frontmatter 并深合并；服务端 save-skill 接受/保留 tiers、requires-tools、invocation 标志；无法保留时拒绝保存。

## 修好定义

带档位/工具/调用限制的技能不再提供会丢元数据的编辑器，并明确提示直接编辑 SKILL.md；普通技能编辑器行为不变。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
