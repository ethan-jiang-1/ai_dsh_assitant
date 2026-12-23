---
status: 排查中
severity: P1
opened: 2026-12-23
source: gate
---

# BUG-1011：Gate 4 `presetIsolationProblems` 忽略 `insert:` 之外的 preset 定义与顶层覆盖

> 严重级别：P1（RE-31 Ch.07 “门禁在但语义失效”：在 patch 顶层覆写 `- id: preset-cabinet-sealed` 可注入 `tool-web` 且 Gate 4 全绿）｜发现：2026-12-23（Round-7 对抗审计 · Squad 6 · Static Gate）｜状态：排查中

## 抓法
结构绕过探针实跑（`checks/gates/architecture-boundary.ts:247-253`）。

## 现象与现场证据
- 在包含合法 3 档 `insert:` 的 patch 中追加顶层 `- id: preset-cabinet-sealed` 并注入 `@deepseek-ai/dsh-tool-web`，`presetIsolationProblems()` 返回 `[]`（绿灯）。

## 根因（读码确认）
`inserted` 仅从 `- insert:` 包裹块内收集节点，对顶层裸 `- id: preset-cabinet-sealed`（DSH 整块替换 config）完全不可见，且 `presets.set(row.config.id, ...)` 对重复 id 采用后写覆盖而非报错。

## 复现
1. 构造含合法 3 档 `insert:` 与顶层 `- id: preset-cabinet-sealed`（含 `@deepseek-ai/dsh-tool-web`）的 patch。
2. 调 `presetIsolationProblems()` → 返回 `[]`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：对全量 `collectCordisRows(rows)` 收集并报错任何重复 `config.id` 或顶层 `preset-cabinet-*` 覆盖，逐条校验禁用插件列表。（代价：同时堵死重复定义与整块替换绕过。）
- 方案 B：保持 `insert:` 创建，但明文禁止任何非 `insert:` 行使用 `preset-cabinet-*` id。（代价：规则更简单，同样 fail-closed。）
