---
status: 已修
severity: P1
opened: 2026-12-21
source: contract
---

# BUG-727：冷态（重启后未加载 agent）话题归档不触发记忆巩固

> 严重级别：P1（合同「Topics 归档时经原生 `workspace/session-archived` 异步触发记忆巩固」对持久化但未加载的会话完全失效：归档事件里 `ctx.agents.list().find` 找不到 live agent 直接 return）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：已修 ｜ 审查：agent — `tests/host/round2-r1-archive-ownership.spec.ts` 7/7 绿 · 相关 host/core suite 65/65 绿 ｜ 去向：none

## 抓法

合同定向探索：`consolidateArchivedTopic` 用 `this.ctx.agents.list().find(a => String(a.id) === sessionId)` 取 live agent；`sessionController.list` 会列 persisted/cold 会话（vendor `session-controller/src/list.ts:110-140`）。造一个归档后 dispose 的 cabinet-general/desk 话题，归档事件触发时 agent 不在 list → 巩固不执行。

## 现象与现场证据

- 读码 `src/host/matter-coordinator.ts:1094-1105`：`const live = this.ctx.agents.list().find(a => String(a.id) === sessionId); if (live === undefined || …) return`。
- 实跑 `runtime/tmp/scratch/round2/archive-host/probe8-cold-topic.ts`：
  ```
  live agents after dispose: [ 'sess-test-0001' ]
  sessionController.list includes disposed session? false
  persisted transcript still contains user text? true
  archived ids after cold archive: [ 'sess-topic-cold' ]
  prepareCall count after archiving cold session = 0
  ```
  → 持久化 transcript 仍在（有真实 `source.kind='user'` 消息），archive 成功，但 prepareCall 0 次。
- 对照：live 话题归档的现有测试 `tests/host/ifc-taint-hardening.spec.ts` 能触发 1 次 prepareCall；冷态无覆盖。

## 根因（读码确认）

- 新事件路径依赖 `ctx.agents.list()` 的 live agent；冷会话（重启后未 resume、disposed）不在其中。
- `consolidateSessionNow` 的签名需要 Agent 实例，无法直接消费 persisted transcript。

## 复现

1. `pnpm exec tsx runtime/tmp/scratch/round2/archive-host/probe8-cold-topic.ts`
2. 或最小化：createAgent（cabinet-general + desk）→ 追加一条 `source.kind='user'` 消息 → dispose → `workspaceRegistry.archiveSession(id, {stopActivity:true})` → 等 300ms → prepareCall 计数 0。

## 修复方案（候选，未选定）

- 方案 A：冷态经 `sessionQuery`/`sessionPersistence` 读 transcript，走同一 prompt/parse 管线（代价：需要 transcript 读取适配，新入口）。
- 方案 B：按需 `sessionController.resolveAgent` 唤醒（archive gate 已挡 step）再巩固（代价：可能触发额外加载成本）。
- 方案 C：合同写明「仅 live 话题归档触发巩固」，并在 UI 明示冷态不巩固（代价：功能缩水）。

## 修好定义

- 值域：live agent / cold persisted / 不存在 session / origin=subagent；cold 走 `sessionController.resolveAgent` 后按 primary-topic 门判定（`tests/host/round2-r1-archive-ownership.spec.ts` 的 `it('BUG-727 …')`）。
- 表示：不适用（同一 sessionId，无论是否已加载）。
- 时序：重启后（agent disposed）归档话题仍触发 1 次 prepareCall；live 路径不重复（与 BUG-729 的 seq 门共用）。
- 相反证据：现有 live 话题归档测试（`ifc-taint-hardening`）仍 1 次；不修改合同对「非空白人类对话」的门。

## 修复落地（2026-12-21）

- 变更：`matter-coordinator.ts` 的 `consolidateArchivedTopic` 在无 live agent 时走 `sessionController.resolveAgent`（真实 controller 会 resume 冷会话；归档门仍挡 model step）后按原 primary-topic 门巩固；harness 的 `resolveAgent` stub 补冷 resume 以镜像真实 controller。
- 回归：`tests/host/round2-r1-archive-ownership.spec.ts` → `it('BUG-727 cold archived topic still consolidates once')`（修前探针见本卡「抓法」的 pre-fix 输出）。
