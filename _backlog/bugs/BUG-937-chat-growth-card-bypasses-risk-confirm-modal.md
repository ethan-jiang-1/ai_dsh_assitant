---
status: 排查中
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-937：对话内联 GrowthProposalCard 对外源/涉密建议绕过 NRiskConfirm 必填泄露确认勾选框

> 严重级别：P1（确认闸门不一致）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：排查中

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
