---
status: 排查中
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-802：memo 复合标题拆分不认英文 `and`：`## Facts and Assumptions` 只算 Facts，Assumptions 被报缺失

> 严重级别：P2（合法英文决策备忘的复合标题 `## Facts and Assumptions` → sectionsFound 只有 Facts，缺 Assumptions → verify_deliverable(check_memo_structure:true) 报 missing section；中文 `和`、英文 `&` 都能拆）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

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
