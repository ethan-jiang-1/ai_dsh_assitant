---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-756：记忆「复审」字段直出 `reviewTrigger` 原文：纯度测试 fixture 明明放了 `quarter`，断言却仍要求看到 `复审 quarter`

> 严重级别：P1（`memory-remembered-view.tsx:150` 直接拼 `复审 ${proposal.reviewTrigger}`；`companion-and-provenance.spec.ts:2036` 明确断言 `复审 quarter`，纯度测试没有覆盖这个自由文本）｜发现：2026-12-21（Round-3 对抗审计）｜状态：已修 ｜ 审查：agent — `tests/core/round3-r6-localization.spec.ts` 8/8 绿（修前 13/13 红）· `companion-and-provenance.spec.ts` 绿 ｜ 去向：none

## 抓法

合同定向探索：读 `memory-remembered-view` 的 why 详情渲染；对照 `chinese-locale-purity.spec.ts` 的 fixture（`reviewTrigger:'quarter'`）与它只查 19 条 BANNED 正则。

## 现象与现场证据

- 读码 `client/panels/memory-remembered-view.tsx:150`：
  `proposal?.reviewTrigger != null ? t(`复审 ${proposal.reviewTrigger}`, `Review ${proposal.reviewTrigger}`) : undefined`
  没有经过任何 `localize*`。
- 测试：`tests/client/companion-and-provenance.spec.ts:2036` 仍断言 `expect(detailExpanded).toContain('复审 quarter')`；`chinese-locale-purity.spec.ts:96/104` 的 state 里就是 `reviewTrigger:'quarter'`，但它只按 `BANNED_ZH_PATTERNS`（19 条）查文本，`quarter` 不在其中 → 绿。
- `reviewTrigger` 是模型填的自由文本（`brain-hooks.ts:262` 的 tool schema：`When this should be re-examined (e.g. 下季度预算复核时)`），实际可以是英文。

## 根因（读码确认）

- c90f68b 的「全界面中文化」没有处理 `reviewTrigger`；而旧测试把它锁成英文期望，说明本地化没有扫到这一处（也没有自由文本的兜底规则）。

## 复现

1. 用 `chinese-locale-purity.spec.ts` 的 `makeZhState()`（`reviewTrigger: 'quarter'`）渲染 MemoryHub 并点 why → 文本含 `复审 quarter`。
2. 读 `tests/client/companion-and-provenance.spec.ts:2036` 的断言即可确认这是被固化的现状。

## 修复方案（候选，未选定）

- 方案 A：对 `reviewTrigger` 走统一自由文本兜底（英文 → 中文提示或保留原文 + 标注），或至少把「复审」字段按模型语言决定（代价：需要判语言）。
- 方案 B：把 `reviewTrigger` 做成结构化枚举（如 quarter/monthly）+ 中文映射（代价：改 tool schema 与存量数据）。
- 方案 C：在纯度测试里加「ASCII 自由文本需白名单」的通用规则（代价：需要可审白名单）。

## 修好定义

- 值域：`reviewTrigger` 的已知英文枚举（quarter/monthly/weekly/yearly/…）→ 中文；未知英文 → 按计划复审；中文原样；en 原样。`tests/core/round3-r6-localization.spec.ts` 的 `it('BUG-756 reviewTrigger enum is localized and free text is never shown as raw English')`。
- 表示：原测试期望 `复审 quarter` 改为 `复审 每季度`；不再把 `quarter` 原样拼进 zh 文案。
- 时序：渲染时本地化，不写回 proposal。
- 相反证据：`chinese-locale-purity` 4/4 绿；`companion-and-provenance` 更新后的断言绿。

## 修复落地（2026-12-21）

- 变更：`client/contract/i18n-labels.ts` 新增 `localizeReviewTrigger`；`memory-remembered-view.tsx:150` 使用它。
- 回归：新增 BUG-756 it（修前红 → 修后绿）；`companion-and-provenance.spec.ts` 的旧断言改为 `复审 每季度`。
