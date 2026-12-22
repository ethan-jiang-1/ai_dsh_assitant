---
status: 排查中
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-944：SourceLinkedReader 宽屏/全屏模式在无 verification 元数据时隐藏「未经系统复算」警示

> 严重级别：P1（双投影分歧 / 核验披露缺失）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：排查中

## 抓法
读码审计 `packages/dsh-smart-assistant/src/client/reader/source-linked-reader.tsx:55,140-149,207-215`。

## 现象与现场证据
- 窄屏模式（`!wideView`）在第 140 行始终渲染 `dsha-reader-trust-warn`（`未经系统复算`）。
- 宽屏/全屏模式（`>=768px`）跳过第 140 行，仅在第 207 行 `hasVerHead` 为 `true` 时渲染；当交付物无 `verification.json` 与宿主收据时 `hasVerHead` 为 `false`，警示彻底消失。

## 根因（读码确认）
- 宽窄两种视口的核验状态披露条件不一致。

## 复现
1. 在 `>=768px` 视口以宽屏/全屏打开一份无 `verification.json` 也无宿主收据的交付物。
2. 对比窄屏模式确认宽屏缺失「未经系统复算」警示。

## 修复方案（候选，未选定）
- 方案 A：无论 `hasVerHead` 真假，宽屏均渲染 `!isHostVerified` 警示标签（或与窄屏共用同一渲染条件）（代价：极小，补单测）。
- 方案 B：保留证据栏折叠但把警示常驻在标题栏徽章上（代价：略占一行宽度）。
