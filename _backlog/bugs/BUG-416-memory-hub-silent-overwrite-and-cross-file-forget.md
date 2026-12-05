---
status: 排查中
severity: P1
opened: 2026-12-05
---

# BUG-416：「记忆与成果」存在两处静默数据损毁：整文件无版本校验覆盖丢失新记忆，且「别记」跨文件前缀误删错文件条目

> 严重级别：P1（用户在「记忆与成果」的正常编辑与单条「别记」操作会导致刚记住的偏好被静默抹除，或误删其他记忆文件中的条目且弹出绿色成功提示）｜发现：2026-12-05（读码确认）｜状态：排查中

## 现象与现场证据
- **缺陷 A（无并发版本检查的整文件覆盖 + `loadAll` 竞态静默抹除新记忆）**：
  - 在「记忆与成果」点击 `我的画像与偏好 (USER.md)` 的「编辑原文」进入文本编辑态后，顶部的「快速记住」输入栏与「待确认记忆提案 / 冲突」按钮仍可点击。用户先通过快速记住或确认提案写入一条新偏好（弹出已记住成功提示），再点击仍在打开的原文编辑器「保存修改」，刚刚写入的新记忆会被无声抹除，且界面弹出绿色「已保存更新」Toast。
  - 同时 `loadAll` 与 `useEffect` 缺少请求序号守卫，较慢的旧读请求晚于写后刷新返回时，会把 `fileState.files` 回退成旧文本，下一次「快速记住」或行内编辑便基于旧快照覆盖磁盘丢失数据。
- **缺陷 B（「别记」跨文件前缀匹配误删错文件条目）**：
  - 点击 `我的画像与偏好 (USER.md)` 中某条记忆右侧的「别记」，若 `shared/MEMORY.md` 或某专席 `advisors/<seat>/MEMORY.md` 中存在一条规范化前缀相同的已应用提案，客户端会把它错误匹配成当前行对应的提案，向后端提交 `revert` 后**静默删掉了另一份文件里的记忆**，而用户刚点「别记」的那条 `USER.md` 记忆纹丝不动，界面还弹出绿色「已剔除这条记忆」。

## 根因（读码确认）
- [`packages/dsh-smart-assistant/src/client/memory-hub-panel.ts`](../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts) 第 34、36、56–60、144–148 行：`loadAll` 无单调 `loadSeqRef` 防乱序；`saveEdit` 直接向 [`packages/dsh-smart-assistant/src/host/cabinet-routes.ts`](../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts) 第 777–808 行 `POST /api/cabinet.file` 提交整份 `draftText`，前后端均无 `expectedSha256` 乐观锁或脏底稿比对。
- [`packages/dsh-smart-assistant/src/client/chrome/cards.ts`](../../packages/dsh-smart-assistant/src/client/chrome/cards.ts) 第 85–93 行：`matchMemoryProposal(proposals, line)` 既不按 `targetFile` 过滤，又允许 `normalized.startsWith(c)` 宽松前缀命中；`memory-hub-panel.ts` 第 105、119 行未传当前卡片的 `key` 即直接调用 `store.resolveMemoryProposal(proposal.id, 'revert')`，后端 [`packages/dsh-smart-assistant/src/host/cabinet-routes.ts`](../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts) 第 1119–1170 行按 `target.targetFile` 删错文件。

## 复现
1. **静默覆盖**：打开「记忆与成果」→ 点 `我的画像与偏好` 的「编辑原文」→ 在顶部「快速记住」输入新偏好并点「记住」（确认成功）→ 在下方已打开的原文编辑器中点「保存修改」→ 刷新后新偏好消失。
2. **跨文件误删**：准备 `shared/MEMORY.md` 存在已应用提案 `"优先用中文表格"`，同时 `USER.md` 有一行 `- 优先用中文表格，金额统一折算人民币`；在「记忆与成果」中点 `USER.md` 该行的「别记」→ 弹出「已剔除这条记忆」，实际被删的是 `shared/MEMORY.md`，`USER.md` 原行仍在。

## 修复方案（候选，未选定）
- 方案 A（前后端乐观锁 `expectedSha256` + `loadSeqRef` + `matchMemoryProposal` 强制匹配 `targetFile` 与精确全文）：`GET /api/cabinet.file` 返回内容摘要，`POST /api/cabinet.file` 支持可选 `expectedSha256` 并在磁盘已变更时返回 `409 Conflict` 提示用户重载或确认覆盖；`memory-hub-panel.ts` 补 `loadSeqRef` 并在 `matchMemoryProposal(history, item.text, key)` 强制 `p.targetFile === key` 且严格匹配。代价：同时保护 `cabinet-panel.ts` 等所有文件写入口，需少量后端路由与客户端适配。
- 方案 B（纯客户端基线比对 + 按 `key` 过滤提案）：仅在 `memory-hub-panel.ts` 增加 `loadSeqRef`、`editBaseRef` 变更告警，以及 `history.filter(p => p.targetFile === key)`。代价：改动更小，但无法拦截后台异步代理并发落盘导致的覆盖。
