---
status: 已修
severity: P2
opened: 2026-12-25
source: audit
classes: [M5, M10]
---

# BUG-1051：`readDeliverableFile` 的 262,144 字符截断按 UTF-16 码元切，切出孤立高代理

> 严重级别：P2（返回内容以 lone high surrogate 结尾，JSON 序列化为 `\ud83d`，客户端渲染出现替换符/可能破坏下游 tokenizer；与 BUG-167/881/978 已立的代理对安全不变量相悖）｜发现：2026-12-25（Round-8 对抗审计 · r8-cross-layer-diff）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
在临时 workspace 的 `deliverables/2026-01-01-probe/report.md` 写 `'a'.repeat(262143) + '😀' + 'TAIL'`，调 `readDeliverableFile(ws, 'deliverables/2026-01-01-probe', 'report.md')`，看 `truncated` 与截断点码元。

## 现象与现场证据
```
truncated: true len: 262173
tail JSON: "aaaaaaaaaaaaa\ud83d\n\n[truncated at 262144 chars]"
last code unit before marker: d83d
has lone high surrogate at 262143: true
```

## 根因（读码确认）
`core/verify/reader.ts:50-52` 的 `truncateText` 返回 `{ content: `${text.slice(0, MAX_READ_CHARS)}\n\n[truncated at ...]`, truncated: true }`——`slice` 落在 `0xD800–0xDBFF` 区间时未回退 1 码元。调用点 `:146`。BUG-978 的 `snapshot.ts` 同型点已修（回退 1 码元）、BUG-881 的记忆字段同型点已修，但 reader 的这个截断点仍在。

## 复现
运行 `pnpm exec tsx runtime/tmp/scratch/round8/r8-cross-layer-diff/probe-more.ts`（它构造 workspace 并打印 `has lone high surrogate at 262143: true`）。

## 修复方案（候选，未选定）
- 方案 A（推荐）：与 BUG-978 相同的最小修复——`let end = MAX_READ_CHARS; if (high surrogate at end-1) end -= 1;`。代价：O(1)。
- 方案 B：抽 `sliceCodePoints` / `Intl.Segmenter` 工具，`snapshot.ts`、`reader.ts`、记忆字段共用；同时避免切断 ZWJ 序列。代价：小重构。

## 修好定义
- 值域：`'a'.repeat(262143)+'😀'+'TAIL'` 截断后不在高代理处切开，末码元不是孤立高代理；`has lone high surrogate` 为 false。`tests/core/verify-reader-invariants.spec.ts` 的「backs off one code unit rather than returning a lone high surrogate ...」覆盖。
- 表示：`truncateText` 在 `MAX_READ_CHARS-1` 是高位代理时回退 1 码元。
- 时序：不适用（同步字符串截断）。
- 相反证据：BUG-978/881 只修 snapshot/记忆字段；reader 同型点未修；无测试要求切开代理对。
- 升维：UTF-16 码元截断只能按码点边界回退。
- L1重构：`truncateText` 统一代理对安全截断，reader 的 file/bundle 路径共享。
