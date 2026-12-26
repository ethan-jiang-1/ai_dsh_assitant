---
status: 排查中
severity: P1
opened: 2026-12-27
source: audit
classes: [M9, M11]
---

# BUG-1115：再点同一成果重开阅读器会丢掉正在看的子文件，跳回 primary 且清掉选中来源

> 严重级别：P1｜发现：2026-12-27（audit）｜状态：排查中

## 抓法
- 静态审计（2026-12-27）：读 `client/reader/reader-tab.tsx:138-145` 的 revision effect、`:89-113` 的 sameSnapshot、`:209` 的 onSelectFile 与同文件 reopen 的 `openDeliverableInReader`；J9 修了 citation 保留但没覆盖 file 选择。

## 最早可拦截层
- 层：client happy-dom：挂 reader，先 `readDeliverable(dir, undefined)` → `onSelectFile(README.md)`（loadDeliverable 带 file）→ bump `tab.navigation.revision`（同目标重开）→ 断言当前仍 README 而不是跳回 primary，且 activeFactId/sourceLines 清。或直接评读数：复现路径清晰。

## 现象与现场证据
- `reader-tab.tsx:138-145`：effect 依赖 `[targetDir, tab.navigation.revision, latest]`，每次 **同目标** 重开（revision 变）都调 `latest.current.loadDeliverable(tgt.dir, tgt)`——**不传当前选中的 file**。
- `:209` 的 onSelectFile 是 `loadDeliverable(target.dir, target, f)`；选子文件后 `live.bundle.primaryFile` 变 README（或该文件）。下一次 effect 用无 file 重新取 bundle → `sameSnapshot`（`:89-94` 比较 primaryFile）为 false → 走 `:108-113` 清 sourceLines/activeFactId，并回 primary。
- 后果：用户选中一个子文件/引用，点回同一交付卡（或任何 navigation revision 重开）就丢失选中并跳回上一份。

## 根因（读码确认 / 假设）
`tab.navigation.revision` 的同目标 reload 一直用默认（不传 file）读 bundle；当前选中的 file 没被保存为状态或用它重载。

## 复现
1. 打开多文件交付（如 q4-budget-audit）→ 点 `dsha-reader-file-README.md` 或在 file 间切换。
2. 再点同一张交付卡（进展与成果/guide）——它会 reopen 同 tab、bump navigation.revision。
3. 阅读器跳回默认的 primary .md；已点的引用/activeFact 被清空。
4. 期望：同目标重开保留当前文件与选择（J9 的同精神）。

## 修复方案（候选，未选定）
- 方案 A：在 live/ref 里保存当前 fileName；effect 重载用 `currentFile ?? bundle.primaryFile` 作为 file 传参；sameSnapshot 比较时纳入「当前 file」。
- 方案 B：navigation revision 变化但 target 没变时，不重载（只 refresh 数据）；把「同目标重开」与「目标改变」分开处理。
