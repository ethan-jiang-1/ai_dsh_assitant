---
status: 已修
severity: P2
opened: 2026-12-01
---

# BUG-118：11 个 gate 文件都没有入口守卫，直接执行静默 exit 0——假绿陷阱

> 严重级别：P2（可解释性与信任级）｜发现：2026-12-01（自主审计，agent 本人踩中并误报过一次"闸门通过"）｜状态：已修（授权：user 2026-12-01「把所有的bug都要修好」｜审查：agent — vitest + 全门禁 ｜ 去向：none）

`checks/gates/` 下每个文件都是纯库模块，没有 `import.meta.url` 入口判断。直接 `node checks/gates/<name>.mjs` 什么都不检查、退出码 0。而 `docs/policy.md` 的门禁表逐条把这些文件列为"实现"，任何人想单独验证某道门，最自然的动作就是直接执行它——拿到的是沉默的绿。

## 现象与现场证据

1. 逐个检查 `checks/gates/*.mjs` 的 `import.meta.url` / `process.argv`：**11/11 全部 library-only**，无一可独立执行；真入口只有 [`checks/verify/run.mjs`](../../checks/verify/run.mjs)（有 `process.argv` 与 `--fast`）。
2. 实测 `node checks/gates/notes.mjs` → 无输出，`$?=0`。我据此在当轮对话里报过一次"gate passed"，**那次实际什么都没验**。
3. 用真入口做同一个负例才现出原形：造一张 `Status: bogus` 且缺 `## Alternatives considered` 的 note，`node checks/verify/run.mjs --fast` 立刻 `FAIL gate 16` 并逐条指出行 3 语法不符与缺节。
4. [`docs/policy.md`](../../docs/policy.md) 的 16 行门禁表以 `checks/gates/*.mjs` 作"实现"列逐条指向这些文件，未标注"仅库模块"。

## 根因（读码确认）

[`checks/gates/notes.mjs`](../../checks/gates/notes.mjs) 等 11 个文件只导出纯函数（如 `notesProblems`），文件底部没有

```js
if (import.meta.url === pathToFileURL(process.argv[1]).href) { process.exit(run() ? 1 : 0) }
```

这类守卫。Node 执行一个只含导出与函数声明的模块时以 0 退出，与"检查通过"不可区分。

## 复现

1. `node checks/gates/notes.mjs; echo $?` → 无输出、`0`。
2. 在 `notes/implemented/` 放一张格式违规的 note，再跑同一条命令 → 仍无输出、`0`。
3. 换真入口 `node checks/verify/run.mjs --fast` → `FAIL gate 16`，退出码 1。

## 修复方案（候选，未选定）

1. 每个 gate 加入口守卫（给正确行为）；
2. 或在 `docs/policy.md` 实现列旁标明"仅库模块，入口 `pnpm verify`"（给正确预期）；
3. 或两者都做。

选 1 需同时保证守卫不是空壳（否则又是另一种静默）；选 2 零代码风险但依赖读者看表。

## 修好定义

- `node checks/gates/<任意>.mjs` 退出码为 2 并打印真实入口；
- `tests/checks/gate-sampling.test.mjs` 遍历 `checks/gates/*.mjs` 断言该行为；
- `pnpm verify` 全绿。

## 修复结论

`checks/gates/shared.mjs` 新增 `guardDirectExecution(import.meta.url)`：当模块就是进程入口时打印指引并 `process.exit(2)`。
11 个 gate 模块全部压上守卫。实测 `node checks/gates/notes.mjs` → 退出码 2。
选 2 而不是 0：静默的成功码正是本卡的问题本身。
