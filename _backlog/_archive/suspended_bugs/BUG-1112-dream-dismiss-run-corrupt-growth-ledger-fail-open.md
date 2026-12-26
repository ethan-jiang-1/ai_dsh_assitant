---
status: 待修
severity: P2
opened: 2026-12-27
source: audit
classes: [M4]
---

# BUG-1112：DREAM dismiss-run 把损坏的 growth-proposals.json 当空表，返回成功

> 严重级别：P2｜发现：2026-12-27（audit）｜状态：排查中

> **查明为非缺陷：`dream-coordinator.ts:474` 用的是 `readValueOrAbsent(gpLoaded, [])`，corrupt 会 throw（不是返回 []）。代码注释「Read both ledgers before either write」也确实把 growth 读放在任何写之前——这是 fail-closed，不是 fail-open。撤回。**

## 抓法
- 待补（记录具体命令、合同对照或复现途径）。

## 最早可拦截层
- 层：—

## 现象与现场证据
- 待补（只写实际读过或跑过的证据）。

## 根因（读码确认 / 假设）
- 待补。

## 复现
1. 待补。

## 修复方案（候选，未选定）
- 方案 A：待补（代价：待评估）。
- 方案 B：待补（代价：待评估）。
