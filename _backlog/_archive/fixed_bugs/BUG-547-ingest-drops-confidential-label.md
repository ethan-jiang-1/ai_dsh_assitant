---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-547：目标 knowledge 目录已有 index.yaml 时，ingest_knowledge 静默保留旧 classification，机密文档降级为 internal

> 严重级别：P1（记录说 confidential、面板显示 internal、外席可搜到）｜发现：2026-12-08（源码审计 + 实机/CDP 证据）｜状态：已修 ｜ 审查：agent — pnpm check（598/598 tests、17/17 gates）+ pnpm check:ui（12/12 journeys、6 视口）+ 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- host-fs-gateway.ts:354-360 只在 index.yaml 不存在时写 classification。
- growth-coordinator.ts:575-605/720-745 的 record 写 requestedClass，但磁盘 index 不变。
- 结果：提案记录与集合元数据不一致；discoverKnowledgeDirectory 读过 index 后公开给外席。

## 根因（读码确认）

ingest 只创建不存在的 index，没有合并/升级已有分类。

## 复现

1. shared/knowledge/index.yaml 预置 internal。
2. ingest_knowledge(classification:"confidential", confirm:true)。
3. 面板仍显示 internal；外席 kb_search 命中。

## 修复方案（选定）

已有 index 时按最严分类升级（或拒绝降级并要求隔离路径）；提案/面板/磁盘三处一致。

## 修好定义

机密 ingest 后集合为 confidential；外席不可搜；面板一致；测试覆盖。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui`（12/12 冻结旅程 + 6 视口几何）全绿（2026-12-08）。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock `role=status`、搜索/文件选择可访问名、未可信 dock 二次确认、阅读器交付级失败清空、记忆刷新失败可见提示均实机复核。
- 残余/取舍：按卡面 `修好定义` 的窄修复落地；同类 P2 与更广迁移另卡讨论。
