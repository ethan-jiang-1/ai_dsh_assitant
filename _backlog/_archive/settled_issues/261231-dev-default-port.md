---
status: 已结
opened: 2026-12-31
---

# 推敲：dev 启动固定缺省端口 3085（ASSISTANT_DEV_PORT 可覆写）

> 立卡：2026-12-31 ｜ 状态：已结 ｜ 类型：Task ｜ 可关闭：是 ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent — 定向测试 10/10、`pnpm typecheck` 5/5、`pnpm lint` 绿、`pnpm check` 1948/1948 + `verify` 17/17、3085 交接与 0↔3085 换口实测

**问题与期望结果：** `pnpm start` 每次用 `--port 0` 让 OS 分配随机端口，重启后 URL 换口
（62992 → 63369），用户难以收藏与复述。用户参照同级 deep-research 仓的 run 通道（缺省 3083、
`DSH_RUN_PORT` 覆写）要求本仓也固定缺省端口，提议 3085。期望：`pnpm start` 默认在 3085 交接；
`ASSISTANT_DEV_PORT` 可覆写（0 = OS 分配）；e2e 仍随机、不与 dev 抢口；换端口后不复用旧口实例。

**当前情况：** `tools/dev/start.sh:180` 固定追加 `--port 0`；复用判据（`start.sh:129` 的
`${#dsh_args[@]} = 0` + `instance --check` 无 expectedArgs）不涉及端口，账本里的 `dshArgs` 也不含
`--port`。`pnpm e2e:ui` 走同一条 start.sh，默认同样随机口。DSH web 未传 `--port` 时缺省 3080
（`vendor/dsh` 只读，不改）。

**未决问题：** 无。用户已给方向；3085 本机空闲。
**最终情况：** `pnpm start` 缺省在 3085 交接；`ASSISTANT_DEV_PORT` 可覆写（0 = OS 分配）；
`--port` 进 `launch_args` 的 check/record/boot 三处；e2e 世界固定 `ASSISTANT_DEV_PORT=0`；
dev-startup skill、run-ops、commands.md 已写明。实测 `pnpm start` → 3085，`ASSISTANT_DEV_PORT=0
pnpm start` → 52208，`pnpm start` → 回到 3085；`server.log` 为 UTF-8 文本。顺带修掉换口时复现的
BUG-1122（`server.log` 原地截断竞态）并归档。
**下一步：** 已收口。

## 已知与未决

- 已查 `docs/guides/run-ops.md`、`.agents/skills/dev-startup/SKILL.md`、`tools/dev/start.sh`、
  `tools/dev/instance.ts`、`tools/dev/e2e-world.ts`；`notes/` 与 `_backlog/triggers.md` 无端口
  决定的先例或否决。
- 不改 `vendor/dsh`；DSH 自己的 3080 缺省保留。

## 方案与取舍

- 缺省 3085；`ASSISTANT_DEV_PORT` 覆写（允许 0 = OS 分配）。沿用本仓 `ASSISTANT_*` 命名，不借
  deep-research 的 `DSH_RUN_PORT`，避免两仓环境变量互串。
- 把 `--port <n>` 放进 `launch_args` 的账本比对（record 与 `--check` 都带）：端口或环境变了就
  不会复用旧口实例，与现有的「参数组合变了就新起」一致。
- e2e 世界默认仍随机（`ASSISTANT_DEV_PORT=0`），不占用户的 3085。
- 不把 dsh 的 `--port` 透传当旋钮：启动器一直在参数末尾追加自己的 `--port`，Commander 取最后
  值（现状即如此）；改端口用 `ASSISTANT_DEV_PORT`。

## 验收标准

1. 无参数 `pnpm start` 在 3085 交接（URL 端口为 3085）；`ASSISTANT_DEV_PORT=<n>` 换口，
   `0` 回 OS 分配。
2. 复用判据带端口：recorded 与 requested 的 `--port` 不一致时 `instance --check` 不通过，
   启动器收旧起新；一致时仍复用。
3. `pnpm e2e:ui` 默认不用 3085（用 0）。
4. 新测试覆盖缺省/覆写/0/非法值，以及端口进入 expectedArgs 的复用判据。
5. 文档（dev-startup skill、run-ops）写明缺省 3085 与 `ASSISTANT_DEV_PORT`。

## 切片台账

| 切片 | 状态 | 证据 |
|---|---|---|
| S1 立卡与现状核对 | 完成 | 本卡；start.sh / instance.ts / e2e-world.ts 读码 |
| S2 启动器默认端口 + 复用判据 | 完成 | `tools/dev/dev-port.ts`；start.sh 的 `launch_args` 进 check/record/boot；`instanceReusable` 端口用例 |
| S3 e2e 隔离 + 测试 | 完成 | `e2e-world.ts` 的 `ASSISTANT_DEV_PORT: '0'`；`tests/checks/dev-start-port.test.ts` 5 条；`tests/host/dev-instance-registry.spec.ts` 端口用例；`pnpm check` 1948/1948 |
| S4 文档 + 实测交接 3085 + 归档 | 完成 | skill / run-ops / commands.md；实测 3085↔0↔3085 换口；BUG-1122 同轮修复并归档；本卡归档 |
