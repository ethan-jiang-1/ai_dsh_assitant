---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-935：dream-tab.tsx 可选成长提案丢失全部 untrusted/confidential 警示，单点即激活

> 严重级别：P1（确认闸门绕过 / 跨层防线缺失）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：已修 ｜ 审查：agent — S7 4-shot 独立对抗复核抓出 P1-1..P1-3 与 P2-1..P2-7（双风险弹窗合并揭示外源+涉密风险、MemoryHub 原始文件保存后等待重载再刷新 draftText/draftShas、memoryDrafts 持久化 rawKey 与 draftShas、inlineDirty 守卫、discardInlineEdit 同步 SHA、cabinet-panel diskShaRef 与冲突文案/清除修复、AmbientDock review 聚焦 remembered、dream-tab untrustedArm finally 复位与 batchCanRevert、ERROR_CODE_LABELS 补齐与 toggleReaderGolden 统一 toast）均已当场修齐 ｜ 去向：none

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

## 修好定义
- 值域：`tests/client/ui-risk-and-concurrency-invariants.spec.ts` `BUG-935/941/942/946` — 渲染双风险 optionalGrowth，验证标签与弹窗同时揭示外源与涉密风险且勾选前按钮禁用，确认携带两项 confirm 标志。
- 表示：`tests/host/coordinator-failure-matrix.spec.ts` 验证缺标志 409、字符串 `"true"` 409；`tests/host/v6-slice2-growth-coordinator.spec.ts` 验证 `confirm_untrusted_required`。
- 时序：不适用 + 理由：确认时点前后端双重校验。
- 相反证据：低风险成长建议仍保持单点采纳。
