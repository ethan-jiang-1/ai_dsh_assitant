---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-937：对话内联 GrowthProposalCard 对外源/涉密建议绕过 NRiskConfirm 必填泄露确认勾选框

> 严重级别：P1（确认闸门不一致）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：已修 ｜ 审查：agent — S7 4-shot 独立对抗复核抓出 P1-1..P1-3 与 P2-1..P2-7（双风险弹窗合并揭示外源+涉密风险、MemoryHub 原始文件保存后等待重载再刷新 draftText/draftShas、memoryDrafts 持久化 rawKey 与 draftShas、inlineDirty 守卫、discardInlineEdit 同步 SHA、cabinet-panel diskShaRef 与冲突文案/清除修复、AmbientDock review 聚焦 remembered、dream-tab untrustedArm finally 复位与 batchCanRevert、ERROR_CODE_LABELS 补齐与 toggleReaderGolden 统一 toast）均已当场修齐 ｜ 去向：none

## 抓法
对照 `memory-hub-panel.tsx:390-394`、`ambient-dock.tsx:231-235` 审计 `src/client/conversation/growth-slots.tsx:89-101`。

## 现象与现场证据
- 源码 `growth-slots.tsx:89-101` 仅靠本地布尔态 `riskArm` 提示 toast 并允许二次点击直接调用 `act('confirm')`。
- 未要求用户在 `MemoryHubRiskModal`（`NRiskConfirm`）中显式勾选已知晓外源/涉密风险。

## 根因（读码确认）
- 跨表面未复用同一套风险确认组件与后端确认契约。

## 复现
1. 在对话流内渲染一条 `untrustedContext` 或 `confidentialContext` 为 `true` 的 `GrowthProposalCard`。
2. 连点两次「核对并批准」，确认未弹出 `NRiskConfirm` 即直接激活。

## 修复方案（候选，未选定）
- 方案 A：让 `GrowthProposalCard` 复用 `NRiskConfirm` 并在服务端校验确认标志（代价：与 `BUG-935` 同批落地最佳）。
- 方案 B：点击后跳转至记忆中心由 `MemoryHubRiskModal` 处理（代价：多一次页面跳转）。

## 修好定义
- 值域：`tests/client/v6-growth-slots.spec.ts` — 验证弹窗未勾选时按钮禁用、同时披露外源与涉密风险、勾选确认后携带双标志。
- 表示：同上 `it()`。
- 时序：不适用 + 理由：本地模态确认态。
- 相反证据：无风险 `gp-100` 保持一键批准。
