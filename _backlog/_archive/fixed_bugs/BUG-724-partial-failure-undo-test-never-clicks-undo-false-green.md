---
status: 已修
severity: P1
opened: 2026-12-21
source: audit
---

# BUG-724：「partial failure only undoes succeeded items」测试从未点过 Undo，还把 0 次 reopen 写成期望 → 把 BUG-715 的缺陷固化

> 严重级别：P1（测试名承诺验证部分失败 Undo，实际既没触发 Undo 又断言 reopen 为 0；该假绿让 BUG-715 的 close 成功 + archive 失败路径完全无守卫）｜发现：2026-12-21（Round-2 第一轮对抗审计）｜状态：已修 ｜ 审查：agent — 新回归 34/34 绿（3 文件）· typecheck/lint 绿 ｜ 去向：none

## 抓法

读码审计（RE-51 Runner 元验证视角）：读 v0.5.0 新增的「supports reversible quick-archive, Ready batch archive with partial-failure Undo, …」测试，逐条对照它声称覆盖的 Undo 行为是否真的执行。

## 现象与现场证据

- `tests/client/action-board-and-native-ux.spec.ts:2375-2392`：
  - 注释 `// Batch archive Ready Matters with partial failure only undoes succeeded items`，随后只调用 `archiveReadyMattersBatch(...)` 并断言 `closedMatters`、`archivedSids`；**从未点击 Toast 的「Undo all」**（toast 的 onClick 未被调用）。
  - 该测试末尾还写 `expect(reopenedMatters).toHaveLength(0)` —— 0 次 reopen 也能通过，正好把「没有 Undo」写成期望。
  - 夹具只覆盖 `close-and-archive` 返回 500（closeMatter 失败）；没有 close 成功 + `archiveSession` 抛错的夹具（该路径见 BUG-715）。
- 对照测试标题与 `docs/contracts/product.md` P1 的「部分失败安全的 `撤销全部`」承诺：标题声称的能力没有一条断言。

## 根因（读码确认）

- 测试以「调用 helper 的返回值/请求列表」代替「用户点 Undo 后的世界状态」；没有从 toast 的 action 里触发恢复并断言 reopen 的 matter 集合。
- `reopenedMatters` 数组是空期望，0 次撤销即通过。

## 复现

1. 读 `tests/client/action-board-and-native-ux.spec.ts:2375-2392`：搜索 `Undo all` / `onClick` / `reopenedMatters`——没有一次 Undo 点击。
2. 运行该文件：`pnpm exec tsx checks/test/run.ts tests/client/action-board-and-native-ux.spec.ts` → 29 passed。
3. 对照：把 `archiveReadyMattersBatch` 的 Undo action 回调删掉，该测试仍全绿。

## 修复方案（候选，未选定）

- 方案 A：从渲染出的 Toast action 里触发「Undo all」，断言只 reopen succeeded 的 matter 且失败项有可恢复路径；补 close 成功 + archiveSession 抛错的夹具（代价：需挂 toast overlay 组件）。
- 方案 B：给 `archiveReadyMattersBatch` 返回可测试的 undo 回调对象（而非只靠 Toast 闭包），直接调用并断言（代价：改 helper 签名）。
- 方案 C：在现有测试里删除 `expect(reopenedMatters).toHaveLength(0)` 并把 Undo 的 onClick 抓出来执行（代价：同上，需 toast 可访问）。

## 修好定义

- 值域：partial failure 段必须真正点击「Undo all」并断言 reopen 集合（`tests/client/action-board-and-native-ux.spec.ts` 的 `it('supports reversible quick-archive…')`）。
- 表示：不适用。
- 时序：点击 Undo all 后 `reopenedMatters` 精确等于 `['mtr-done-1']`（失败项不 reopen）；删掉 `reopenedMatters` 为 0 的假绿断言。
- 相反证据：BUG-715 新增 close 成功 + archiveSession 失败夹具（`round2-r5-archive-undo.spec.ts`）。

## 修复落地（2026-12-21）

- 变更：`tests/client/action-board-and-native-ux.spec.ts` 的 partial-failure 段改为真点「Undo all」并断言 `reopenedMatters` 精确等于 `['mtr-done-1']`；删掉 reopen 为 0 的假绿断言，并在批前 clearCabinetToast 让 native mock 的队首可点。
- 回归：`tests/client/action-board-and-native-ux.spec.ts` → `it('supports reversible quick-archive, Ready batch archive with partial-failure Undo, Topic archive/shortcut, and unified Archived vault')`。
