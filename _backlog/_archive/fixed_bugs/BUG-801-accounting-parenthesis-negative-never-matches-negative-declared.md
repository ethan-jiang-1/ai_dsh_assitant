---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-801：会计括号负数 `(500)` 只被「非负声明」屏蔽，声明 -500 时永远匹配不到

> 严重级别：P2（正文用会计括号写法 `本期亏损 (500) 万元`，figures 声明 -500 时 documentPrintsNumber false → crossCheck not-in-document → verify 失败；同代码注释已承认 accounting parenthesis negatives 但只做正数方向）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r4-*.spec.ts + tests/host/round4-r4-verify-receipts.spec.ts 15/15 绿（修前 15 红） ｜ 去向：none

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

## 修好定义

- 值域：正文 `亏损 (500) 万元` / `亏损（500）万元` 必须证明声明 -5,000,000（括号内 500 的单位仍是万，量级守卫按合同不放松），`亏损 (1,200) 元` 必须证明 -1200，`(¥500)` 证明 -500；同一文本对正 500 仍必须 false。见 `it('BUG-801: accounting parentheses prove the matching negative declaration and never a positive one')`。
- 表示：半角/全角括号、千分位、货币符号、括号内含中文单位（`(500 万)` = -5,000,000）同判，且正数侧「括号不证明正数」保持不变。
- 时序：不适用 — 纯函数、无状态。
- 相反证据：`tests/core/verify-gates.spec.ts` BUG-242/370 的 `本期亏损 (500) 万元` / `（500）万元` 对 500 为 false、`tests/core/helpers/executive-corpus.ts` HOSTILE_NUMBER_MISMATCH_CASES 的括号负数正例必须继续绿；`−500` / `–500` / `-¥500` 的既有负号正例也必须继续绿。
- 相反证据（按合同裁决）：本卡 probe3 把 `亏损 (500) 万元` 对 -500 的 false 当缺陷，但 `security.md:21` 要求中文万/亿变体在相对 1e-9 容差内——该文本是 -5,000,000，-500 必须仍为 false（否则就回到 BUG-795 的量级洞）。回归按 -5,000,000 写；括号**内**单位的 `(500 万)` 同样是 -5,000,000。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/core/verify/verification-trust.ts` 的括号负数归一不再限于 `value >= 0`；归一结果从 `[-N]` 改为「前导空格 + `-N`」（去掉右括号），使括号**外**的单位仍受 BUG-795 的后缀量级守卫（`(500) 万元` = -5,000,000，而不是 -500）。
- 回归：`tests/core/round4-r4-verify-numbers.spec.ts` 的 `it('BUG-801: accounting parentheses prove the matching negative declaration and never a positive one')`。修前：`亏损 (1,200) 元` 对 -1200 为 false 红 → 修后 true 绿；全 4 新文件修前 15/15 红、修后 15/15 绿。相邻 suite：`tests/core` 51 文件 348 passed。
