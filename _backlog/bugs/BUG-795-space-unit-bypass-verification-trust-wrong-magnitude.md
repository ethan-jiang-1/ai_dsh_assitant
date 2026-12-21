---
status: 排查中
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-795：空格 + 中文单位绕过单位量级守卫：verify_deliverable 给万倍错位数字签发 host-recomputed 回执

> 严重级别：P1（正文写「总营收 1,500 万」（15,000,000），figures 声明 1500 仍被 crossCheck 判为「正文印着」，verify_deliverable 返回 ok 并写入 1/1 回执——宿主「机械复算」信任被击穿）｜发现：2026-12-21（Round-4 对抗审计）｜状态：排查中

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
