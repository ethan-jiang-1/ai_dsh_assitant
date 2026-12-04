---
status: 排查中
severity: P2
opened: 2026-12-04
---

# BUG-365：Gate 15 `^可关闭：\s*是$` 正则不匹配 issue 卡真实行内状态行格式

> 严重级别：P2（门禁盲区）｜发现：2026-12-04（独立只读 `semantic-drift-audit` 审计）｜状态：排查中

## 现象与现场证据

1. 活跃 issue 卡的真实模板（[`_backlog/issues/README.md`](../issues/README.md#L28) 第 28、49 行）将 `可关闭：否 / 是` 写在顶部 blockquote 状态行内部：`> 立卡：YYYY-MM-DD ｜ 状态：待落地 ｜ 毕业：做现在 ｜ 去向：implemented ｜ 可关闭：否`。
2. 但 Gate 15 的未竟切片拦停检查（[`checks/gates/docs-collab.mjs`](../../checks/gates/docs-collab.mjs#L131) 第 131 行）写成行首锚定正则 `/^可关闭：\s*是$/m`，无法命中真实的 blockquote 行内 `｜ 可关闭：是`；且当 `## 切片台账` 已无未竟项但一张活跃卡仍错写 `可关闭：是` 留在 `_backlog/issues/` 时也不会被拦截。

## 根因（读码确认）

`checks/gates/docs-collab.mjs` 第 131 行的 `closing` 判定只测试了独立行 `^可关闭：\s*是$`（与单测夹具 `v2-gates.test.mjs:744` 的独立行写法一致），未对齐 `_backlog/issues/README.md` 的真实状态行语法 `^>[^\n]*可关闭：\s*是`。

## 复现

1. 在 `_backlog/issues/` 任意活跃卡顶部 blockquote 行写入 `> 立卡：2026-12-04 ｜ 状态：待落地 ｜ 可关闭：是`，并保留一行状态为 `待推进` 的切片台账；
2. 运行 `node checks/verify/run.mjs --fast`；
3. 观察 Gate 15 仍报告 `ok` 而未拦截。

## 修复方案（候选，未选定）

- **方案 A**：在 `checks/gates/docs-collab.mjs` 同时识别 blockquote 状态行 `^>[^\n]*可关闭：\s*是`（排除正文 `## 关闭条件` 中的引用 prose），并在活跃卡声明 `可关闭：是` 时直接报红（无论切片台账是否留有未竟项），同步更新 `tests/checks/v2-gates.test.mjs` 夹具使用真实模板行。代价：需核对全部活跃卡确保无误报。
- **方案 B**：仅将 `closing` 扩展为兼容 `^>[^\n]*可关闭：\s*是`，保留只拦截未竟切片的语义。代价：仍不拦截「台账已全绿却忘迁走活跃卡」的滞留。
