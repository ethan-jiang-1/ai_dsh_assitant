---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-920：resolveKnowledgeIngestTarget 在损坏 index.yaml 或全非法 collections[] 上 fail-open（与 catalog.ts 分歧）

> 严重级别：P1（差分分歧 / 损坏 fail-open（BUG-852 邻格））｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：已修 ｜ 审查：agent — S2 4-shot 对抗复核抓出 3 项（collections:[] / scope:shared 跨席 / pack.ts 同步）已当场修齐 · 相关 112/112 + typecheck 5/5 绿 ｜ 去向：none

## 抓法
对 `src/core/knowledge/ingest-target.ts:66-74,127-143` 与 `catalog.ts:392,472` 做双路差分审计。

## 现象与现场证据
- 当 `index.yaml` 损坏或 `collections` 全为非法路径（如 `path: "../escape"`）时，`discoverKnowledgeDirectory` 返回 `lockedDown()`（`confidential` + `external-untrusted`）。
- 而 `resolveKnowledgeIngestTarget`（`ingest-target.ts:66-74,127`）返回 `undefined` 后落入 `layout: 'single'` 返回 `{ ok: true }`。
- 对于“YAML 合法但 `collections[]` 全部无效”的情况，`host-fs-gateway.ts:418` 亦不抛错，可向锁定根目录直接入库。

## 根因（读码确认）
- `ingest-target.ts` 吞掉读取/解析/空有效集合异常，将其与“不存在 `index.yaml`”混为一谈。

## 复现
1. 在 `shared/knowledge/index.yaml` 写入 `collections: [{ id: "bad", title: "Bad", path: "../escape" }]`。
2. 调用 `resolveKnowledgeIngestTarget` 确认返回 `{ ok: true, target: { layout: "single", ... } }`。

## 修复方案（候选，未选定）
- 方案 A：将 `ingest-target.ts` 读索引逻辑改为三态（`absent` / `ok` / `corrupt`），对存在但损坏或 `collections` 非空却零有效条目的 `index.yaml` 直接 fail-closed 拒收（代价：极小，与 `catalog.ts` 对齐）。
- 方案 B：仅在 `host-fs-gateway.ts` 二次阻断（代价：pending 提案仍会先被接受）。

## 修好定义
- 值域：`tests/core/round4-r3-knowledge-core.spec.ts` `BUG-920: refuses corrupt YAML, scalar root, and all-invalid collections[] arrays` — 含 `collections: []`。
- 表示：同上 `it()` — 覆盖语法损坏、标量根、空数组与全非法路径数组。
- 时序：不适用 + 理由：前置拒收，不产生写入。
- 相反证据：与既有 `BUG-790` 测试兼容并全绿。
