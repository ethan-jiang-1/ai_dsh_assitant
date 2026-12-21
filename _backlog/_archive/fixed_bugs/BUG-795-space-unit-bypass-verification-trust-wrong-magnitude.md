---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-795：空格 + 中文单位绕过单位量级守卫：verify_deliverable 给万倍错位数字签发 host-recomputed 回执

> 严重级别：P1（正文写「总营收 1,500 万」（15,000,000），figures 声明 1500 仍被 crossCheck 判为「正文印着」，verify_deliverable 返回 ok 并写入 1/1 回执——宿主「机械复算」信任被击穿）｜发现：2026-12-21（Round-4 对抗审计）｜状态：已修 ｜ 审查：agent — tests/core/round4-r4-*.spec.ts + tests/host/round4-r4-verify-receipts.spec.ts 15/15 绿（修前 15 红） ｜ 去向：none

## 抓法

合同定向 + 差分：`numberVariants` 明确把带空格的 `1,500 万` 当合法印刷（`verification-trust.ts:61-64`），但普通数字变体的后缀前瞻只挡紧贴单位。直调 `documentPrintsNumber` / `crossCheckDeclaredNumbers` / `assessSeatVerification`，并用真实 harness 跑 verify_deliverable。

```
pnpm exec tsx runtime/tmp/scratch/round4/verify/probe4.ts
pnpm exec tsx runtime/tmp/scratch/round4/verify/probe5.ts
```

## 现象与现场证据

```
"总营收 1,500 万" 1500 => true
"总营收 1,500 万" 15000000 => true
"净利润 500 万元" 500 => true
"估值 50 M 元" 50 => true
"测算值 12.5 e3" 12.5 => true
crosscheck 1500 in "总营收 1,500 万": {"checked":1,"verified":["x"],"mismatches":[]}
assess: {...,"trust":"host-recomputed"}
```

probe5（真实 harness，正文 `总营收 1,500 万元。`、figures `{value:1500,script:'1000+500'}`）：`ok:true, issues:[]`，回执 `header:"1/1 算术核验通过", rows:[{value:"1,500",ok:true}]`。

- `verification-trust.ts:103-111` 的后缀前瞻没有 `\s*`；`:120-135` 的 crossCheck 用它。
- 对照：无空格时 `documentPrintsNumber('利润 1234万元', 1234) === false`（既有测试 verify-gates.spec.ts:400）；`tests/core/verify-gates.spec.ts:277-278` 又接受 `7.5 万` 为合法印刷 → 同一条代码自相矛盾。
- `host/verify-tool.ts:390-400` 把 crossCheck 写进 issues；`:1184-1199` 的 issues 为空即签回执。

## 根因（读码确认）

- 普通变体的后缀守卫只认「数字紧贴单位」；空格（以及 `50 M`、`12.5 e3`）让前瞻整体失效。合同要求中文万/亿变体在相对 1e-9 容差内，本值差 10,000 倍。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round4/verify/probe4.ts` → 前两行 `1500 => true`。
2. probe5：正文 `总营收 1,500 万元`，figures value 1500 script `1000+500` → `ok:true`，随后读到 `1/1 算术核验通过` 回执。
3. 把正文的 `1,500 万` 改成 `1,500万` → crossCheck 报 `does not appear in the document body`。

## 修复方案（候选，未选定）

- 方案 A：两处后缀前瞻在单位/SI/科学计数前加 `\s*`（代价：需补带空格单位正反回归）。
- 方案 B：把「数字 + 可选空格 + 单位」做成词法 token，数值化后比较（代价：大改，但一次收敛 BUG-370/704 这类补丁）。

## 修好定义

- 值域：量级守卫对所有有限值（0 / 正数 / 负数）都按同一相对容差判定：正文 `总营收 1,500 万`（15,000,000）不得证明 `1500`，但必须证明 `15000000`；`净利润 500 万元` 同理。非有限值维持 false。见 `it('BUG-795: a space before a Chinese unit, SI suffix or scientific exponent no longer lets a smaller value match')`。
- 表示：同一语义的紧贴 / 半角空格 / 全角空格 / 千分位 / 带 `元` 后缀，以及 `50 M` / `12.5 e3` 这类带空格 SI / 科学计数法，判定必须一致；`7.5 万` 仍证明 75000 而不再证明 7.5。见 `it('BUG-795 matrix: every spacing and grouping spelling of one magnitude gets the same verdict')`。
- 时序：不适用 — `documentPrintsNumber` / `crossCheckDeclaredNumbers` 是纯函数、无状态、无 I/O；回执签发侧的时序由 `it('BUG-795: verify_deliverable refuses a spaced 万 magnitude mismatch and signs no receipt')` 在真实 harness 上覆盖（拒绝且不写回执）。
- 相反证据：`tests/core/verify-gates.spec.ts` 的 BUG-136/189/370 断言（`7.5万`/`7.5 万`/`1.2亿` 真、`1,234.00 元` 真、`重量 100kg，净利润 500 元` 真、`增幅 5 个百分点` 真、`1 亿` 对 100000049 假）与 `tests/core/round1-s4-verify.spec.ts` BUG-704、`tests/fixtures/adversarial-input-corpus.ts` 的 PRINTED_NUMBER_CASES、`tests/core/helpers/executive-corpus.ts` 的 HOSTILE_NUMBER_MISMATCH_CASES 必须继续绿（逐条按合同裁决：不放松）。**已按合同改写的旧断言（bug 写成期望）**：`verify-gates.spec.ts:233/248` 的 `1,300 万` 对 1300、`:308/:415` 的 `-500 万元` 对 -500 是同一个空格+万量级漏洞，改为 13,000,000 / -5,000,000；`tests/host/cabinet-routes.spec.ts` 的 `1,300 万` fixture 同改为 13,000,000（`verify.json` figures 与期望行）。
- 矩阵行：量级 × 拼写（紧贴 / 空格 / 千分位 / 中文单位 / SI / 科学计数法）× 声明方向（小于 / 等于真实值）→ 同一语义不同拼写必须同判定，由上面两条 it 与 host 回执 it 覆盖。

## 修复落地（2026-12-21）

- 变更：`packages/dsh-smart-assistant/src/core/verify/verification-trust.ts` — 单位 / SI / 科学计数后缀前瞻加横向空白 `gap`（`1,500 万`、`50 M`、`12.5 e3` 不再让较小值匹配），单位前横向空白归一成一个空格；`tests/core/verify-gates.spec.ts` 与 `tests/host/cabinet-routes.spec.ts` 里把 `1,300 万` 当 1300、`-500 万元` 当 -500 的旧断言按合同改为 13,000,000 / -5,000,000。
- 回归：`tests/core/round4-r4-verify-numbers.spec.ts` 的 `it('BUG-795: a space before a Chinese unit, SI suffix or scientific exponent no longer lets a smaller value match')`、`it('BUG-795 matrix: every spacing and grouping spelling of one magnitude gets the same verdict')`，`tests/host/round4-r4-verify-receipts.spec.ts` 的 `it('BUG-795: verify_deliverable refuses a spaced 万 magnitude mismatch and signs no receipt')`。修前：4 个新文件 `15 executed / 15 failed`（本卡 3 条红：`1500 => true`、`verified` 空、`ok:true`）→ 修后 `15 passed`；相邻 suite：`tests/core` 51 文件 348 passed、`tests/host/cabinet-routes.spec.ts` 23 passed、`host-fs-gateway` / `round1-s4-verify-receipt` / `verify-deliverable-diagnostics` 等 5 文件 31 passed。
