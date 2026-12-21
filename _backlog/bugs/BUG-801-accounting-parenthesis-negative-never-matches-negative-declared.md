---
status: 排查中
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-801：会计括号负数 `(500)` 只被「非负声明」屏蔽，声明 -500 时永远匹配不到

> 严重级别：P2（正文用会计括号写法 `本期亏损 (500) 万元`，figures 声明 -500 时 documentPrintsNumber false → crossCheck not-in-document → verify 失败；同代码注释已承认 accounting parenthesis negatives 但只做正数方向）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

## 抓法

表示轴：`verification-trust.ts:89-92` 的括号归一（`(500)`→`[-500]`）只在 `value >= 0` 时执行；直调正负两侧。

```
pnpm exec tsx runtime/tmp/scratch/round4/verify/probe3.ts
```

## 现象与现场证据

```
"亏损 (500) 万元" -500 => false
"亏损（500）万元" -500 => false
"亏损 (500) 万元" 500 => false
"亏损 (1,200) 元" -1200 => false
```

- `verification-trust.ts:89-92`：`if (value >= 0) { ... (500) → [-500] ... }`。
- 相反证据：`verify-gates.spec.ts:406-407` 只断言 `(500)` 不能证明正 500；合同「`-¥500` / `-$500` / `－500` 等负金额视为负数」。

## 根因（读码确认）

- 负数声明的 variant 是 `-500`，原文 `(500)` 里没有 `-`；括号归一只做了正数方向。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round4/verify/probe3.ts` 后四行 → false。
2. 正文 `本期亏损 (500) 万元`，figures `{value:-500, script:'-500'}` → crossCheck not-in-document。

## 修复方案（候选，未选定）

- 方案 A：负数也把 `(N)`/`（N）` 归一成 `-N`，同时保留正数侧「不匹配括号」的断言（代价：需处理同形）。
- 方案 B：token 解析器识别括号负数并给出带符号数值（代价：同 V4 结构修法）。
