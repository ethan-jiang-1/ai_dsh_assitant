---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-742：损坏的 index.yaml 被下一次 ingest 静默覆盖并降级：confidential/external-untrusted → internal/curated

> 严重级别：P1（安全合同写明「存在但不可解析的 index.yaml 按 confidential + external-untrusted fail-closed」；实际一次 ingest 就把整库从机密+外源降级为 internal+curated）｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/core/round3-r2-corrupt-index-ingest.spec.ts` 1/1 绿 · `knowledge-round1-s2` 6/6 · `knowledge-ingest-seams` 9/9 · `host-fs-gateway` 2/2 · `ingest-entry-point-parity` 1/1 绿 ｜ 去向：none

## 抓法

合同定向探索：构造一个解析失败的 `shared/knowledge/<collection>/index.yaml`，读一次 catalog 得到 fail-closed 结果后调用一次 `ingestFileIntoKnowledgeDir`（internal/curated），再看分类/信任与落盘 index.yaml。探针：`runtime/tmp/scratch/round3/security-audit/corrupt-index-probe.ts`。

## 现象与现场证据

- 实跑输出：
  ```
  BEFORE corrupt index: [ { id: 'shared-knowledge', classification: 'confidential', trust: 'external-untrusted', docCount: 2 } ]
  AFTER  ingest     : [ { id: 'shared-knowledge', classification: 'internal', trust: 'curated', docCount: 2 } ]
  board.md trust after: curated
  ```
- 之后落盘的 `index.yaml` 变成：
  ```
  classification: internal
  trust: curated
  ```
- 读码：`host/host-fs-gateway.ts:403` 的 `readIndexDocument` 解析失败返回 undefined；`host/host-fs-gateway.ts:499-510` 在 indexDoc 为 undefined 时写一份全新 index（用本次 ingest 的 indexMeta）；`core/knowledge/catalog.ts:301-307` 的 `lockedDown` 只用于当次读（confidential+external-untrusted），没有被持久化回 index。

## 根因（读码确认）

- 解析失败本应代表「未知 → 最严」，但 ingest 把「index 不存在」与「index 存在但坏了」都当成同一件空索引处理，直接重写整份 index；原有 collection 级的 `classification` / `trust` 保护面（双单调棘轮）随之被一次正常 ingest 覆盖成低值。
- 违反 `docs/contracts/security.md:13`：『存在但不可解析的 index.yaml 按 confidential + external-untrusted fail-closed』『classification 与 trust 双单调上升棘轮（永不降级或洗白）』。

## 复现

1. `node --import tsx/esm runtime/tmp/scratch/round3/security-audit/corrupt-index-probe.ts`
2. 看 BEFORE 的 `confidential/external-untrusted` 变成 AFTER 的 `internal/curated`，且落盘 index.yaml 被改写。
3. 最小复现：写坏 `index.yaml` → 读 catalog 得 lockedDown → `ingestFileIntoKnowledgeDir(... classification:'internal', trust:'curated')` → 再读 catalog。

## 修复方案（候选，未选定）

- 方案 A：`readIndexDocument` 区分「不存在」与「存在但不可解析」；后者让 ingest 直接拒绝（fail closed），并在用户重建索引前保持 lockedDown（代价：需补一个明确的「重建索引」出口）。
- 方案 B：ingest 时若原 index 存在但坏了，保留 `lockedDown` 的 confidential/external-untrusted floor 再写回，永不降级（代价：要改 index 写入模型）。
- 方案 C：把 lockedDown 状态持久化到 sidecar（如 `.index-corrupt` 标记），读取与写入都以它为准（代价：新增状态文件）。

## 修好定义

- 值域：index.yaml 不存在 → 仍按旧行为 seed 新 index；可解析 → 现有 classification 棘轮；**存在但不可解析**（`collections: [unclosed`、空文件、顶层数组等）→ 拒绝 ingest，不写 index、不落文档、不降级。`tests/core/round3-r2-corrupt-index-ingest.spec.ts` 的 `it('BUG-742 corrupt index.yaml refuses ingest and never downgrades classification/trust')`。
- 表示：各种 corrupt 形态（解析抛错 / 非对象 / 空文件）走同一拒绝路径；原 index.yaml 文本逐字节保持不变，`discoverKnowledgeDirectory` 仍返回 confidential + external-untrusted（docCount 原样）。
- 时序：拒绝后再次 ingest 仍拒绝；修复 index 后正常 ingest 恢复；不因失败留下半写文档或 `.archive` 归档。
- 相反证据：`tests/core/knowledge-round1-s2.spec.ts` 的 BUG-688 fail-closed 测试、`tests/host/knowledge-ingest-seams.spec.ts` / `tests/host/ingest-entry-point-parity.spec.ts` 的正常 ingest 测试必须继续绿；不放松 classification / trust 双单调棘轮。

## 修复落地（2026-12-21）

- 变更：`host/host-fs-gateway.ts` 的 `readIndexDocument` 改为 `absent | ok | corrupt` 三态；`ingestFileIntoKnowledgeDir` 对 corrupt 直接抛错拒绝，不再把「存在但不可解析」当「不存在」重写 index。
- 回归：`tests/core/round3-r2-corrupt-index-ingest.spec.ts` → `it('BUG-742 corrupt index.yaml refuses ingest and never downgrades classification/trust')`（修前红：未抛错；修后绿）。相邻 suite 19/19 绿。
