---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-391：`diagnose-core.mjs` 在 `<deskDir>` 桶存在时跳过全部桶扫描，致 `pnpm diagnose --session <id>` 对 Headless 与搬迁前会话退出 2

> 严重级别：P1（只要 `<deskDir>` 桶存在，诊断 CLI `--session <id>` 无法定位其他工作目录或搬迁前会话）｜发现：2026-12-05（Charter 6 源码审计 + `diagnose-probe.mjs` 实测）｜状态：已修（归档）｜审查：agent — `pnpm check`（381/381 测试 + 17 门禁，Gate 7b 客户端 2996/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm pack-parity`（43 文件） + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据
- 读过：[`probes/diagnose/diagnose-core.mjs`](../../../probes/diagnose/diagnose-core.mjs#L464-L495)
- 跑过：`node runtime/tmp/scratch/charter-6/repro-diagnose-session.mjs`
- 看到输出：
  - `exit: 2`
  - `stderr: diagnose: session "session-other-2" not found in bucket .../home/sessions/--...--cabinet-desk--`

## 根因（读码确认）
`loadBucketSessions(sessionsRoot, deskDir, explicitSessionId)`（`diagnose-core.mjs:471-476`）在第 471–472 行先根据 `deskDir` 计算 `directCandidates` 并把第一个存在目录赋给 `bucketDir`；而当传入 `explicitSessionId` 时遍历所有桶目录查找该会话的分支（第 473–476 行）却错误地嵌套在 `if (!bucketDir)` 内部。因此只要当前 `deskDir` 对应桶已存在，传入落在其他目录桶（如 Headless `repoRoot` 桶或换工作台搬家前旧 `deskDir` 桶）的 `--session <id>` 就会直接错过全桶检索并报错退出 2。

## 复现
1. 在包含当前 `deskDir` 会话桶的 `DSH_HOME/sessions/` 下，另有一个落在其他目录桶（如原工作台或仓库根目录）的会话 `session-other-2`。
2. 执行 `node probes/diagnose/diagnose-probe.mjs --home <home> --session session-other-2`。
3. 观察命令退出码为 2 并报错 `session "session-other-2" not found in bucket ...`。

## 修复方案（候选，未选定）
- 方案 A：当传入 `explicitSessionId` 时，先检查 `directCandidates` 中是否存在 `join(candidate, explicitSessionId)`，若未命中则遍历 `sessionsRoot` 下所有子目录精确查找包含 `explicitSessionId` 的桶。（代价：单桶场景保持 O(1) 快速命中，跨桶/搬家/Headless 会话 100% 可诊断。）
- 方案 B：在 `explicitSessionId` 非空时直接扫描 `sessionsRoot` 全部桶定位目标会话目录，再加载该桶。（代价：控制流更直白，多一个轻量 `readdirSync` + `existsSync` 检查。）

## 修好定义

- loadBucketSessions 传入 explicitSessionId 且当前 desk 桶未命中时继续全桶扫描定位并加载目标会话。

## 验收证据

- 收口归档卡片：[261205-bugs-367-394-systemic-remediation.md](../settled_issues/261205-bugs-367-394-systemic-remediation.md)（Slice 5）
- 关联验证套件：[v2-gates.test.mjs](../../../tests/checks/v2-gates.test.mjs)
- 验证结果：全仓 `pnpm check`（381/381 测试 + 17/17 门禁，Gate 7b 客户端 2996/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm pack-parity`（43 文件）、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`）、`pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty` 全绿。
