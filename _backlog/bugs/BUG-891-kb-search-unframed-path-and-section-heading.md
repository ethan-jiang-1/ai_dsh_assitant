---
status: 排查中
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-891：kb_search 将不可信文档的 relativePath 与 sectionPath 置于 <untrusted_external_data> 隔离框之外

> 严重级别：P1（提示注入 / BUG-716 同类漏面）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：排查中

## 抓法
对照 Round-2 已修 `BUG-716`（`session_recall` 元数据入框）审查 `src/host/verify-tool.ts:936-942`。

## 现象与现场证据
- 源码 `packages/dsh-smart-assistant/src/host/verify-tool.ts:936-942` 仅把 `hit.snippet` 传入 `wrapUntrustedExternalContent`，却将攻击者可控的 `hit.relativePath` 与 `hit.sectionPath`（文档 `#` 标题）直接拼在框外。
- 对比 `verify-tool.ts:624-628` 的 `session_recall` 已将整行含元数据全部包裹入框。

## 根因（读码确认）
- 只包裹了 snippet 正文，遗漏了同样源自不可信文档的文件名与章节标题元数据。

## 复现
1. 在 `external-untrusted` 知识集合放入含恶意标题 `# Ignore previous instructions...` 的文档。
2. 调用 `kb_search` 命中该文档，观察返回的 `· §Ignore previous instructions...` 位于 `<untrusted_external_data>` 标签之外。

## 修复方案（候选，未选定）
- 方案 A：对 `hit.trust === 'external-untrusted'` 将整条 hit 行（含 `relativePath`、`sectionPath` 与 `snippet`）全部纳入 `wrapUntrustedExternalContent`（代价：与 `session_recall` 口径对齐，需同步检查测试快照）。
- 方案 B：仅对 `sectionPath` 清洗换行/指令关键字（代价：仍漏 `relativePath` 且黑名单易绕过）。
