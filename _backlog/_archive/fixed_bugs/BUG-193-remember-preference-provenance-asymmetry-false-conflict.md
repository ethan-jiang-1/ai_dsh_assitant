---
status: 已修
severity: P1
opened: 2026-12-03
---

# BUG-193：`findConflictingLine` 仅剥离旧行溯源后缀而未剥离新条目标记，导致相同内容的 `remember_preference` 重复调用误触发 `conflict_queued`

> 严重级别：P1（记忆工具幂等语义破坏 / 误冻结大量假冲突）｜发现：2026-12-03（Charter c3 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`brain-hooks.ts`](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts#L240-L303) 先把带 ` ｜ 原话：「...」` / ` ｜ 引申：...` 溯源尾巴的完整字符串拼进 `norm.bullet` 再交给 `findConflictingLine(currentText, norm.bullet)`；而 [`proposals.ts`](../../../packages/cabinet-core/src/brain/proposals.ts#L300-L311) 的 `findConflictingLine` 只对磁盘已有行调用 `stripProvenance`，却忘记对传入的 `norm.bullet` 调用 `stripProvenance`。于是带有溯源引用的相同偏好连续调用两次 `remember_preference` 时，第二次会必现 `conflict_queued` 假冲突。

## 现象与现场证据

2026-12-03 实跑 `runtime/tmp/explore-c3/repro-brain.ts` 与 `runtime/tmp/explore-c3/repro-host-tools.ts`：

```sh
npx tsx runtime/tmp/explore-c3/repro-brain.ts
npx tsx runtime/tmp/explore-c3/repro-host-tools.ts
```

实际输出：

```text
first call: [{"type":"text","text":"[remember_preference applied | USER.md] **差旅标准**：市内交通实报实销 ｜ 原话：「打车都报」"}]
second call (IDENTICAL!): [{"type":"text","text":"[remember_preference conflict_queued | USER.md] **差旅标准**：市内交通实报实销 ｜ 原话：「打车都报」 — An existing standing rule with the same label differs; frozen for your decision in the memory panel instead of overwriting it."}]
```

## 根因（读码确认）

[`proposals.ts`](../../../packages/cabinet-core/src/brain/proposals.ts#L300-L311) 的 `findConflictingLine` 对磁盘已有行执行 `stripProvenance(body)` 得到 `comparable`，却直接拿未剥离溯源后缀的 `norm.bullet` 作为比对目标，导致两边永久不相等（`"**差旅标准**：市内交通实报实销" !== "**差旅标准**：市内交通实报实销 ｜ 原话：「打车都报」"`）。

## 复现

1. 对任意干净会话调用 `remember_preference({ bullet: '**差旅标准**：市内交通实报实销', targetFile: 'USER.md', sourceQuote: '打车都报' })`（返回 `applied`）。
2. 以完全相同的参数再次调用 `remember_preference`。
3. 观察返回 `[remember_preference conflict_queued | USER.md]` 并向 `shared/conflicts.json` 写入一条内容与现行条目完全一致的假冲突。

## 修复方案（候选，未选定）

- **方案 A（在 `findConflictingLine` 内对输入 `norm.bullet` 同样执行 `stripProvenance`）**：
  - 将比较目标统一规范化为 `stripProvenance(norm.bullet)`，确保仅比较核心规则正文是否冲突。
  - **代价**：1 行改动，如果未来需要仅因 `sourceQuote` 变化而刷新溯源注记，不会走冲突弹窗而是按无冲突处理（`applyMemoryBullet` 已保证幂等）。
- **方案 B（在 `brain-hooks.ts` 传入未拼接溯源的核心 `bullet` + 保留方案 A 兜底）**：
  - **代价**：两处同步防呆，避免外部直调 `findConflictingLine` 踩坑。

## 修好定义

1. 重复写入同一规矩（含内联 `<!-- ... -->` 溯源尾缀）直接幂等跳过而非冻结假冲突；
2. 真实数值/关键词冲突仍准确检出并冻结。

## 验收证据

- [proposals.ts](../../../packages/cabinet-core/src/brain/proposals.ts): 对 `target` 同步应用 `stripProvenance` 进行归一化比较。
- [bug-158-proposals.spec.ts](../../../tests/core/bug-158-proposals.spec.ts) · [real-loop-replay-and-chaos.spec.ts](../../../tests/host/real-loop-replay-and-chaos.spec.ts): 新增 BUG-193 重复幂等与真冲突回归验证。
