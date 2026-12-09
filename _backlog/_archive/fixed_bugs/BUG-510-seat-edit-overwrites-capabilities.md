---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-510：编辑任意席位会整体覆盖 capabilities，静默删除 disableNativeTools / sessionRecall / calc / modelHint / maxTokens

> 严重级别：P1（安全相关：改一个显示名就会把座位声明里的只读/禁工具/会话召回等限制恢复成档位默认；例如 sessionRecall:false 变回 true、disableNativeTools 解除）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 源码 cabinet-panel.tsx:369-373 与 :388：编辑保存时客户端重建 capabilities = { tools: { fsMode }, ...(prevSkillCap ? { skills } : {}), ...(reasoningEffort !== 'inherit' ? { modelProfile: { reasoningEffort } } : {}) }，只手工保留 skills。
- host state-and-seat.ts:653-659 / :688：body 含 capabilities 时用 capRes.value 整体替换；cabinet-core/capabilities.ts:205-221 随后按档位默认回退，未带字段丢失。
- 蓝图席位可直接复现：packs/executive-cabinet/advisors/finance/seat.yaml 的 calc: true、chief/secretary 的 sessionRecall: true 在一次保存后消失。
- 测试 cabinet-ui-slots.spec.ts:3408 只断言 tools.fsMode，calc 丢失不会红。

## 根因（读码确认）

编辑表单只覆盖它渲染的三个能力字段，但发送的是完整 capabilities 对象；宿主按对象整体替换，没有 merge。

## 复现

1. 我的幕僚 → 任一席位 → ⋯ → 编辑席位。
2. 只改显示名，保存。
3. 打开 advisors/<id>/seat.yaml 或重新编辑：calc/sessionRecall/disableNativeTools/modelHint/maxTokens 已丢失。

## 修复方案（选定）

客户端在编辑时携带加载到的完整 capabilities 并只覆盖表单字段；或宿主改为深合并。补一条编辑后保留未渲染字段的行为测试。

## 修好定义

编辑仅改显示名后，原 capabilities 的所有未渲染字段逐字节保留；sessionRecall:false / disableNativeTools 仍生效；测试覆盖。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
