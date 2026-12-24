---
status: 排查中
severity: P1
opened: 2026-12-25
source: contract
classes: [M5, M10]
---

# BUG-1042：`edit` 的 MEMORY.md 200 行/25KB 守卫不归一化 CRLF——多行 `old_string` 匹配失败即放行超限写入

> 严重级别：P1（`memory-guard.ts` 明文契约是「200-line / 25 KB growth guard covering BOTH write AND edit」；CRLF 文件 + DSH read 看到的 LF `old_string` 使守卫 `indexOf` 找不到→视作零变化放行，真实 edit 归一化后匹配成功写入 259 行/2971 字节）｜发现：2026-12-25（Round-8 对抗审计 · r8-brain-knowledge）｜状态：排查中

## 抓法
在临时目录写 11 行 `\r\n` 换行的 `MEMORY.md`，构造 DSH read 后的 LF 多行 `old_string` 与 250 行 `new_string`，直接调 `checkMemoryToolMutationSync(file,'edit',args)`；再按 DSH 的归一化语义模拟真实 edit 结果，量行数；用同名 LF 文件作对照。

## 现象与现场证据
`pnpm exec tsx runtime/tmp/scratch/round8/r8-brain-knowledge/probe-memory-guard-crlf.ts` 输出：

```
verdict on CRLF file: undefined
current lines/bytes: { lines: 11, bytes: 110 }
what the real edit would write (lines/bytes): { lines: 259, bytes: 2971 }
verdict on LF control: [拒绝原因] .../MEMORY....
```

（CRLF 文件返回 `undefined` = 放行；LF 对照返回拒绝串。）

## 根因（读码确认）
`core/brain/memory-guard.ts:77-91` 的 `simulateEditReplacement` 对 `old_string`/`new_string` 与原始 `current` 做 `indexOf`/`split` 时不做 `\r\n→\n` 归一化；`current` 来自 `readFileSync(...,'utf8')`（保留 CR）。DSH `edit` 在匹配前会 `normalize = text.replaceAll('\r\n','\n')`（`vendor/dsh/packages/util/file-operations/src/index.ts:304`）再匹配，因此同一 old_string 在守卫里找不到、在真实执行器里找得到。找不到时 `simulated=current`，`checkMemoryCap(current,current)` 走「净收缩」捷径 `return undefined`。`:121-124` 是 edit 模拟分支。

## 复现
1. 写 `<tmp>/MEMORY.md` = `# MEMORY\r\n- item 0\r\n…`（11 行，110 字节）。
2. `checkMemoryToolMutationSync(file,'edit',{old_string:'# MEMORY\n- item 0\n- item 1', new_string:'# MEMORY\n'+250 行})` → `undefined`。
3. 以 LF 同名文件重跑 → 返回 `[拒绝原因] …超过 200 行…`（对照成立）。
4. 真实 edit：`normalize(current).indexOf(old_string) !== -1`，写入结果 259 行。

## 修复方案（候选，未选定）
- 方案 A（推荐）：`checkMemoryToolMutationSync` 在模拟前把 `current` 与 `args.old_string/new_string` 统一 `replaceAll('\r\n','\n')`（与 DSH 同源归一化）再比较。代价：极小、纯 core 单测可补 CRLF 用例。
- 方案 B：复用/抽取 DSH 的 `normalize` 语义为单一 helper（`normalizeNewlines`），让 `measureMemory`/`simulateEditReplacement` 共用。代价：小；只在 core 自建同名 helper，不改 vendor。
- 方案 C：直接禁止编辑 CRLF MEMORY.md（先回写 LF 再编辑）。代价：中，改变 UX 且可能误伤。
