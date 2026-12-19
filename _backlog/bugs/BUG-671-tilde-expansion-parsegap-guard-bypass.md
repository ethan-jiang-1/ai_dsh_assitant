---
status: 排查中
severity: P0
opened: 2026-12-19
source: contract
---

# BUG-671：~/ 路径展开 ParseGap 绕过 checkHardGuardSync、污点标记与 WriteApprover 静默自动放行

> 严重级别：P0（机密越权读取、静默越界写入与审批绕过）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：排查中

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
