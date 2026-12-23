---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-997：Memory Hub 遇 `409` 点击「载入最新」未更新 `draftShas`/`draftText`，陷入永久 409 死循环

> 严重级别：P1（外部或 DREAM 更新磁盘文件后，用户无法在 UI 中通过「载入最新」恢复编辑保存）｜发现：2026-12-23（Round-7 对抗审计 · Squad 5 · Client/Memory）｜状态：已修｜审查：agent — fresh-context 4 枪对抗复核（6c9609a4）检出 6 项问题并已全部原地修绿（oxlint 零警告 + build + tsc + 6 文件 63/63）｜去向：none

## 抓法
乐观并发恢复链路审计（`packages/dsh-smart-assistant/src/client/panels/memory-hub-panel.tsx:128-137,188-193,255-260,282-286,324,395`）。

## 现象与现场证据
- `readExpectedSha(key)`（282-286 行）优先取 `draftShas[key]` 而非 `shas[key]`。
- 遇到 HTTP `409` 时，`run`（188-193 行）与 `runMemoryMutation`（255-260 行）的「载入最新 / Load latest」按钮仅调用 `void loadAll()`。
- `loadAll()` 只刷新 `fileState.{files, ready, shas}`，从未清理/更新 `draftShas[key]`、`draftText`、`inlineEdit` 或 `sameHeadingConflict.expectedSha256`（324 行）。

## 根因（读码确认）
恢复按钮仅刷新只读模型缓存，未同步活跃编辑器基线 SHA 与文本。

## 复现
1. 在 Memory Hub 打开 `USER.md` 行内编辑或原始文件编辑（锁定 `draftShas['USER.md']`）。
2. 在外部或经 DREAM 修改磁盘 `USER.md`。
3. 点「保存」→ 弹 `409` Toast → 点「载入最新」→ 再点「保存」→ 仍发送旧 `draftShas` 并无限 `409`。

## 修复方案（候选，未选定）
- 方案 A（推荐）：让「载入最新」显式同步 `draftText`/`inlineEdit`/`draftShas`（脏草稿先二次确认丢弃）并刷新 `sameHeadingConflict` SHA。（代价：彻底打通 409 恢复闭环。）
- 方案 B：复用 `cabinet-panel.tsx` 的双按钮冲突条（「载入磁盘最新」+「保留草稿」）。（代价：UX 一致性最佳。）

## 修好定义
- 值域：Memory Hub 遇 `409` 点击「载入最新」后同步更新 `draftShas` 与 `draftText`，后续保存不再死循环 409（`tests/client/memory-hub-redesign.spec.ts` BUG-997）。
- 表示：拉取最新文档后同时刷新草稿文本与基线 SHA；`saveInlineLine` `onDone` 对齐 `saveWithUndo` 调用 `clearDraftSha(edit.key)`。
- 时序：避免陈旧基线 SHA 残留。
- 相反证据：既有 `memory-hub-redesign.spec.ts` 全绿。
