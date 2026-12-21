---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-797：checkCitations 不 decode `%20` 路径：合法 markdown 编码引用被判 missing-local-file（readCitedSource 却能读）

> 严重级别：P2（README 的 `[Q3 预算](sources/Q3%20Budget.csv)` 被 verify_deliverable 报 `citation ... invalid (missing-local-file)`；同一引用在 SourceLinkedReader 里能打开）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r4-*.spec.ts + tests/host/round4-r4-verify-receipts.spec.ts 15/15 绿（修前 15 红） ｜ 去向：none

## 抓法

合同定向 / 差分：`checkCitations` 直接 `join(workspace, locator.filePath)` 不解码，而 `readCitedSource` 与 `links.ts` 的 safeDecode 都解；用带空格文件名的两种写法直调。

```
pnpm exec tsx runtime/tmp/scratch/round4/verify/probe10.ts
```

## 现象与现场证据

```
checkCitations "sources/Q3 Budget.csv" => []
checkCitations "sources/Q3%20Budget.csv" => ["missing-local-file"]
checkCitations "sources/Q3%20Budget.csv:L2" => ["missing-local-file"]
  readCitedSource => true
```

- `core/verify/citations.ts:161-172`：`join(workspace, locator.filePath)` 原样；`core/verify/reader.ts:247-250` 会 decode；`core/verify/links.ts:43-45,61` 用 safeDecode。
- 相反证据：`verify-reader.spec.ts` 专门测了 `readCitedSource('sources/Q3%20Budget%20(...).csv:L2')` 成功；citations gate 测试没带 %20。

## 根因（读码确认）

- 三个 gate 各写一份 decode：checkCitations 漏了，导致同一文件三种表示判定不一致（能看不能核）。

## 复现

1. 建 `sources/Q3 Budget.csv`。
2. `pnpm exec tsx runtime/tmp/scratch/round4/verify/probe10.ts` → 编码路径 `missing-local-file`，readCitedSource 却能读。
3. README 的 `## 证据` 下写 `- [Q3 预算](sources/Q3%20Budget.csv)` 后 verify_deliverable 报 invalid。

## 修复方案（候选，未选定）

- 方案 A：`checkCitations` join 前 `safeDecode`（try/catch 保留字面量）（代价：小，注意 V10 的字面 % 文件名）。
- 方案 B：统一 `decodeCitationPath` 供 citations/reader/links 三处共用（代价：改动面稍大）。

## 修好定义

- 值域：`sources/Q3%20Budget.csv` 与 `sources/Q3 Budget.csv` 同判无问题；不存在的目标仍报 `missing-local-file`；`..%2Foutside%2Fsecret.txt` 仍被拒（`outside-workspace` / `invalid`）；无 `%` 的路径行为不变。见 `it('BUG-797: checkCitations decodes percent-encoded paths exactly like readCitedSource')`。
- 表示：`%20` / 空格、`#L` 与 `:L` 行号定位、嵌套目录、字面 `%`（`100% 进展.md`）等同一语义不同拼写必须与 `readCitedSource` 同判定（只解码一次、非法转义按字面量处理）。见 `it('BUG-797 matrix: literal, encoded and encoded-traversal citation spellings get one gate verdict')`。
- 时序：不适用 — `checkCitations` 是纯读文件判定，无状态/副作用；同一文件两种写法在 `readCitedSource` 与 `checkCitations` 的结果必须一致。
- 相反证据：`tests/core/verify-reader.spec.ts` 的 `readCitedSource('sources/Q3%20Budget%20(...).csv:L2')` 正例与 `..%2Foutside%2Fsecret.txt:L1` 拒绝、`tests/core/verify-gates.spec.ts` 的 `100% 进展.md` / 编码中文链接正例、`tests/core/executive-corpus-invariants.spec.ts` 的 `100%_budget.md` 引用必须继续绿。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/core/verify/citations.ts` 新增并导出 `citationPathCandidates`（字面候选优先，`decodeURIComponent` 第二候选、非法转义保留字面量）；`checkCitations` 按候选存在性解析（outside / unreadable / missing 仍按原优先级报因）；`packages/dsh-smart-assistant/src/core/verify/reader.ts` 的 `readCitedSource` 共用同一候选（BUG-804 一并）。
- 回归：`tests/core/round4-r4-verify-reader.spec.ts` 的 `it('BUG-797: checkCitations decodes percent-encoded paths exactly like readCitedSource')`、`it('BUG-797 matrix: literal, encoded and encoded-traversal citation spellings get one gate verdict')`。修前：`checkCitations('sources/Q3%20Budget.csv')` 报 `missing-local-file` 红 → 修后 `problems: []` 绿；全 4 新文件修前 15/15 红、修后 15/15 绿。相邻 suite：`tests/core` 51 文件 348 passed。
