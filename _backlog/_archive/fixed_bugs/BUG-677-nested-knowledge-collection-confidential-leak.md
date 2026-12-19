---
status: 已修
severity: P0
opened: 2026-12-19
source: contract
---

# BUG-677：嵌套知识集合（path: . 包含 confidential 子集合）向 cabinet-external 泄漏机密内容且免除机密污点

> 严重级别：P0（外联档可经 kb_search 直接检索并读出机密集合全文）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S2 回归 6/6 绿 · 相关 knowledge/ingest 7 文件 35/35 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

## 抓法

合同定向探索：用 tsx 临时脚本构造父集合 `path: '.'` 与 `confidential` 子集合的嵌套 `index.yaml`，以 `cabinet-external` 席位调用 `resolveSeatKnowledgeCollections` 与 `CabinetKnowledgeIndex.search`，实跑检出机密全文。

## 现象与现场证据
- 读码检查 [catalog.ts](../../packages/dsh-smart-assistant/src/core/knowledge/catalog.ts#L402-L413) 与 [index-engine.ts](../../packages/dsh-smart-assistant/src/core/knowledge/index-engine.ts#L112)。
- 实跑 PoC（`P5_nested_leak`）：`index.yaml` 含 `pub (path: ".", classification: "public")` 与 `sec (path: "secret", classification: "confidential")` 及 `secret/payroll.md`（内容 `TOP_SECRET_PAYROLL_998877`）；`resolveSeatKnowledgeCollections` 返回 `colsCount: 1`（`sec` 被剥离），随后 `CabinetKnowledgeIndex.search("TOP_SECRET_PAYROLL_998877", cols5)` 返回 `{ col: "pub", rel: "secret/payroll.md", cls: "public", snippet: "L1: TOP_SECRET_PAYROLL_998877\nL2:" }`。

## 根因（读码确认）
- `resolveSeatKnowledgeCollections` 先过滤掉了 `confidential` 子集合，导致 `collectFilesForCollection` 遍历父集合 `path: "."` 时不知道存在受限子目录，直接把 `secret/payroll.md` 按父集合 `public` 密级索引并暴露给 `cabinet-external`，且不触发机密读拦截或污点。

## 复现
1. 构造含父集合 `path: "."`（`public`）与子集合 `path: "secret"`（`confidential`）的 `index.yaml`。
2. 用 `cabinet-external` 席位调用 `resolveSeatKnowledgeCollections` 与 `CabinetKnowledgeIndex.search`，观察直接命中机密文件内容。

## 修复方案（候选，未选定）
- 方案 A：在 `ResolvedKnowledgeCollection` 保留 `excludedSubRoots`（记录所有更深层兄弟集合根，无论是否对当前席位可见），由 `collectFilesForCollection` 与 `matchKnowledgeCollectionPath` 强制排除（代价：需在全部消费方透传排除根）。
- 方案 B：校验期直接禁止同一知识目录下的集合根互相包含/嵌套（代价：拒绝合法父子分层目录布局）。

## 修好定义

1. discoverKnowledgeDirectory 为父集合标 excludedRoots（所有嵌套在它内部的其它集合根）。
2. collectFilesForCollection 与 matchKnowledgeCollectionPath 跳过 excludedRoots 内文件 → cabinet-external 不再从父集合 kb_search 命中 confidential 子集合内容。
3. 合法集合/子集合各自命中不受影响。

## 修复落地（2026-12-20）

- 变更：`src/core/types.ts` 增 `ResolvedKnowledgeCollection.excludedRoots?`；`src/core/knowledge/catalog.ts` discover 为父集合计算嵌套集合根为 excludedRoots，`matchKnowledgeCollectionPath` 跳过；`src/core/knowledge/index-engine.ts` `collectFilesForCollection` 跳过 excludedRoots。
- 回归：`tests/core/knowledge-round1-s2.spec.ts` BUG-677：外联席位搜索机密 token 0 命中、公开 token 命中、general 席仍能从 sec 命中，`matchKnowledgeCollectionPath(...).matched === false`。
