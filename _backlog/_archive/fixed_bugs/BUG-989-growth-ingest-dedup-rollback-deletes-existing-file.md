---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-989：`ingestKnowledgeFile()` 在 `res.deduped === true` 时的回滚分支会永久删除既有知识库文件

> 严重级别：P1（入库内容幂等去重命中后若后续写 `growth-proposals.json` 失败，已存在的合法知识文件会被 `unlinkSync` 永久抹除）｜发现：2026-12-23（Round-7 对抗审计 · Squad 4 · Host/Growth）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（9f82a5fa）检出 5 项问题并已全部原地修绿（oxlint 零警告 + 5 文件 54/54）｜去向：none

## 抓法
审计 `growth-coordinator.ts:747-752,786-798` 回滚路径 vs `host-fs-gateway.ts:520` `deduped: true` + 实跑 `PROBE2_DEDUP_ROLLBACK`。

## 现象与现场证据
- 探针输出：`PROBE2_DEDUP_ROLLBACK: {"threwMsg":"growth-proposals.json is corrupt; refusing to overwrite","preExistingKbStillExists":false}`——既有的 `shared/knowledge/policy.md` 被永久删除。

## 根因（读码确认）
`packages/dsh-smart-assistant/src/host/growth-coordinator.ts:747-752` 无条件设置 `writtenAbsPath = res.targetAbsPath`，未判定 `res.deduped !== true`；随后 `loadGrowthProposals()` 抛错触发 786-798 行 `unlinkSync(writtenAbsPath)`。

## 复现
1. 准备内容逐字节相同的既有 `shared/knowledge/policy.md` 与 `deliverables/d1/policy.md`。
2. 损坏 `shared/growth-proposals.json`。
3. 调 `ingestKnowledgeFile({ ..., confirm: true })` → 抛错且既有 `shared/knowledge/policy.md` 被删除。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`writtenAbsPath = res.deduped === true ? undefined : res.targetAbsPath`，并在调用 `ingestFileIntoKnowledgeDir()` 前预检 `loadGrowthProposals` 可读性（对齐 BUG-907）。（代价：既防误删也防提前污染 `index.yaml`。）
- 方案 B：仅加 `res.deduped === true` 判定。（代价：补丁更小，但损坏账本时仍可能先改 `index.yaml`。）

## 修好定义
- 值域：`ingestKnowledgeFile()` 命中 `res.deduped === true` 且后续步骤失败回滚时，绝不删除既有知识库文件（`tests/host/v6-slice2-growth-coordinator.spec.ts` BUG-989）。
- 表示：仅对本次新落盘非去重文件执行回滚删除。
- 时序：区分新建文件所有权与去重命中引用。
- 相反证据：既有 `v6-slice2-growth-coordinator.spec.ts` 全绿（含 S3 `BUG-644` 补齐 `sourceKind: "user_chat"` 对齐，9/9）。
