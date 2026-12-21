---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-802：memo 复合标题拆分不认英文 `and`：`## Facts and Assumptions` 只算 Facts，Assumptions 被报缺失

> 严重级别：P2（合法英文决策备忘的复合标题 `## Facts and Assumptions` → sectionsFound 只有 Facts，缺 Assumptions → verify_deliverable(check_memo_structure:true) 报 missing section；中文 `和`、英文 `&` 都能拆）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r4-*.spec.ts + tests/host/round4-r4-verify-receipts.spec.ts 15/15 绿（修前 15 红） ｜ 去向：none

## 抓法

表示轴：`memo-gate.ts:92-104` 的 split 正则只含 `&|＆|、|/|和|与`；直调 sectionsOfHeading。

```
pnpm exec tsx runtime/tmp/scratch/round4/verify/probe6b.ts
```

## 现象与现场证据

```
sectionsFound ["Facts","Options","Recommendation","Open questions"]
```

- 输入 `## Facts and Assumptions ...`；`Facts & Assumptions` 的既有测试（verify-gates.spec.ts:92-96）通过，证明复合标题是受支持形式。
- `memo-gate.ts:89` 注释「compound headings count for each part」。
- 相反证据：无 `and` / 逗号的测试。

## 根因（读码确认）

- 分隔符集合缺 `and` 与逗号；整串以 facts 开头只命中 Facts，hits.size>0 时 fallback 不救。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round4/verify/probe6b.ts` → sectionsFound 少 Assumptions。
2. 换成 `Facts & Assumptions` 立即通过。

## 修复方案（候选，未选定）

- 方案 A：split 正则加入 `\band\b` 与逗号，并 trim part（代价：注意 "Facts and figures" 误拆，影响有限）。
- 方案 B：改为整行「alias 前缀 + 分隔符 + alias」匹配（代价：实现稍复杂）。

## 修好定义

- 值域：`## Facts and Assumptions` 必须同时计入 Facts 与 Assumptions；`## Facts, Assumptions` 同理；未知词组合只按别名匹配；否定标题仍不计数。见 `it('BUG-802: English and and comma compound memo headings count for every part')`。
- 表示：`and` / 逗号（半角与全角）与既有 `&` / `＆` / `、` / `/` / `和` / `与` 分隔符同判；大小写不敏感、带编号/冒号的标题照常归一。
- 时序：不适用 — 纯函数、无状态。
- 相反证据：`tests/core/verify-gates.spec.ts` BUG-117 的 `Facts & Assumptions` 复合标题、`## 一、事实` 等双语标题、`verify-gates.spec.ts` BUG-345 的否定标题（`事实核查完全失败` 等不得通过）必须继续绿。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/core/verify/memo-gate.ts` 的 `sectionsOfHeading` 分隔符加入半角/全角逗号与 `\band\b`（`Facts and Assumptions` 拆成两段，仍经 aliasMatchesPart 与否定守卫）。
- 回归：`tests/core/round4-r4-verify-memo.spec.ts` 的 `it('BUG-802: English "and" and comma compound memo headings count for every part')`。修前：`sectionsFound` 缺 `Assumptions` 红 → 修后五段齐全绿；全 4 新文件修前 15/15 红、修后 15/15 绿。相邻 suite：`tests/core` 51 文件 348 passed。
