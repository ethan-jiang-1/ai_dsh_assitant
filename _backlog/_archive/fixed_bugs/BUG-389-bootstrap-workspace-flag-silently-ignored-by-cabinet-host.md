---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-389：`bootstrap.mjs --workspace <dir>` / `ASSISTANT_WORKSPACE` 被 `cabinet-host` 静默忽略，`deskDir` 仍落在 `<home>/cabinet/desk`

> 严重级别：P1（启动器明示支持并打印 `workspace: <dir>`，实际工作台未落盘到指定目录）｜发现：2026-12-05（Charter 6 源码审计 + `bootstrap.mjs` 实测）｜状态：已修（归档）｜审查：agent — `pnpm check`（381/381 测试 + 17 门禁，Gate 7b 客户端 2996/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm pack-parity`（43 文件） + `pnpm release-smoke` + `pnpm bootstrap-guards-smoke` + `pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据
- 读过：
  - [`packages/dsh-smart-assistant/bootstrap.mjs`](../../../packages/dsh-smart-assistant/bootstrap.mjs#L483-L517)
  - [`packages/dsh-smart-assistant/src/host/service.ts`](../../../packages/dsh-smart-assistant/src/host/service.ts#L150-L167)
- 跑过：`node runtime/tmp/scratch/charter-6/repro-bootstrap-workspace.mjs`（解包正式 tarball 后执行 `bootstrap.mjs --home <tmp>/home --workspace <tmp>/my-chosen-workspace` 并查询 `/api/cabinet.state`）
- 看到输出：
  - `bootstrap` 标准输出打印 `workspace: .../my-chosen-workspace`；
  - 实际 `GET /api/cabinet.state` 返回 `deskDir: .../home/cabinet/desk`；
  - `myWorkspace has .cabinet-desk?: false`，而 `home/cabinet/desk has .cabinet-desk?: true`。

## 根因（读码确认）
`bootstrap.mjs:500` 在产品模式下把 `--workspace <dir>` 写入环境变量 `ASSISTANT_WORKSPACE` 并作为子进程 `cwd` 传给 `dsh`（第 628 行），同时向用户打印 `workspace: <dir>`（第 517、676 行）。然而 `CabinetHostService`（`service.ts:150-167`）仅从 `config.deskDir`、`cabinet.yaml` 的 `deskDir` 或 `join(this.dataDir, 'desk')` 解析工作台目录，全仓没有任何代码读取 `process.env.ASSISTANT_WORKSPACE`，导致 `--workspace` 参数完全空转。

## 复现
1. 运行 `node bootstrap.mjs --home <tmp>/home --workspace <tmp>/my-chosen-workspace` 启动产品实例。
2. 查询 `GET /api/cabinet.state` 的 `deskDir` 并检查 `<tmp>/my-chosen-workspace/.cabinet-desk`。
3. 观察 `deskDir` 仍为 `<tmp>/home/cabinet/desk`，指定目录未被初始化或使用。

## 修复方案（候选，未选定）
- 方案 A：由 `bootstrap.mjs` 在传 `--workspace` 时生成临时 `--patch` 将 `cabinet-host.deskDir` 覆写为该目录（或在 `service.ts` 仅当 `config.deskDir` 未设置且 `cabinet.yaml` 未自定义 `deskDir` 时读取并经 `validateDeskDir` 校验 `ASSISTANT_WORKSPACE`）。（代价：保持 `bootstrap.mjs` 承诺的一次性覆盖语义，不修改用户 patch；需严格防范环境污染。）
- 方案 B：在 `bootstrap.mjs --workspace <dir>` 启动路径将 `deskDir` 显式写入 `<home>/cabinet/cabinet.yaml`（或移除产品模式 `--workspace` 并引导用面板更换工作台）。（代价：写入 `cabinet.yaml` 可保证重启后工作台路径延续一致。）

## 修好定义

- CabinetHostService 在未传 config.deskDir 时读取并经 validateDeskDir 校验 ASSISTANT_WORKSPACE，合法路径落 .cabinet-desk，非法路径拒绝启动。

## 验收证据

- 收口归档卡片：[261205-bugs-367-394-systemic-remediation.md](../settled_issues/261205-bugs-367-394-systemic-remediation.md)（Slice 5）
- 关联验证套件：[cabinet-service-contracts.spec.ts](../../../tests/host/cabinet-service-contracts.spec.ts)
- 验证结果：全仓 `pnpm check`（381/381 测试 + 17/17 门禁，Gate 7b 客户端 2996/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm pack-parity`（43 文件）、`pnpm release-smoke`、`pnpm bootstrap-guards-smoke`、`pnpm eval -- --mode replay --metamorphic`（25/25 `pass^3=1.000`）、`pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty` 全绿。
