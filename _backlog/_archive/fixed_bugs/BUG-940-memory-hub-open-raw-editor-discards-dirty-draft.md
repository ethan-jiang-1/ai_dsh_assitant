---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-940：openRawEditor 绕过脏草稿保护与 isReady 守卫，切换页签/打开原始文件静默丢弃编辑

> 严重级别：P1（静默丢编辑 / 状态竞态）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：已修 ｜ 审查：agent — S7 4-shot 独立对抗复核抓出 P1-1..P1-3 与 P2-1..P2-7（双风险弹窗合并揭示外源+涉密风险、MemoryHub 原始文件保存后等待重载再刷新 draftText/draftShas、memoryDrafts 持久化 rawKey 与 draftShas、inlineDirty 守卫、discardInlineEdit 同步 SHA、cabinet-panel diskShaRef 与冲突文案/清除修复、AmbientDock review 聚焦 remembered、dream-tab untrustedArm finally 复位与 batchCanRevert、ERROR_CODE_LABELS 补齐与 toggleReaderGolden 统一 toast）均已当场修齐 ｜ 去向：none

## 抓法
读码审计 `packages/dsh-smart-assistant/src/client/panels/memory-hub-panel.tsx:528-532,600-601,870`。

## 现象与现场证据
- 源码 `memory-hub-panel.tsx:528-532`：`openRawEditor` 直接调用 `applySwitchEdit(key)`，跳过 `startEdit` 的脏检查和 `isReady(key)`。
- 点击 Raw 视图下 `shared/MEMORY.md` 标签（`:601`）或页脚「原始文件（高级）」（`:870`）均会直接覆写并丢失未保存草稿，且可能连带触发 `BUG-938`。

## 根因（读码确认）
- 快捷入口绕过了既有受保护的切换函数。

## 复现
1. 在 Raw 视图编辑 `USER.md` 不保存，直接点击 `shared/MEMORY.md` 标签再切回，确认草稿消失且无确认提示。

## 修复方案（候选，未选定）
- 方案 A：让 `openRawEditor` 走与 `startEdit` 相同的脏草稿确认与 `isReady(key)` 校验（代价：极小）。
- 方案 B：为 `USER.md` 与 `shared/MEMORY.md` 分别保存独立草稿槽（代价：略增状态复杂度）。

## 修好定义
- 值域：`tests/client/ui-risk-and-concurrency-invariants.spec.ts` `BUG-938/940` — 脏编辑 USER.md 时点 shared/MEMORY.md 触发放弃确认框且草稿不被覆盖。
- 表示：同上 `it()`。
- 时序：不适用 + 理由：同步切换前守卫。
- 相反证据：干净状态下直接切换并打开目标文件。
