---
status: 已修
severity: P1
opened: 2026-12-27
source: audit
classes: [M9, M11]
---

# BUG-1115：再点同一成果重开阅读器会丢掉正在看的子文件，跳回 primary 且清掉选中来源

> 严重级别：P1｜发现：2026-12-27（audit）｜状态：已修 ｜ 审查：agent — fresh-context 对抗复核补测后 PASS（同厂商）｜ 去向：none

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

## 修好定义
- 值域：同目标 revision 重开且已选子文件 → 保留该 file；未选子文件 → 用默认 primary；目标 dir 改变 → 加载新包默认文件；同内容重开保留 activeFact / sourceLines。
- 表示：当前选中文件以 `live.bundle.primaryFile` 为准；仅当 `live.bundle.dir === tgt.dir` 时把它作为 revision 重载的 file 参数。
- 时序：打开多文件包 → 选 README.md（即使请求尚未回）→ bump `navigation.revision` → 新请求带 `file=README.md` → 页面仍显示 README、选中引用/来源不清空；切换到另一交付包才回默认 primary；同目标重载失败则清掉陈旧 facts/source/verification。
- 相反证据：`tests/client/ui-risk-and-concurrency-invariants.spec.ts` 的 BUG-943/944/1002 阅读器错误与多文件测试保持；新增 `reopening the same deliverable keeps the selected subfile and active citation (BUG-1115)`、`a same-target reader reload failure wipes stale facts, source and verification (BUG-1115)`、`in-flight subfile selection survives a same-target revision reload (BUG-1115)`。
- 升维：effect 需要知道用户当前选中的文件（含未完成请求），不能只靠默认 load 或成功后的 bundle；用同步 selectedFileRef + liveRef 作为同目标 reload 输入，并区分 subfile 错误（保留 bundle tabs）与 reload 错误（完整清理）。
- L1重构：reader tab 增加 `selectedFileRef`/`liveRef`；同目标 revision 重载传当前选中 file，目标改变时清空选择；错误路径以 `keepBundleOnError` 区分显式子文件与整包重载。

## 修复关联
- 改动：`src/client/reader/reader-tab.tsx` 增加 `selectedFileRef`（选中即记录）与 `liveRef`，同目标 revision effect 传当前选中 file；`loadDeliverable` 增加 `keepBundleOnError` 仅用于显式子文件错误，reload 错误走完整清理；错误时清 verification 字段。
- 红：`pnpm exec tsx checks/test/run.ts tests/client/ui-risk-and-concurrency-invariants.spec.ts` → 新增 BUG-1115 用例失败（revision 重载丢 selected file/跳回 primary）。
- 绿：同命令 → 30 passed，含 `reopening the same deliverable keeps the selected subfile and active citation (BUG-1115)`、`a same-target reader reload failure wipes stale facts, source and verification (BUG-1115)`、`in-flight subfile selection survives a same-target revision reload (BUG-1115)`。
- 兄弟面：BUG-943 reload-error 清理与 BUG-1002 子文件错误保留 bundle tabs 测试保持绿；`onRetry` 仍优先 `live.retryFile`。
