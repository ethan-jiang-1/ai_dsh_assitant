---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-311：`checks/gates/shared.mjs` `stripCodeComments` 把 `.sh` `/*` 通配符与 JS 正则引号误作注释/字符串，致 Gate 1/2/7b/9/10 局部失明

> 状态：已修（归档）｜审查：agent — `pnpm check`（367/367 测试 + 17 门禁） + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

> 严重级别：P1（门禁公共去注释扫描器将 shell 路径 `/*` 识别为 JS 块注释起点吞掉文件余下全部代码，且无 JS 正则字面量状态）｜发现：2026-12-04（源码深度审计（`checks/gates/shared.mjs`、`checks/verify/run.mjs`））｜状态：排查中

## 现象与现场证据

1. [checks/verify/run.mjs](../../../checks/verify/run.mjs#L217) 把 `.sh` 与 `.py` 文件传给 Gate 10，[shared.mjs](../../../checks/gates/shared.mjs#L98-L119) 用同一套 JS 状态机扫描 `/*` 与 `//`：任何 shell 中出现的 `for f in /*`（或 `rm -rf /dir/*` 后无闭合 `*/`）会令状态卡在 `state = 'block'` 吞净余下所有行，完全躲过 `/tmp/` 与 `os.tmpdir()` 检查。
2. 第 103–105 行缺 JS 正则状态，正则内单引号 `/[^']/` 会把后续真实代码吃进伪字符串内。

## 根因（读码确认）

- 跨语言共用单一幼稚 JS 词法器且缺少正则边界识别。

## 复现

1. 在 `tools/dev/` 临时写 `.sh` 含 `ls /* >/dev/null` 与 `cp x /tmp/leak`，跑 `pnpm verify:fast`：Gate 10 报 `ok`。
2. 在 TS 文件含 `/[^']/` 后写入禁模式字样：被误当字符串跳过检测。

## 修复方案（候选，未选定）

- **方案 A**：为 `stripCodeComments` 按扩展名分派 `.sh`/`.py` 只剥 `#` 行注释规则（绝不把 `/*` 当块注释），并在 `.js`/`.ts` 补齐基于前导 token 的正字面量跳过。
- **方案 B**：Gate 10 等禁止模式在无注释剥离模式下亦保留明确防绕过负控，或仅对 `#` 开头的 shell 行过滤（代价：改动范围小且无回归风险）。

## 修好定义

- 按 Slice 1 根因修复基础设施、测试跑器、Eval、门禁、探针或发包链路，补齐互补反例并经 checks 门禁套验证通过。

## 验收证据

- 收口归档卡片：[261204-bugs-242-364-systemic-remediation.md](../settled_issues/261204-bugs-242-364-systemic-remediation.md)（Slice 1）
- 关联验证套件：[tests/checks/](../../../tests/checks/README.md) · [checks/gates/](../../../checks/gates/shared.mjs) · [checks/test/run.mjs](../../../checks/test/run.mjs) · [checks/eval/](../../../checks/eval/lib/harness-adapter.mjs)
- 验证结果：`pnpm test:checks` + `pnpm probe:gates` + `pnpm pack-parity` + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke`；全仓 `pnpm check`（367/367 测试 + 17 门禁）全绿。
