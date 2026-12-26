---
status: 待修
severity: P2
opened: 2026-12-27
source: audit
classes: [M4, M11]
---

# BUG-1111：routines.json 损坏在 state 投影里是静默空列表，没有 routinesError 标记

> 严重级别：P2｜发现：2026-12-27（audit）｜状态：排查中

> **查明为非缺陷：getRoutines 的读侧 fail-open 已带 `fail-open-ok` 豁免（owner: cabinet-host / approver: arch / TTL 2027-06-30，docs/testing.md 允许只读 UI 投影的逐站点豁免）；写路径仍 409。把既有已批准豁免重新当新缺陷 = 重复卡，撤回。**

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
