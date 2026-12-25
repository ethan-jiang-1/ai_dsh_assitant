---
status: 已修
severity: P1
opened: 2026-12-25
source: audit
classes: [M8, M9]
---

# BUG-1021：任意工具参数里的 deliverable 路径都被当「产出归属」证据，读一下别事项的交付包就错归给自己

> 严重级别：P1（`collectDeliverableDirs` 递归收集任意工具参数的所有字符串，`roster-bridge` 对每个 `tool/call` 都无条件调用；子席只是 `read` 了别事项的交付目录，就被写进本派单的 `deliverableDir` / 本事项的 `deliverableDirs`）｜发现：2026-12-25（Round-8 对抗审计 · r8-verify-roster）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
构造一个别的交付目录（含文件），用 `read` / `verify_deliverable.workspace` / `figures[].script` 的参数形状调纯核 `collectDeliverableDirs`，看它是否把该目录当成本次调用的交付归属；再对读调用链确认每个 `tool/call` 都走同一入口。

## 现象与现场证据
- `pnpm exec tsx runtime/tmp/scratch/round8/r8-verify-roster/probe-deliverable.mts` 输出：

  ```
  collect from read args: [ 'deliverables/2026-01-01-other' ]
  collect from verify workspace arg: [ 'deliverables/2026-01-01-other' ]
  collect from verify script arg: [ 'deliverables/2026-01-01-other' ]
  ```

  探针先建 `desk/deliverables/2026-01-01-other/README.md`，然后：

  ```ts
  collectDeliverableDirs({ file_path: 'deliverables/2026-01-01-other/README.md' }, desk)
  collectDeliverableDirs({ file_path: 'x.md', workspace: 'deliverables/2026-01-01-other' }, desk)
  collectDeliverableDirs({ figures: [{ label: 'x', value: 1, script: 'deliverables/2026-01-01-other/README.md' }] }, desk)
  ```

- 调用链（读码）：`host/roster-bridge.ts:234-236` 对每个 `tool/call` 无条件 `noteDeliverableArgs(sid, callData.arguments)`（不看 `callData.name`）→ `host/matter-coordinator.ts:338-360` 收集后 `stampDeliverableDirs` → `host/dispatch-coordinator.ts:277-292` 在 `existing.deliverableDir === undefined` 时直接写入 `deliverableDir`；`matter-coordinator.ts:279-281` 的 tier-1b `sessionObservedOwners` 也会把该路径当直接归属。

## 根因（读码确认）
`collectDeliverableDirs`（`packages/dsh-smart-assistant/src/core/roster/deliverable-contract.ts:202-236`）的 JSDoc 声称只收 `present` / `write` / `verify_deliverable` 的路径，但实现只按「字符串整值能否归一化成 `deliverables/<slug>`」过滤，没有「哪个字段/哪个工具才代表产出」的白名单。调用方把所有工具的参数原样丢进来，`read` / `glob` / `grep` / `edit` 的路径甚至正文都可能被收。归属门 `ownedDeliverableDirs` 只拒绝不存在的/预日期的/他事已声明的目录，不识别「只是读了一下」。

## 复现
1. 建两个事项 A、B，B 已有 `desk/deliverables/2026-01-01-b/README.md`。
2. 在 A 的派单子会话里调 `read({ file_path: 'deliverables/2026-01-01-b/README.md' })`。
3. `collectDeliverableDirs` 返回 `['deliverables/2026-01-01-b']`（探针已复现）；随后 `noteDeliverableArgs` → `stampDeliverableDirs` → `dispatch.deliverableDir = 'deliverables/2026-01-01-b'`，A 的 `matter.deliverableDirs` 候选也带上该目录。
4. 端到端可在 host 测试里对 A 会话发一条 `tool/call` read 事件，然后断言 B 的目录出现在 A 的 dispatch/matter 归属里。

## 修复方案（候选，未选定）
- 方案 A（推荐）：把「路径字段」做成显式数据：`collectDeliverableDirs(value, desk, { onlyKeys: ['file_path','files','paths','deliverable_dir', ...] })`；`roster-bridge` 按 `callData.name` 只对 `present` / `write` / `verify_deliverable` 等产出型工具调用，并对 `deliverables/presented` 事件只读 `files`。代价：中，需列全工具名与字段（可复用 `ifc/paths.ts` 的 PATH 字段表）。
- 方案 B：只把「写路径」算归属：从 tool/call 的 `file_path`（write/edit）与 `present` 的 `files` 收集，忽略 `read`/`glob`/`grep` 与 `content`/`old_string`。代价：小，仍可能把 `verify_deliverable` 的 `workspace` 当归属。
- 方案 C：给归属加 provenance 标记（`source: 'write' | 'present' | 'read'`），tier-1b 只接受 write/present。代价：中，但保留读路径作诊断信息。

## 修好定义
- 值域：`read`/`glob`/`grep` 的路径、`verify_deliverable.workspace`、`figures[].script`、`content`/`old_string` 不再进入 deliverable 归属；`write`/`edit` 的 `file_path` 与 `present` 的 `files[].path` 仍进入；`dispatch.deliverableDir` 与 `matter.deliverableDirs` 不被读路径污染。`dispatch lifecycle invariants > does not attribute a deliverable from read paths or non-path tool fields` 覆盖。
- 表示：`collectDeliverableDirsForToolCall` 按 toolName 白名单只取指定字段；`noteDeliverableArgs` 必传 toolName；`presented` 事件按 present 解析。
- 时序：读操作不再被当作产出归属（先读后归属的错配消除）。
- 相反证据：旧 JSDoc 声称只收 present/write/verify_deliverable 路径，但实现收任意字符串；无测试要求 read 路径算归属。
- 升维：归属证据必须按「工具名 × 字段」显式数据，不能靠路径形状猜。
- L1重构：`deliverable-contract` 新增 `collectDeliverableDirsForToolCall` 白名单，`roster-bridge`/`matter-coordinator`/`dispatch-coordinator` 统一消费。
