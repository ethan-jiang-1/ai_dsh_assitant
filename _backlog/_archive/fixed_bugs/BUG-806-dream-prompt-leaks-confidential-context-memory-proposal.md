---
status: 已修
severity: P1
opened: 2026-12-21
source: audit
---

# BUG-806：DREAM 把 `confidentialContext: true` 的记忆提案原文（含 sourceQuote）送进模型提示，且可被当作 evidence 通过校验

> 严重级别：P1（`confidentialRead` 会话产出的记忆提案原文进入 DREAM 外部 LLM 提示与 `validateDreamModelOutput` 的 evidence 语料；`confidentialContext` 在 DREAM 过滤器里完全未被读取）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r5-*.spec.ts + tests/host/round4-r5-*.spec.ts 27/27 绿（修前 25 红） ｜ 去向：none

## 抓法

读码 + 真实 host 探针：写一条 `confidentialContext: true, status: 'pending'` 的 USER.md 提案后 `requestDream('manual', {force:true})`，捕获 LLM 的 user 文本；另直调 `buildDreamReconciliationPrompt` / `validateDreamModelOutput`。

```
pnpm exec tsx runtime/tmp/scratch/round4/growth-dream-memory/probe-dream-host.ts
pnpm exec tsx runtime/tmp/scratch/round4/growth-dream-memory/probe-confidential.ts
```

## 现象与现场证据

```
saved proposal confidentialContext: true
DREAM prompt contains confidential secret? true
prompt snippet: "<clean_memory_provenance>\n- [USER.md] 原话：「CONFIDENTIAL_SALARY_FLOOR_7X 仅限保密会话」 -> **薪酬底线**：CONFIDENTIAL_SALARY_FLOOR_7X"
validateDreamModelOutput accepted evidence from confidential proposal: 1 degraded: false
```

- `host/dream-coordinator.ts:1076`：`cleanProposals = allMemoryProposals.filter(p => !p.untrustedContext && p.dreamRunId === undefined)` —— 未排除 `p.confidentialContext`。
- `core/dream/plan.ts:63-66` 的 quoteLines 只筛 untrustedContext/dreamRunId/status，直接拼 sourceQuote + bullet；`:159-161` 的 evidence 语料同源；`core/dream/policy.ts:102-112` 的 fingerprint 也包含它。
- 相反证据：`dream-coordinator.ts:1068-1072` 对 primarySeatMemoryMd 已按 clearance 过滤；现有隔离测试只种 `untrustedContext: true` 提案。

## 根因（读码确认）

- MemoryProposalRecord 同时有 `untrustedContext` 与 `confidentialContext`；DREAM 三处过滤都只处理前者。

## 复现

1. 建一条 `confidentialContext: true` 的 pending USER.md 提案（`remember_preference` 在 taint.confidentialRead 时正写它）。
2. `requestDream('manual', {force:true})` → 发给 LLM 的 `<clean_memory_provenance>` 含原话与 bullet。
3. `validateDreamModelOutput` 把该 confidential 原文当作 grounded evidence 接受。

## 修复方案（候选，未选定）

- 方案 A：DREAM 入口统一白名单 `!p.untrustedContext && !p.confidentialContext`，prompt builder / evidence 语料再加一道防御过滤（代价：confidential 提案不参与 DREAM，与 BUG-681 的 sealed 取舍一致）。
- 方案 B：只在 prompt builder 内显式过滤 confidentialContext（代价：两处重复，需测试防漂移）。

## 修好定义

- **值域**：`confidentialContext: true` 的记忆提案（pending/applied、含 `sourceQuote`）不进入 DREAM 输入；`false` / 缺省仍照常参与。回归：`BUG-806 value: confidentialContext memory proposals never enter the DREAM prompt`。
- **表示**：同一机密内容在 prompt、evidence 语料与 source fingerprint 三种表示下都必须等同不存在。回归：`BUG-806 representation: validateDreamModelOutput refuses evidence that only a confidential proposal supplies`、`BUG-806 representation: the DREAM source fingerprint ignores confidential proposals like the prompt does`。
- **时序**：提案从 pending 变 applied、以及宿主真实 `requestDream('manual',{force:true})` 两次运行的 LLM user 文本都不得含机密原文。回归：`BUG-806 timing: a host DREAM run keeps confidentialContext proposals out of the LLM prompt across pending → applied`。
- **相反证据**：`tests/host/dream-coordinator-and-facade.spec.ts` 的 `enforces input isolation negative controls (sealed primary, non-primary specialist, untrusted, hits non-self-trigger, auto-clean post-fingerprint)`、`tests/core/dream-core.spec.ts` 的 `validates DREAM model output strictly (drops ungrounded items, respects suppressions, sets degraded, excludes sealed seats)` 与 `excludes read-only telemetry hits/lastHitAt from sourceFingerprint while responding to substantive changes` 保持绿（本片已复跑）。

## 修复落地（2026-12-21）

- 变更：
  - `packages/dsh-smart-assistant/src/host/dream-coordinator.ts`：`gatherReadOnlyInputs` 的 `cleanProposals` 白名单补 `!p.confidentialContext`（prompt / evidence / fingerprint 的统一来源）。
  - `packages/dsh-smart-assistant/src/core/dream/plan.ts`：`buildDreamReconciliationPrompt` 的 quoteLines 与 `validateDreamModelOutput` 的 evidence 语料各自再过滤 `confidentialContext`（core 直调也堵住）。
  - `packages/dsh-smart-assistant/src/core/dream/policy.ts`：`computeDreamSourceFingerprint` 的 canonicalProposals 同步排除 `confidentialContext`。
- 回归：新增 `tests/core/round4-r5-growth-dream-memory.spec.ts` 3 条（value / representation ×2）与 `tests/host/round4-r5-dream-growth-host.spec.ts` 的 `BUG-806 timing: ...`。修前红（HEAD + 本片前）：core 3 条全红、host timing 红；修后绿：core 10/10、host 17/17（两文件 27/27）。
- 相邻 suite：`tests/core/dream-core.spec.ts`、`dream-guard-matrix.spec.ts`、`v6-slice3-sleep-and-hub.spec.ts`、`v6-slice2-growth-core.spec.ts` 23/23；`tests/host/dream-coordinator-and-facade.spec.ts`、`v6-slice2-growth-coordinator.spec.ts`、`growth-action-parity.spec.ts` 22/22；`brain-and-verify`、`cabinet-routes`、`coordinator-failure-matrix`、`round4-r7-inbox-memory-routes`、`route-invariants-matrix` 81/81；`round4-r3-knowledge-core` 27/27。
