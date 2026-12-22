---
status: 已修
severity: P1
opened: 2026-12-23
source: contract
---

# BUG-923：checkDecisionMemo 同行首个占位匹配即 break，合规 TBD 回填掩盖同行裸 X% / TODO

> 严重级别：P1（核验门禁漏检 / 假绿）｜发现：2026-12-23（Round-6 对抗审计 · contract）｜状态：已修 ｜ 审查：agent — S4 4-shot 对抗复核抓出 #1–#9（1200/12 年份约束、openDbInner busy_timeout 与数字 errcode、多 md 列表假降级、TABLE_CELL_FILE_RE %20 与散文误报及 H5、memo-gate 前向掩盖与 TODO、注(-1)/注(1)至(2)、dictSlice 1024B、假绿测试加固）已当场修齐 ｜ 去向：none

## 抓法
读码审计 `packages/dsh-smart-assistant/src/core/verify/memo-gate.ts:178-189` 并实跑 Node 24 探针。

## 现象与现场证据
- 源码 `memo-gate.ts:178-189` 在匹配到首个 `PLACEHOLDER_PATTERNS` 后直接 `break`，跳过同行其余占位。
- 实跑探针输出：`P_CIT_MEMO: {..., "memo":[]}`（输入 `TBD: 缺 2025 年总额，需财务补；另外利润率 X%，TODO` 返回零个裸占位）。

## 根因（读码确认）
- 按行早停假设每行最多一个占位，导致一个合规回填说明即可为同行所有裸 `TODO`/`TBD`/`X%` 提供掩护。

## 复现
1. 调用 `checkDecisionMemo("# T\n## 背景\nx\n## 选项\nx\n## 建议\nTBD: 缺 2025 年总额，需财务补；另外利润率 X%，TODO\n## 风险与假设\nx\n## 下一步\nx")`。
2. 观察 `value.placeholders` 为 `[]`。

## 修复方案（候选，未选定）
- 方案 A：移除 `break` 并用全局正则逐个匹配、逐个独立判定（仅被回填说明覆盖的具体匹配计入 `backfills`，其余计入 `placeholders`）（代价：需确认同一子串不被多重正则重复报）。
- 方案 B：保持单次 `break` 但要求同行不得出现第二个占位模式（代价：报错定位不如逐项准确）。

## 修好定义
- 值域：`tests/core/verify-invariants.spec.ts` — 覆盖前置裸 `X%`、双分句 `TBD: 缺数据；待补：...` 与合规 `TBD:` 引用 `TODO` 清单。
- 表示：同上 `it()`。
- 时序：不适用 + 理由：纯行级结构检查。
- 相反证据：既有 `round4-r4-verify-memo.spec.ts` 全绿。
