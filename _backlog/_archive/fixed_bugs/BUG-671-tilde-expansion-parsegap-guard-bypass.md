---
status: 修复就绪
severity: P0
opened: 2026-12-19
source: contract
---

# BUG-671：~/ 路径展开 ParseGap 绕过 checkHardGuardSync、污点标记与 WriteApprover 静默自动放行

> 严重级别：P0（机密越权读取、静默越界写入与审批绕过）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S1 回归 9/9 绿 · 相关 core/host 12 文件 107/107 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

## 抓法

合同定向探索：对照 `docs/contracts/security.md` 的路径围栏与上游 `fs-local` 的 `~/` 展开，用 tsx 临时脚本构造 `HardGuardContext`，直调 `checkHardGuardSync` 与 `WriteApproverState.shouldAutoApprove`，实跑得到放行输出。

## 现象与现场证据
- 读码对照上游 [fsio.ts](../../vendor/dsh/packages/fs/fs-local/src/fsio.ts#L80) 的 `expandHomePrefix`：DSH `fs-local` 在落盘前会将 `~/...` 展开到 `$HOME`。
- 读码检查 [paths.ts](../../packages/dsh-smart-assistant/src/core/ifc/paths.ts)、[guard.ts](../../packages/dsh-smart-assistant/src/core/ifc/guard.ts)、[write-approver.ts](../../packages/dsh-smart-assistant/src/core/ifc/write-approver.ts#L72) 与 [ifc-hooks.ts](../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts#L113-L128)：`resolveCanonicalSync`、`checkHardGuardSync`（5a-2/5b/5c/5d）、`WriteApproverState.shouldAutoApprove`、`isPreAuthorizedWriteTarget` 及执行后污点判定均直接 `resolve(cwd, rawPath)`，未展开 `~/`。
- 实跑 PoC（`PoC1a–1f`）：`checkHardGuardSync` 对 `cabinet-external` 执行 `read ~/.dsh/cabinet/shared/confidential/secret.md`、`write ~/.dsh/cabinet/USER.md`、`write ~/.dsh/cabinet/tool-policies.yaml`、`write ~/.bashrc`、`glob ~/.dsh/sessions` 均返回 `undefined`（放行）；`WriteApproverState.shouldAutoApprove` 对 `write ~/.bashrc` 返回 `true`（静默自动放行）。

## 根因（读码确认）
- 安全围栏与上游 `fs-local` 存在路径解析 ParseGap：`fs-local` 将 `~/` 展开为用户主目录，而围栏层将其当作相对路径 `<cwd>/~/...`，导致全部黑/白名单、污点标记与自动审批判定落空。

## 复现
1. 构造 `HardGuardContext`（`seat.preset = "cabinet-external"`）。
2. 依次调用 `checkHardGuardSync(ctx, "read", { file_path: "~/.dsh/cabinet/shared/confidential/secret.md" })` 与 `checkHardGuardSync(ctx, "write", { file_path: "~/.bashrc" })`，观察均返回 `undefined`。
3. 调用 `WriteApproverState.shouldAutoApprove` 传入 `write ~/.bashrc`，观察返回 `true`。

## 修复方案（候选，未选定）
- 方案 A：在 `resolveCanonicalSync` / `extractCandidatePaths` 入口统一接受 `userHome` 并与上游 `fsio.ts` 同步展开 `~` / `~/`（代价：需给纯核心路径辅助补 `userHome` 参数与调用面传参）。
- 方案 B：在 `checkHardGuardSync` 对任何含未展开 `~` 前缀的路径参数直接硬拒并要求模型传规范绝对或相对路径（代价：降低对口语 `~/` 路径的兼容性，但彻底消除展开语义漂移）。

## 修好定义

1. checkHardGuardSync 对 ~/... 路径按 userHome 展开后再经 5a–5d 所有围栏：read ~/.dsh/cabinet/shared/confidential/secret.md、write ~/.bashrc、write ~/.dsh/cabinet/USER.md、glob ~/.dsh/sessions 返回拒绝；
2. WriteApproverState.shouldAutoApprove 与 isPreAuthorizedWriteTarget 对 ~/... 与展开后的绝对路径同判（~/.bashrc 不再返回 true）；
3. 新增回归测试覆盖展开前后等价与多入口（guard / write-approver / hooks），修复前红、修复后绿。

## 修复落地（2026-12-20）

- 变更：`src/core/ifc/paths.ts` 新增 `expandTildePath`；`src/core/ifc/guard.ts` fence loop 先展开再 `resolveCanonicalSync`，删除半吊子 `tildeExpandedCanonical` 分支（5a/5a-1/5b/5c/5d 共享同一展开后 canonical）；`src/host/ifc-hooks.ts` 的 `isPreAuthorizedWriteTarget` / taint 循环 / 写互斥循环 / verify 目录预检统一展开；`src/core/ifc/write-approver.ts` `AutoApproveCheckInput` 增可选 `userHome` 并展开后 containment，ifc-hooks 传 `host.userHome`。
- 回归：`tests/core/ifc-round1-s1-path-fences.spec.ts` BUG-671（`~/` 机密读取、`~/.bashrc`、`~/.dsh/cabinet/USER.md`、sessions glob 被拒；general 合法 `~/note.md` 仍放行；`WriteApproverState` 对 `~/.bashrc` 返回 false）。
