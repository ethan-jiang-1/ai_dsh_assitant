---
status: 已修
severity: P2
opened: 2026-12-21
source: contract
---

# BUG-799：<1e-20 的数 toLocaleString(maxFractionDigits:20) 舍入成 "0"：正文任意独立 0 都能证明 1e-21 的声明

> 严重级别：P2（`documentPrintsNumber('增长率为 0。', 1e-21) === true`，crossCheck verified，assess 返回 host-recomputed；正文写 0、script 写 `0.000000000000000000001` 即可拿回执）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r4-*.spec.ts + tests/host/round4-r4-verify-receipts.spec.ts 15/15 绿（修前 15 红） ｜ 去向：none

## 抓法

值域轴：`Number.isInteger(1e-21)` 为 false，走 `value.toLocaleString('en-US',{maximumFractionDigits:20})` → `"0"`。直调 documentPrintsNumber 与 assessSeatVerification。

```
pnpm exec tsx runtime/tmp/scratch/round4/verify/probe1.ts
pnpm exec tsx runtime/tmp/scratch/round4/verify/probe12.ts
```

## 现象与现场证据

```
docPrints('0', 1e-21) => true
docPrints('0.0', 1e-21) => true
docPrints('0', 1e-7) => false
docPrints('1', 1e-21) => false
assess {"checked":1,"verified":["概率"],"mismatches":[],"trust":"host-recomputed"}
```

- `verification-trust.ts:66-69`：非整数走 toLocaleString(maxFractionDigits:20)，1e-21 被舍入成 `"0"`，随后 integer 变体 `"0"` 的前后缀检查通过。
- BUG-189 的 `rounded === 0` 检查只在 addUnit 里，没覆盖这条路径（其注释「non-zero number must NEVER round to 0」）。

## 根因（读码确认）

- 极小值经 toLocaleString 舍入后与 0 同形；变体 "0" 命中正文任意独立 0。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round4/verify/probe1.ts` → `docPrints('0',1e-21) => true`。
2. 正文 `增长率为 0。`，figures `{value:1e-21, script:'0.000000000000000000001'}` → checkArithmetic ok、crossCheck verified、verify_deliverable ok 并签回执。
3. 换成 1e-7 时 false。

## 修复方案（候选，未选定）

- 方案 A：toLocaleString 结果与 value 相对误差 >1e-9 就不加入该变体（与 BUG-704 同尺）（代价：极小值合法写法需另行定点生成）。
- 方案 B：数值 token 解析后相对容差比较，不再生成 "0" 变体（代价：同 V4 结构修法）。

## 修好定义

- 值域：`1e-21` / `1e-22` 不得被正文独立 `0` 或 `0.0` 证明；`1e-7` 对 `0` 仍 false；`0` 对 `0` 仍 true；`1e-21` 的精确科学计数写法 `1e-21` 仍 true（合法表示不能误拒）。见 `it('BUG-799: tiny non-zero values never match a printed zero after toLocaleString rounding')`。
- 表示：`0` / `0.0` / `0 万` 等零形写法都不得证明非零极小值；`toLocaleString` 舍入后与真值相对误差 >1e-9 的格式化结果不再进入变体集合。见同一条 it 的 `0.0` / `0 万` 断言。
- 时序：不适用 — 纯函数，无状态。
- 相反证据：`tests/core/verify-gates.spec.ts` BUG-189（`0 亿`/`0 万` 只证明真正的 0；42/37.5/0.001 不得借零单位变体通过）、`tests/core/verify-gates.spec.ts` 的 `documentPrintsNumber('0', 1e-7) === false` 必须继续绿。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/core/verify/verification-trust.ts` 新增 `localizedNumber` / `formattedTextMatchesValue` — `toLocaleString` 结果解析回数值后须与真值相对误差 ≤1e-9 才进入变体（`1e-21` 的 `"0"` 被丢弃，`1e-7` 的 `"0.0000001"` 保留）；单位 rounding 候选同样走此判定。
- 回归：`tests/core/round4-r4-verify-numbers.spec.ts` 的 `it('BUG-799: tiny non-zero values never match a printed zero after toLocaleString rounding')`。修前：`documentPrintsNumber('增长率为 0。', 1e-21) === true` 红 → 修后 false 绿；全 4 新文件修前 15/15 红、修后 15/15 绿。相邻 suite：`tests/core` 51 文件 348 passed。
