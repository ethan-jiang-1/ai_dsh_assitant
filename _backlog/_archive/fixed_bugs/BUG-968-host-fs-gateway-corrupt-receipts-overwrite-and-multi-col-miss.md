---
status: 已修
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-968：`recordHostVerificationReceipt` 静默覆写损坏的 `verification-receipts.json`；`ingestFileIntoKnowledgeDir` 多集合未命中 `indexEntryId` 时漏棘轮

> 严重级别：P1（信任回执账本损坏后全量历史被静默抹除；多集合入库机密文档后集合仍为 `internal` 并暴露给外联席）｜发现：2026-12-23（Round-7 对抗审计 · Squad 1 · Host/Gateway）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（24362a27）检出 F1-F7 并已全部原地修绿；同步收口 host-fs-gateway readIndexDocument 软链对账与 service.ts commitManifest 边界透传｜去向：none

## 抓法
`pnpm exec tsx -e` 对损坏 `verification-receipts.json` 调 `recordHostVerificationReceipt`，以及用不匹配 `indexEntryId` 对多集合 `index.yaml` 调 `ingestFileIntoKnowledgeDir`。

## 现象与现场证据
- `PROBE 14`：写入 `'{corrupt json!!!'` 后调用 `recordHostVerificationReceipt`，文件被直接覆写为仅含 `deliverables/d1` 的单条 JSON（历史回执全丢）。
- `PROBE 15`：`collections: [{ id: 'market-col', path: 'market', classification: 'internal', trust: 'curated' }]` 下以 `targetDir: <kbRoot>/market`、`indexEntryId: 'wrong-id'`、`classification: 'confidential'` 入库，`market-col` 仍保持 `classification: 'internal'`。

## 根因（读码确认）
1. `packages/dsh-smart-assistant/src/host/host-fs-gateway.ts:238-246,273,290`：`loadReceiptsMap` 吞掉解析错误返回 `{}`，且临时文件写为 `${path}.${process.pid}.tmp`（无随机后缀、无 fsync）。
2. `host-fs-gateway.ts:562-586`：多集合模式下若无条目匹配 `wantedEntryId`，静默跳过 `classification` 棘轮而不按路径反查所属集合或 fail-closed。

## 复现
1. 向 `shared/verification-receipts.json` 写入 `'{corrupt json!!!'` 后调 `recordHostVerificationReceipt` → 损坏文件被单条记录覆盖。
2. 多集合 `index.yaml` 中传入不匹配的 `indexEntryId` 入库机密文件 → `market-col` 保持 `internal`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`loadReceiptsMap` 区分 `absent`/`corrupt`（损坏即拒写或隔离），写入改用 `atomicWriteFileSync`；`ingestFileIntoKnowledgeDir` 未命中 `wantedEntryId` 时按 canonical `targetDir` 归属匹配，零匹配则 fail-closed 抛错。（代价：极小改动，符合 Round-6 fail-closed 标准。）
- 方案 B：额外在写入回执前保存损坏副本至 `.corrupt.<ts>`。（代价：便于取证，但仍须停写或报错。）
## 修好定义
- 值域：损坏/软链 `verification-receipts.json` 与 `shared/` 父目录软链、`index.yaml` 软链/悬垂软链均 fail-closed 拒写不覆写历史；多集合未命中 `indexEntryId` 时先匹配再写入，零匹配抛错不留孤儿文件（`tests/core/ifc-s2-guards.spec.ts` BUG-968）。
- 表示：同 `canonicalRoot` 多个 `collections:` 条目均同步棘轮 `classification` 与 `untrustedFiles`。
- 时序：`recordHostVerificationReceipt` 改用 `atomicWriteFileSync`；`ingestFileIntoKnowledgeDir` 失败零盘面残骸。
- 相反证据：对齐 `security.md` §1.5 与 S1 复核意见（`readIndexDocument` 软链对账）。
