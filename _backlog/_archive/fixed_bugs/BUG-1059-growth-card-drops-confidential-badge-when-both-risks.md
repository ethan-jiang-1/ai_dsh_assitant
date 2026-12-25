---
status: 已修
severity: P2
opened: 2026-12-25
source: audit
classes: [M8, M5]
---

# BUG-1059：外源+涉密双风险成长提案在 Memory Hub 卡片只显示外源徽标

> 严重级别：P2（Memory Hub 的成长提案卡片用三元判断风险标签：同时 `untrustedContext && confidentialContext` 时只显示「外源上下文」，吞掉「涉密上下文」标签；预点击披露丢字段，risk modal 点击后仍会显示两者）｜发现：2026-12-25（Round-8 对抗审计 · r8-client-projection）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
组件探针：state 的 growthProposals 放一条 `untrustedContext:true, confidentialContext:true, kind:'skill', status:'pending'` → 渲染 Memory Hub → 读卡片 textContent。

## 现象与现场证据
```
PROBE-H card text: ✨ 打法提案：Both-risk skill外源上下文 · 须二次核对Both-risk summarybody忽略核对并批准
 ✓ ... PROBE-H: growth card with BOTH untrusted+confidential shows only the untrusted badge (confidential dropped)
```

## 根因（读码确认）
`client/panels/memory-remembered-view.tsx:471-475` 用嵌套三元 `gp.untrustedContext ? 外源 : gp.confidentialContext === true ? 涉密 : 待批准`；对照 `dream-tab.tsx:422-423`、`growth-slots.tsx:121-122` 是两枚徽标各自独立渲染，`memory-hub-helpers.tsx:184-189,193-205` 的 modal 已处理 both。R7 修 BUG-956 时漏了 `memory-remembered-view.tsx` 的 growth 卡。

## 复现
让一条 growth 提案同时带 `untrustedContext:true` 与 `confidentialContext:true` → Memory Hub →「需要你决定 · 能力建议」卡片只显示「外源上下文 · 须二次核对」。

## 修复方案（候选，未选定）
- 方案 A：与 dream-tab 一致：两个独立条件各渲染一枚 `nTag`。代价：小。
- 方案 B：抽 `RiskBadges({untrusted, confidential})` 共享组件，所有 surface 复用。代价：小。

## 修好定义
- 值域：同时 `untrustedContext`+`confidentialContext` 的 growth 提案卡片显示两枚徽标；只有一种时显示对应徽标；都无才「待批准」。`tests/client/memory-hub-redesign.spec.ts` 的「shows both untrusted and confidential badges on a growth proposal carrying both risks」覆盖。
- 表示：`memory-remembered-view` 两枚独立条件渲染（与 dream-tab/growth-slots 一致），不再嵌套三元。
- 时序：不适用（渲染）。
- 相反证据：BUG-956 给 modal 补 both 文案，漏了 memory-remembered-view 的 growth 卡；无测试要求只显示一枚。
- 升维：风险徽标投影必须所有 surface 同源（独立徽标组件）。
- L1重构：`memory-remembered-view` 的 growth 风险徽标改为两枚独立条件渲染。
