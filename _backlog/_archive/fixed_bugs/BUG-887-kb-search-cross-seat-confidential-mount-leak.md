---
status: 已修
severity: P0
opened: 2026-12-23
source: contract
---

# BUG-887：跨席 kb_search 漏算他席机密挂载 excludedRoots，external 席可零污点读取 confidential 内容

> 严重级别：P0（跨席机密泄漏 / Lite-IFC 绕过）｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：已修 ｜ 审查：agent — S2 4-shot 对抗复核抓出 3 项（collections:[] / scope:shared 跨席 / pack.ts 同步）已当场修齐 · 相关 112/112 + typecheck 5/5 绿 ｜ 去向：none

## 抓法
读码审计 `src/core/knowledge/catalog.ts` 与 `src/host/verify-tool.ts`，并实跑 `resolveSeatKnowledgeCollections` 探针验证 `excludedRoots` 缺失。

## 现象与现场证据
- 源码 `packages/dsh-smart-assistant/src/core/knowledge/catalog.ts:696-700` 仅以单席自身的 `resolvedCollections` 计算 `allRoots` 与 `excludedRoots`。
- 宿主 `src/host/service.ts:782` 仅传当前席位的 `seat.knowledge`；`src/host/verify-tool.ts:941` 仅判定 `hit.classification === 'confidential'`，未调用 `host.isConfidentialReadTarget()`。
- 实跑探针输出：`P_KB_CROSS_AND_DOWNGRADE.crossExcluded: [{"id":"corp-pub","cls":"public"}]`（`/corp/secret` 未出现在 `/corp` 的 `excludedRoots` 中）。

## 根因（读码确认）
- 当席位 A（`cabinet-sealed`）挂载 `/corp/secret` 为 `confidential`，而席位 B（`cabinet-external`）挂载父目录 `/corp` 为 `public` 时，单席视角解析看不到 `/corp/secret`，导致 `kb_search` 直接返回机密文件并标为 `public/curated` 且不触发 `confidentialRead` 污点。

## 复现
1. 为席位 A 配置 `scope: mount, path: "/corp/secret", classification: "confidential"`；为外联席位 B 配置 `scope: mount, path: "/corp", classification: "public"`。
2. 调用 `resolveSeatKnowledgeCollections`（或以席位 B 执行 `kb_search`）。
3. 观察席位 B 返回的集合不含 `excludedRoots: ["/corp/secret"]`，可检出并零污点返回机密正文。

## 修复方案（候选，未选定）
- 方案 A：在 `service.ts` 汇总全名册（含 `pack.yaml` 与全部席位）的 `confidential`/`external-untrusted` 挂载根作为全局 `excludedRoots`/升降级下限传入 `resolveSeatKnowledgeCollections`，并在 `kb_search` 命中后按真实绝对路径复核 `isConfidentialReadTarget` / `isUntrustedReadTarget`（代价：需确保全局集合元数据变动失效缓存）。
- 方案 B：在 `cabinet.yaml` 校验期禁止不同席位挂载存在祖先/后代关系的 `scope: mount` 路径（代价：无法约束已有配置或动态挂载，且可能影响合理分域场景）。

## 修好定义
- 值域：`tests/core/knowledge-and-policy-invariants.spec.ts` `BUG-887: cross-seat confidential nested mount is excluded from external parent mount` — 覆盖跨席 `mount` 与 `shared`。
- 表示：同上 `it()` — 嵌套子目录经 `resolveCanonicalSync` 统一归一进 `excludedRoots`。
- 时序：不适用 + 理由：每次解析现读当前名册与磁盘元数据，无陈旧缓存。
- 相反证据：既有 `round4-r1-knowledge-excluded-roots.spec.ts` 与 `host/ifc-taint-hardening.spec.ts` 全绿。
