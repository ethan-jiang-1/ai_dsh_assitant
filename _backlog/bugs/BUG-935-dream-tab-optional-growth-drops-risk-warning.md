---
status: 排查中
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-935：dream-tab.tsx 可选成长提案丢失全部 untrusted/confidential 警示，单点即激活

> 严重级别：P1（确认闸门绕过 / 跨层防线缺失）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：排查中

## 抓法
对照 `core/growth/sleep.ts:114-115,156-157,186-187` 与 `host/growth-coordinator.ts:825` 审计 `src/client/panels/dream-tab.tsx:443-478`。

## 现象与现场证据
- 源码 `dream-tab.tsx:469-476` 直接执行 `store.growthOp({ action: 'resolve', id: gp.id, decision: 'confirm' })`，既无风险标签也无 `NRiskConfirm` 或双击确认。
- 后端 `growth-routes.ts:138` 与 `growth-coordinator.ts:825` 亦不校验任何 `confirmUntrusted`/`confirmConfidential` 标志。

## 根因（读码确认）
- DREAM 可选建议区把所有 `attention: 'optional'` 提案按低风险处理，忽略了休眠综合（`sleep.ts`）传递的 `untrustedContext`/`confidentialContext` 标志。

## 复现
1. 由含外源/涉密上下文的记忆提案触发 `runSleepSynthesis()` 生成 `attention: "optional"` 的成长建议。
2. 打开记忆中心「整理与恢复」页签，单点「采纳」立即激活，无任何警示弹窗。

## 修复方案（候选，未选定）
- 方案 A：在 `dream-tab.tsx` 补齐 `untrusted`/`confidential` 徽章并复用 `NRiskConfirm` 弹窗，同时在后端 `growth-coordinator.ts` 强制校验确认标志（代价：前后端小幅同步改动）。
- 方案 B：仅在 `dream-tab.tsx` 复刻双击确认（代价：服务端直调仍可绕过）。
