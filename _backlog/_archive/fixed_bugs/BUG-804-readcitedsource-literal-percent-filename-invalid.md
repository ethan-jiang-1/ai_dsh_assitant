---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-804：合法含字面 `%` 的文件名在 readCitedSource 抛 invalid，checkCitations 却通过

> 严重级别：P2（`readCitedSource('100% 进展.md:L1')` → `{ok:false,errorCode:'invalid'}`（decodeURIComponent 对 `% ` 抛 URIError）；checkCitations 用原始路径能通过 → 引用校验绿但读不出来）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r4-*.spec.ts + tests/host/round4-r4-verify-receipts.spec.ts 15/15 绿（修前 15 红） ｜ 去向：none

## 抓法

表示轴：`reader.ts:247-250` 只要含 `%` 就 decode，非法 escape 直接 invalid；对照 `links.ts:43-45` 的 safeDecode（BUG-141 已认定字面 % 是合法文件名）。

```
pnpm exec tsx runtime/tmp/scratch/round4/verify/probe11.ts
```

## 现象与现场证据

```
readCitedSource literal%: {"ok":false,"errorCode":"invalid","reason":"invalid URI escape in citation \"100% 进展.md\""}
checkCitations literal%: []
```

- `core/verify/reader.ts:247-250`：`if (decodedFile.includes('%')) try decodeURIComponent ... catch return invalid`。
- `links.ts:42-45` 的 safeDecode 用 try/catch 保留字面量。
- 相反证据：`verify-gates.spec.ts:347-364` 有 `100% 进展.md` 的 checkRelativeLinks 正例。

## 根因（读码确认）

- `%20`（应解码）与字面 `%`（不应解码）混在同一个 `includes('%')` 分支；三处 decode 规则不一致。

## 复现

1. 建 `100% 进展.md`。
2. `pnpm exec tsx runtime/tmp/scratch/round4/verify/probe11.ts` → invalid。
3. 在 README `## 证据` 引用 `100% 进展.md:L1`：checkCitations 通过；SourceLinkedReader 点击 → invalid。

## 修复方案（候选，未选定）

- 方案 A：用 links.ts 的 safeDecode 语义（失败保留原串），并优先按字面路径解析（代价：与 V3 统一）。
- 方案 B：从 URL 层统一解一次并记录原始/解码两种候选，按存在性择一（代价：改动面稍大）。

## 修好定义

- 值域：`readCitedSource('100% 进展.md:L1')` 必须 ok 且 content 含正文；`checkCitations` 对同一引用必须无问题；非法 `%` 转义不得再抛 invalid；`..%2Foutside%2Fsecret.txt` 仍被拒。见 `it('BUG-804: a literal percent filename is readable and checkable while encoded traversal stays refused')`。
- 表示：字面 `%` 文件名与 `%20` 编码文件名两条解析路线并存（按存在性择一、非法转义保留字面量），`readCitedSource` 与 `checkCitations` 同判。
- 时序：不适用 — 纯读判定，无状态。
- 相反证据：`tests/core/verify-gates.spec.ts` BUG-141 的 `100% 进展.md` / 编码中文链接正例、`tests/core/verify-reader.spec.ts` 的 `Q3%20Budget%20(...).csv:L2` 正例与编码穿越拒绝必须继续绿。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/core/verify/citations.ts` 的 `citationPathCandidates`（字面优先、safe decode 次选）被 `packages/dsh-smart-assistant/src/core/verify/reader.ts` 的 `readCitedSource` 共用；非法 `%` 转义不再抛 invalid（按字面量候选解析）。
- 回归：`tests/core/round4-r4-verify-reader.spec.ts` 的 `it('BUG-804: a literal percent filename is readable and checkable while encoded traversal stays refused')`。修前：`readCitedSource('100% 进展.md:L1')` 返回 invalid 红 → 修后 ok 绿；全 4 新文件修前 15/15 红、修后 15/15 绿。相邻 suite：`tests/core` 51 文件 348 passed。
