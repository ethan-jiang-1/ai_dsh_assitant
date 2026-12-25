---
status: 已修
severity: P1
opened: 2026-12-25
source: audit
classes: [M7, M9, M11]
---

# BUG-1033：席位编辑遇 `revision_conflict` 后「刷新」不重绑 `expectedRevision`，永远 409 只能丢草稿

> 严重级别：P1（多标签页/CLI 改过任一名册字段后，用户按错误文案「请刷新核对后再保存」刷新仍永远 409；恢复路径缺失，保存只能放弃编辑重开）｜发现：2026-12-25（Round-8 对抗审计 · r8-client-projection）｜审查：agent — Round-8 修复 + fresh-context 4-shot 对抗复核（gates/runtime/client-assets）发现项已修，定向测试与 verify 证据见切片台账｜去向：none｜状态：已修

## 抓法
读码发现 `baseRevision` 只在 `openDraft` 赋值、只有 payload 读取；再用组件探针：模拟另一标签页把 `manifest.revision` 7→8、`/api/cabinet.seat` 恒返回 409 `revision_conflict`；提交→按提示刷新→再提交，记录两次 `expectedRevision`。

## 现象与现场证据
命令：

```
pnpm exec vitest run --config runtime/tmp/scratch/round8/r8-client-projection/vitest.scratch.config.ts runtime/tmp/scratch/round8/r8-client-projection/probe-seat-memory.spec.tsx --reporter=verbose
```

输出：

```
PROBE-A payloads: [{"expectedRevision":7},{"expectedRevision":7}]
 ✓ ... PROBE-A: seat revision_conflict cannot recover via refresh: expectedRevision stays stale forever
```

探针步骤：`store.refresh()` 得到 revision 7 → 打开「更多操作→编辑席位」→ 点 `dsha-seat-submit`（发 expectedRevision 7，409）→ 断言出现「席位配置已被其他标签页或操作更新」→ 令 `revision=8` 并 `await store.refresh()`（`getSnapshot().manifest.revision === 8`）→ 再点保存 → 第二次仍发 7。

## 根因（读码确认）
`client/panels/cabinet-panel.tsx:632` 打开编辑表单时 `baseRevision: state.manifest.revision`；`:519` 提交 `expectedRevision: draft.baseRevision`；`:60-66` 的错误文案让用户刷新；`:536-540` 的 409 只 `setNotice`，不重绑 `baseRevision`；`:739` 的刷新按钮只 `clearErr(); void store.refresh()`。`grep -n baseRevision cabinet-panel.tsx` 只有 98/519/632 三处，无任何更新点。`store.refresh()` 只更新 `state.manifest.revision`，`draft.baseRevision` 永远停在打开表单时的值；host `state-and-seat.ts:582-586` 每次 409。

## 复现
1. 标签页 A 打开席位 X 的编辑表单（`baseRevision=7`，不要提交）。
2. 标签页 B（或 CLI）改动任一席位并保存，manifest revision → 8。
3. A 点保存 → 409，出现「席位配置已被其他标签页或操作更新，请刷新核对后再保存。」。
4. 按提示点面板右上「刷新」→ manifest 已为 8，但再点保存仍 409（探针第二次 payload 仍 `expectedRevision:7`）。
5. 只有关掉表单（丢草稿）重开才会拿到新 `baseRevision`。

## 修复方案（候选，未选定）
- 方案 A：409 `revision_conflict` 时把 `draft.baseRevision` 重绑为最新 `state.manifest.revision`（或先 `await store.refresh()` 再重绑），保留用户已填内容，并在 notice 里说明「已更新基线，请核对后重试」。代价：小；注意在 notice 里显示新旧 revision、提示核对。
- 方案 B：把 `baseRevision` 纳入 state，并在收到 409 时走「载入最新并保留草稿」按钮（类似 Memory Hub 的 `loadLatestForConflict`），成功后才更新。代价：中（新增交互/状态）。
- 方案 C：服务端在 409 响应里返回 `currentRevision`，客户端直接采用并提示；或在 409 后自动 refresh 并 rebind。代价：中（host 响应体小改 + 客户端）。

## 修好定义
- 值域：manifest rev 7→8 后按提示刷新/409 → `draft.baseRevision` 重绑为 8、第二次提交 `expectedRevision:8` 成功且草稿字段保留；面板刷新同样重绑。`tests/client/ui-risk-and-concurrency-invariants.spec.ts` 的「seat edit revision conflict refreshes, rebinds the baseline and keeps the typed draft」「panel refresh rebinds an open seat edit draft ...」覆盖。
- 表示：`useEffect` 监听 manifest.revision 变化重绑 `baseRevision`；409 时先 `await store.refresh()` 再重绑。
- 时序：409 恢复后刷新→重试成功，不再永远 409 或丢草稿。
- 相反证据：BUG-999 只补 expectedRevision 字段；旧测试只断言首次 409 文案与 payload，未测刷新后重试。
- 升维：乐观锁恢复需要客户端把新 revision 写回打开中的草稿。
- L1重构：`rebindSeatDraftRevision` 统一处理 refresh/409 的 baseRevision 重绑（保留草稿）。
