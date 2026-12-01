---
status: 已修
severity: P2
opened: 2026-12-01
---

# BUG-119：gate 14 去掉尾斜杠即可绕过——`docs/` 照样能回链探索层

> 严重级别：P2（门禁有效性）｜发现：2026-12-01（自主审计 + 实测）｜状态：已修（排查中 → 修复就绪 → 修复落地；授权：user 2026-12-01「把所有的bug都要修好」｜审查：agent — 探针 + 单测 + 全门禁 ｜ 去向：none）

gate 14 的存在理由只有一条：`docs/` 不得回链探索层 `_backlog/`。它的判据是目标串里包含 `_backlog/`——少一个尾斜杠就不匹配，而 gate 13 又只问目标是否存在，目录真实存在所以不报断链。两道门加起来仍然放过。

## 现象与现场证据

在 `docs/` 下新建一个文件，正文写：

```markdown
[a](../_backlog)
```

`node checks/verify/run.mjs --fast` 输出 `ok gate 14`（同一次运行里 gate 13 也没报断链）。

## 根因（读码确认）

[`checks/gates/docs-collab.mjs:62`](../../checks/gates/docs-collab.mjs#L62)：

```js
if (target.includes('_backlog/')) {
```

判据是子串包含而不是"解析后的路径落在 `_backlog/` 子树内"。指向目录本身的链接（无尾斜杠）不含该子串，直接穿透。

## 复现

1. 在 `docs/` 任一 markdown 里加一行 `[a](../_backlog)`；
2. `node checks/verify/run.mjs --fast` → `ok gate 14`；
3. 把同一行改成 `[a](../_backlog/)` 再跑 → gate 14 变红（证明差别只在斜杠）。

## 修复方案（候选，未选定）

把判据从"子串包含"改成"解析后路径归一化，落点目录属于 `_backlog/`"：对每个相对链接做 `path.resolve(dirname(file), target)`，再判断是否以 `<repo>/_backlog/` 为前缀（目录本身亦算命中）。这与 [BUG-123](BUG-123-gate-sampling-layer-has-no-negative-controls.md) 同属"判据看字面不看解析"的一类。

## 修好定义

- `pnpm probe:gates` 中对应探针由 `expect: 'miss'` 升为 `'catch'`，且整表符合预期；
- `tests/checks/v2-gates.test.mjs` 内新用例通过；
- `pnpm verify` 全绿。

## 修复结论

已达成上面三条，证据见同次提交的探针表与单测输出。
