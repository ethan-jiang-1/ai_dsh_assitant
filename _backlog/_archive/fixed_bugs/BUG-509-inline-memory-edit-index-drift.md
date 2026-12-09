---
status: 已修
severity: P1
opened: 2026-12-08
---

# BUG-509：行内/原文记忆编辑按捕获的行号写回，轮询刷新缓冲区后可能改错行

> 严重级别：P1（记忆文件被 reflection/其他席位追加后，旧的 `lineIndex` 会指向另一条记忆；保存会把用户输入写到别人的行上，属于数据损坏）｜发现：2026-12-08（实机 Chrome CDP + 源码审计）｜状态：已修 ｜ 审查：agent — pnpm check + pnpm check:ui + 定向实机 CDP ｜ 去向：none

## 现象与现场证据

- 源码 `memory-hub-panel.tsx` 的 `saveInlineLine`：`saveWithUndo(inlineEdit.key, updateMemoryLine(files[inlineEdit.key] ?? '', inlineEdit.lineIndex, inlineEdit.value), ...)`；`inlineEdit.original` 已保存但没有用于写前比对。
- `applyFiles` / `loadAll` 会在 store 签名变化时覆盖 `files` 与 `shas`；`saveWithUndo` 使用最新 `shas[key]` 作为 expectedSha，因此“缓冲区已变但 SHA 已更新”的写入会通过乐观锁。
- 记忆文件的追加/整理路径（reflection、其他席位）正是产品常态。

## 根因（读码确认）

行内编辑用位置（lineIndex）而不是内容身份定位；刷新后的缓冲区没有和编辑时的 original 做校验，SHA 乐观锁只防并发写，不防“同一文件已换行”。

## 复现

1. 打开「记忆与成果 → 偏好与共识」，对某条记忆点「改」，输入新内容但不保存。
2. 让 `USER.md` 在后台被追加一行（reflection/另一个席位），触发面板 loadAll 更新 `files`。
3. 按 Enter 保存：新内容落在原 `lineIndex` 对应的另一条记忆上；旧条未改。

## 修复方案（选定）

保存前 `await store.readFile(key)`，按 `inlineEdit.original` 在最新内容中定位（精确匹配且唯一）；找不到或多处命中时拒绝写入、提示“文件已更新，请重新编辑”，并 `loadAll()`；不要只依赖行号或 SHA。

## 修好定义

缓冲区变化后保存不会改错行；无法唯一定位时给出明确提示且不写盘；正常未变化路径仍能保存；补行为测试覆盖“追加一行后保存”。


## 修复落地

- 机械门禁：`pnpm check`（598/598 tests，17/17 gates）与 `pnpm check:ui` 全绿（2026-12-08）。
- 定向行为 spec / 实机 CDP 复测覆盖本卡关键判据；残余未取与跨卡说明见收口卡 `261208-exploratory-ts022-uiux-remediation.md`。
