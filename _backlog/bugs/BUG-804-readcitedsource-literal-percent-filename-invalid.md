---
status: 排查中
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-804：合法含字面 `%` 的文件名在 readCitedSource 抛 invalid，checkCitations 却通过

> 严重级别：P2（`readCitedSource('100% 进展.md:L1')` → `{ok:false,errorCode:'invalid'}`（decodeURIComponent 对 `% ` 抛 URIError）；checkCitations 用原始路径能通过 → 引用校验绿但读不出来）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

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
