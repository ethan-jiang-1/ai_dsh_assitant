---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-944：SourceLinkedReader 宽屏/全屏模式在无 verification 元数据时隐藏「未经系统复算」警示

> 严重级别：P1（双投影分歧 / 核验披露缺失）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：已修 ｜ 审查：agent — S7 4-shot 独立对抗复核抓出 P1-1..P1-3 与 P2-1..P2-7（双风险弹窗合并揭示外源+涉密风险、MemoryHub 原始文件保存后等待重载再刷新 draftText/draftShas、memoryDrafts 持久化 rawKey 与 draftShas、inlineDirty 守卫、discardInlineEdit 同步 SHA、cabinet-panel diskShaRef 与冲突文案/清除修复、AmbientDock review 聚焦 remembered、dream-tab untrustedArm finally 复位与 batchCanRevert、ERROR_CODE_LABELS 补齐与 toggleReaderGolden 统一 toast）均已当场修齐 ｜ 去向：none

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

## 修好定义
- 值域：`tests/client/ui-risk-and-concurrency-invariants.spec.ts` `BUG-943/944/945` — 宽屏无 verification 字段渲染时断言 `dsha-reader-trust-warn` 可见。
- 表示：同上 `it()`。
- 时序：不适用 + 理由：纯渲染派生条件。
- 相反证据：宽屏 `host-recomputed` 或已有 `hasVerHead` 时不重复渲染摘要区警告。
