---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-924：exportSeatPackage 忽略 seat.yaml 中的 confidential 声明，整树泄漏席位本地机密知识库

> 严重级别：P1（数据外泄 / 导出契约违背）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：已修 ｜ 审查：agent — S5 4-shot 对抗复核抓出 #1–#10（未索引同级机密目录、目标 skills/knowledge 软链与 boundaries、routines/matters 软链与 EACCES、telemetry 恶意字段形状、散文隔开缩进父子与重复 Undo 定位、标点噪声与 4 字中文证据、DREAM_JOURNAL_LIMIT 死常量、假绿测试加固）已当场修齐；#10（addDreamSuppression 调用顺序）纳入紧邻的 S6 统一前置守卫 ｜ 去向：none

## 抓法
读码审计 `packages/dsh-smart-assistant/src/core/roster/portability.ts:227-241`。

## 现象与现场证据
- 源码 `portability.ts:227-241` 仅用 `discoverKnowledgeDirectory` 扫磁盘 `index.yaml`；若全部 `classification !== 'confidential'` 则整树复制 `advisors/<id>/knowledge`。
- 未合并 `source.knowledge` 在 `seat.yaml`/`cabinet.yaml` 中声明的 `classification: confidential`，尽管 `strippedFields` 已宣称剔除 `knowledge(mount|confidential)`。

## 根因（读码确认）
- 导出过滤只读取了磁盘元数据，未与席位声明式 `knowledge` 元数据取最高密级并集。

## 复现
1. 给 `internal` 席位 `analyst` 配置 `knowledge: [{ id: "sec", scope: "seat", path: "advisors/analyst/knowledge/private", classification: "confidential" }]`（目录内无 `index.yaml`）。
2. 运行 `cabinet-cli export-seat <home> analyst <outDir>`，确认 `private/` 被完整打入导出包。

## 修复方案（候选，未选定）
- 方案 A：在 `exportSeatPackage` 中按声明式 `source.knowledge` 与磁盘 `index.yaml` 双重取最严密级，跳过/剔除任何被标记 `confidential` 的集合与子目录（代价：极小）。
- 方案 B：导出前若 `source.knowledge` 含任意 `confidential` 条目即整包拒绝复制 `knowledge/`（代价：保守但可能多跳过同席非机密文档）。

## 修好定义
- 值域：`tests/core/portability.spec.ts` `BUG-924 / BUG-925` — 在 `secretary` 席位声明 confidential 而磁盘 `index.yaml` 为 `internal` 时确认不导出 `knowledge/`。
- 表示：同上 `it()`。
- 时序：不适用 + 理由：纯导出快照复制。
- 相反证据：既有无 confidential 的可移植导出/导入用例全绿。
