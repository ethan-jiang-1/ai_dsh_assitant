---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-995：无关 `tool/result` 在内存 `pendingInteractions` 无 `question:` 键时会误清 `matter.pendingQuestion = false`

> 严重级别：P1（重启后或基于草稿 `pendingItems` 存在的待拍板事项，只要任意工具（如 `read`/`grep`）返回即被提前清掉待拍板状态）｜发现：2026-12-23（Round-7 对抗审计 · Squad 4 · Host/Bridge）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（9f82a5fa）检出 5 项问题并已全部原地修绿（oxlint 零警告 + 5 文件 54/54）｜去向：none

## 抓法
RE-31 有状态事件序列静态追踪：`packages/dsh-smart-assistant/src/host/roster-bridge.ts:242-255` vs `matter-coordinator.ts:635`。

## 现象与现场证据
- `roster-bridge.ts:250-252`：
  `pendingSet?.delete('question:' + callId)`
  `const hasRemainingQuestion = pendingSet !== undefined && [...pendingSet].some(k => k.startsWith('question:'))`
  `if (!hasRemainingQuestion) this.matters.clearMatterPendingQuestion(sid)`
  `this.dispatches.maybeResumeRunningAfterInteraction(sid, 'answered')`（未判断该 `callId` 本身是否为提问调用）。

## 根因（读码确认）
未记录 `const wasQuestion = pendingSet?.delete(...) === true`，导致任何无关 `tool/result` 只要内存集合为空即执行 `clearMatterPendingQuestion(sid)` 并伪触发 `'answered'` 恢复。

## 复现
1. 在 `matters.json` 令某事项保持 `pendingQuestion: true`（例如重启后内存 `pendingInteractions` 已清空，或来源为草稿待决项）。
2. 该会话内任意普通工具 `read` / `grep` 完成发出 `tool/result`。
3. `matter.pendingQuestion` 被立即误清为 `false` 并触发 `maybeResumeRunningAfterInteraction(sid, 'answered')`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：用 `const wasQuestion = pendingSet?.delete(...) === true` 门控 `clearMatterPendingQuestion` 与 `maybeResumeRunningAfterInteraction`。（代价：两行精确修复，同时消除多余写盘。）
- 方案 B：清除前额外核对 `hasActiveProjectionQuestion`。（代价：跨重启更安全，多一次投影读取。）

## 修好定义
- 值域：无关 `tool/result` 在内存 `pendingInteractions` 不含对应 `question:<callId>` 时，绝不清掉 `matter.pendingQuestion` 或触发恢复（`tests/host/cabinet-host-and-roster.spec.ts` BUG-995）。
- 表示：仅当 `pendingSet?.delete("question:" + callId) === true` 且无剩余 `question:` 键时才清除待拍板标记。
- 时序：模拟重启后内存表为空时，普通工具结果不改变持久化 `pendingQuestion`。
- 相反证据：既有 `cabinet-host-and-roster.spec.ts` 全绿。
