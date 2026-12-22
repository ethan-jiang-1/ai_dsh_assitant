---
status: 已修
severity: P2
opened: 2026-12-22
source: gate
---

# BUG-864：`deprecatedSuppressionProblems` 只认 `oxlint-disable-next-line`：文件级 `// oxlint-disable typescript/no-deprecated` 绕过棘轮

> 严重级别：P2（文件级 oxlint 禁用被 oxlint 真正生效，但棘轮指纹为空 → 新增弃用调用零记账、零报红）｜发现：2026-12-22（Round-5 门禁元验证）｜状态：已修 ｜ 审查：agent — tests/checks/round5-s5-gate-meta.test.ts 20/20 绿（审计探针红），fresh-context 对抗复核 PASS ｜ 去向：none

## 抓法

Round-5 门禁元验证：造一个含文件级 `// oxlint-disable typescript/no-deprecated` + 新增弃用调用的文件，跑 `deprecatedSuppressionProblems` 与真 oxlint 对照（next-line 抑制作对照）。

```
node --import tsx/esm runtime/tmp/scratch/round5/gates/probe-deprecated-file-disable.ts
node_modules/.bin/oxlint --config runtime/tmp/scratch/round5/gates/oxlint-min.json --no-ignore runtime/tmp/scratch/round5/gates/oxlint-file-disable.ts
```

## 现象与现场证据

```
deprecatedSuppressionFingerprints = []
deprecatedSuppressionProblems(baseline={}) = []
next-line control = ["…:2: new suppressed deprecated call (99b90d865344…) — the pinned upstream prohibits new calls to @deprecated APIs; …"]
oxlint file-level disable → exit 0（规则被压掉）
oxlint baseline control → exit 1: error typescript(no-explicit-any) …
```

- 源码：`checks/gates/architecture-boundary.ts:1012` `DEPRECATED_SUPPRESSION_RE = /oxlint-disable-next-line\s+typescript\/no-deprecated\b/u`，`:1039-1058` 只枚举这一种拼写；文件级 `// oxlint-disable <rule>` 未被扫到。
- 合同：`docs/policy.md:10` Gate 02「`deprecatedSuppressionProblems`（…棘轮：上游对弃用 reader 只许存量可留、新增禁止，每处抑制按被抑制调用的指纹记账，新增即红…）」；源码注释 `:1061-1067` 称「a sixteenth copy turns red」。

## 根因（读码确认）

棘轮只枚举 next-line 指令；oxlint 还支持文件级 `oxlint-disable`，被抑制的新增弃用调用不会进入 baseline 指纹。

## 复现

1. 在 host 源文件顶部放 `// oxlint-disable typescript/no-deprecated`，下面新增一个弃用 reader 调用。
2. oxlint 干净（文件级指令生效）。
3. `deprecatedSuppressionProblems({ files:[该文件], baseline:{} })` 返回 `[]`，`deprecatedSuppressionFingerprints` 也为 `[]`。

## 修复方案（候选，未选定）

- 方案 A：指令扫描同时匹配文件级 `oxlint-disable\b` 对本规则，直接报 problem（不允许 baseline 豁免）。代价：不能豁免文件级，但现存为 0。
- 方案 B：枚举文件级指令所覆盖的每一行并逐条指纹，再棘轮化。代价：要写指令作用域解析（block comment、enable/disable 区间）。
- 方案 C：用 lint 配置/另一门禁禁止文件级形式。代价：`reportUnusedDisableDirectives` 只报未使用，不禁用。

## 修好定义

- 值域：文件级 `// oxlint-disable typescript/no-deprecated` → `deprecatedSuppressionProblems` 报 problem（无 baseline 豁免）。`it('BUG-864 值域: 文件级 oxlint-disable 报红')`
- 表示：next-line 抑制仍按 fingerprint baseline 记账（既有控制）。`it('BUG-864 表示: next-line 抑制仍按 baseline 记账')`
- 时序：baseline 为空时 next-line 新增抑制仍报「new suppressed deprecated call」。`it('BUG-864 时序: next-line 新增仍报新抑制调用')`
- 相反证据：`docs/policy.md:10` 棘轮合同；既有 next-line 用例保留。
