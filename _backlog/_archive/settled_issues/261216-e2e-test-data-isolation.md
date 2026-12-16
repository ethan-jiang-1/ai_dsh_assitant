---
status: 已结
opened: 2026-12-16
---

# 推敲：把 E2E / 实时探针测试数据关进专用测试世界

> 立卡：2026-12-16 ｜ 状态：已结 ｜ 类型：Task ｜ 可关闭：是 ｜ 毕业：做现在 ｜ 去向：implemented ｜ 授权：用户本轮委托（2026-12-16：「你是owner，你来算计算计怎么做最合理。你先research一下，research完了之后再决定怎么做」） ｜ 审查：agent — `pnpm typecheck` 5/5、`pnpm lint` 0 error、`pnpm dup` 0 clone、`pnpm test:checks` 242/242、`pnpm cdp:journeys` 12/12、`pnpm walk:dirty` green；`pnpm e2e:ui --fresh` / `pnpm e2e:dsh` / `pnpm e2e:clean` 及失败现场保留实跑通过；`pnpm verify` 16/17，唯一红为既有 Gate 11（`_dist` 手册与 `packages/dsh-smart-assistant/src/host/ifc-hooks.ts` 的 provenance 差异，本 diff 未触 `packages/`） ｜ 结案：2026-12-16

**问题与期望结果：** 历史 E2E / 实时探针测试在持久 dev home（`runtime/harness-home`）留下了大量测试内容：会话、matters、deliverables、memory proposals 与 desk 测试文件。用户重启 `pnpm start` 后会把它们当成真实产品内容看到。期望：测试数据永不进入用户的 dev home；自动化 E2E 成功即回收、失败保留现场；需要人工看/调试时可随时进入一个名称和路径都明显是测试专用的世界；以后清测试数据只需一个命令，且不会碰到 dev home。

**当前情况：** 调研已定性（[研究题](../research/261216-e2e-test-data-isolation/README.md)）：

- 自动化入口 `pnpm test`、`pnpm eval`、`pnpm cdp:journeys`、`pnpm walk:dirty`、release smokes 已用隔离临时 home，**不是**主污染源；但 `walk:dirty` 失败也删现场，`cdp:journeys` 的现场留 60 分钟后可被 `pnpm sweep` 回收。
- 真正的主污染源是 Agent / 人按 skill 与 docs 对持久 dev home 跑的实时探针：`pnpm dsh --profile dev-task`（`repo-live-probe`）与 `pnpm dsh --profile dev`（`client-ui-contribution`）。`ASSISTANT_SESSION_CWD` 只换 cwd，不换 `cabinet/` 与 `sessions/`。
- 当前 dev home 实测存量：65 个 session 目录、17 条 matter、19 个 deliverable 目录、24 条 memory proposal、2 份 desk 测试文档；其中探针来源已点名（`探针测试事项`、headless `what is 1+1?/2+3?`、repo-root no-tool 探针、`长任务探针：1到500逐行输出`、`Explore probe`）。
- 没有测试专用 home、前缀、清理命令。`pnpm sweep` 永不碰 dev home；`tools/dev/tmp.ts` 的 runtime 分区只有 `harness-home/state/reports/tmp`。

**未决问题：** 机制本身无未决。**存量内容**（17 条 matter 等）是否整体迁入测试区 / 清空 dev home 需用户确认；本卡机制落地不等它，存量清理单列。

**下一步：** 已结案归档；存量迁移/清理待用户发话后另开卡或直接确认执行。

## 已知与未决

- **历史 ADR 与否决边界核对**：查过 `docs/guides/run-ops.md`、`docs/testing.md`、`notes/implemented/process/2026-12-03-runtime-layout-and-sweep-governance.md`、`notes/rejected/` 与 `_backlog/triggers.md`。现行决定：runtime 四分区且 `runtime/tmp/` 必须保持纯临时、`sweep` 永不碰 `harness-home`、双 home 铁律只挡 `~/.dsh`。本次新增测试分区直接扩展既有分区合同，由新 note 拥有并回链旧 note；不与任何否决项冲突。
- **不改 `vendor/dsh`、不动 pin、不把凭据值写入仓库**；隔离测试 home 的凭据走 `stageIsolatedCredentials` 的 0600 项目内副本。
- **设计风险**：持久测试 home 会增长且并发实例互斥；以 `runtime/e2e/` 整区可删 + 单实例启动 + `e2e:clean` 收敛；自动化 run 仍各自隔离、可并行。

## 方案与取舍

采用 **命名专用测试世界（B）为主、成功即删/失败保留（A）为清理策略**：

1. `runtime/e2e/` 是唯一测试数据顶层区：`home/` 为持久交互测试 home，`runs/<tool>-<stamp>/` 为自动化 run 的隔离 home；区根写 marker。test 数据与 `runtime/harness-home` 物理分家，dev UI 看不到任何测试内容；清测试数据只需 `pnpm e2e:clean`（或 `--runs` 只清自动化现场），带 `--dry-run`；清前停 E2E 区实例，拒绝任何非 `runtime/e2e` 目标。
2. 新增 TS 入口 `tools/dev/e2e-world.ts`（不新增 `.sh`，避开永久非 TS 白名单）：`pnpm e2e:ui` 用 E2E home 走原有 `start.sh` 启动与 preflight，`pnpm e2e:dsh` 用 E2E home 跑 headless 探针，启动前从 dev home 只读解析凭据并 0600 stage 到测试 home；入口 fail-closed，目标为 `runtime/harness-home` 或区外即拒绝。
3. 自动化 `cdp:journeys` / `walk:dirty` 的隔离 home 改由 helper 建在 `runtime/e2e/runs/`；成功删、失败保留（`walk:dirty` 补齐），现场不再落在可被 sweep 回收的 `runtime/tmp`。
4. `pnpm start` 仍只服务“用户要看的 dev 实例”；所有 Agent 实时探针/视觉验收 skill 改走 E2E 入口。`runtime/tmp/` 语义保持不变。

**被否决的备选**：

- 只做 A（成功即删/失败保留）：约束不了没有起止边界的实时探针，也救不了事后才发现的 bug 现场；不解决主污染。
- 同 home 内用特殊前缀 / 特殊 workspace：`ASSISTANT_SESSION_CWD` 不换 cabinet 数据根，dev UI 仍会看到测试 matters / deliverables；前缀靠人遵守，不是物理隔离。
- 另建 profile 只改 storage / cabinet root：要逐个重定向会漏面，且同 home 会话锁/状态仍有耦合；不如整 home 隔离。
- 测试数据继续放 `runtime/tmp/`：与“`runtime/tmp/` 100% 可随时回收”的现行合同冲突，且失败现场会被 `pnpm sweep` 清掉。
- 直接删用户 dev home 里的存量：越权破坏性操作，须用户确认后单独做。

## 外部结果三要素

- **触发**：用户重启 dev 实例时看到历史 E2E 测试内容，要求 owner 评估“成功即删”与“专用测试 home”两条路并落地。
- **用户得到**：`pnpm start` 的 dev home 不再接收测试数据；测试内容只住 `runtime/e2e/`；自动化失败现场保留在 `runtime/e2e/runs/`；一条 `pnpm e2e:clean` 清掉测试世界且不动 dev home；Agent skill / docs 都改走隔离入口。
- **完成条件**：验收标准 1–5 全部有真跑证据；相关 build/typecheck/lint/test/verify 通过；E2E 真实启动与清理路径验证通过；文档/skills/note 同变更落盘；切片台账全绿。

## 验收标准

| # | 行为 | 类别 | 输入/状态 | 通过信号 | 负例/恢复 | 证据 owner |
|---:|---|---|---|---|---|---|
| 1 | 测试数据物理隔离 | 隔离 | `pnpm e2e:ui` / `pnpm e2e:dsh` 首次建 home | 目标 home 为 `<repo>/runtime/e2e/home`，`pnpm start` 仍为 `<repo>/runtime/harness-home`；dev home 目录指纹在测试前后不变 | 入口解析到 dev home 时 fail-closed 拒绝 | `tools/dev/e2e-world.ts`; 新 checks 单测 |
| 2 | 自动化 E2E 现场集中且失败保留 | 生命周期 | `pnpm cdp:journeys` / `pnpm walk:dirty` 失败与成功 | 隔离 home 位于 `runtime/e2e/runs/`；成功清理、失败保留并打印路径 | 失败路径被删或落到 `runtime/tmp` 即红 | probes + 单测/实跑 |
| 3 | 一条命令可清测试世界 | 运维 | `pnpm e2e:clean` / `--runs` / `--dry-run` | 仅删除 `runtime/e2e/` 内数据，先停该区实例；dev home 与 `runtime/harness-home` 完好 | 目标越界、marker 缺失或路径含 `harness-home` 时拒绝 | `tools/dev/e2e-world.ts`; 单测 |
| 4 | Agent 入口不再默认写 dev home | 治理 | skills/docs 中的 live probe / 视觉验收命令 | `repo-live-probe`、`client-ui-contribution`、`pre-push-evidence` 等改走 `e2e:dsh` / `e2e:ui`；`pnpm start` 仍只面向用户 | `pnpm verify`（Gate 9/10/13/15/16）与关键字检查全绿 | docs/skills; Gate 10 |
| 5 | 运行时资产生命周期合同同步 | 文档 | `docs/guides/run-ops.md`、`docs/testing.md`、`docs/reference/commands.md`、`tools/dev/tmp.ts` | runtime 分区说明含 `runtime/e2e/`，命令表含三个入口；新 note 拥有测试世界理由且被活 docs 入链；旧 runtime 分区 note 交叉链接 | 任一未同步、相关门禁红即不关 | `pnpm verify`; note gate |

## 切片台账

| 片 | 状态 | 证据 |
|---|---|---|
| S0 立卡、研究定性、切片台账 | 已完成 | 本文件；research 题名页与索引；`pnpm verify` Gate 15 |
| S1 `runtime/e2e/` helper + `e2e:ui` / `e2e:dsh` / `e2e:clean` + 单测 | 已完成 | `tools/dev/e2e-world.ts`、`package.json` 三入口；`tests/checks/e2e-world.test.ts` 5/5；`pnpm e2e:ui --fresh` 交 URL、`pnpm e2e:dsh --profile dev-task --dump-config` 使用 `runtime/e2e/home`；`pnpm e2e:clean --dry-run` / `--runs` 实跑；dev home sessions/cabinet 指纹前后一致 |
| S2 自动化浏览器 E2E 现场迁入 `runtime/e2e/runs/` + 失败保留修补 | 已完成 | `webui-frozen-journeys.ts` / `webui-ux-walk.ts` 改用 `createE2eRunHome`；`pnpm cdp:journeys` 12/12 成功回收 run home；`pnpm walk:dirty` green 成功回收；强制失败（`DSH_PROBE_CHROME=/usr/bin/true`）打印保留路径 `runtime/e2e/runs/ux-walk-dirty-…`，`pnpm e2e:clean --runs` 只清该 run；`stageIsolatedDevProfile` 不再向源 dev profile 回写 replay 链接（缺链接 blocked + setup 指引），单测证源 node_modules 无新增 |
| S3 skills/docs/runtime 合同/门禁与 Agent Note 同步 | 已完成 | `docs/testing.md` 数据边界、`docs/guides/run-ops.md` 五分区与清理命令、`docs/reference/commands.md`、`docs/guides/bootstrap.md`、3 个 live skill、`AGENTS.md`、`tools/dev/tmp.ts`（`RUNTIME_ZONES`）、新 testing Note、旧 runtime note 扩展链接；`pnpm verify` Gate 9/10/13/15/16 通过 |
| S4 端到端验证、收口与归档 | 已完成 | `pnpm typecheck` 5/5、`pnpm lint` 0 error、`pnpm dup` 0 clone、`pnpm test:checks` 242/242；`pnpm verify` 16/17（唯一红为既有 Gate 11 provenance，不属本 diff）；本卡归档并更新索引 |

## 关闭条件

验收标准 1–5 全部有真实命令输出；切片台账全部已完成；`pnpm check` / 相关 E2E 实跑绿；`审查：agent` 写入实际命令与结果；工作树只含本卡改动路径并已提交；`vendor/dsh` 零改动。存量 dev home 测试内容迁移/清理由用户另行确认，本卡机制落地后可归档或按用户意见延长。

## 仍未取

- 存量 `runtime/harness-home` 测试内容（65 session 目录、17 条 matter、19 个 deliverable 目录、24 条 memory proposal、2 份 desk 测试文档）的迁移 / 清空：需用户明确确认后执行；本卡机制不自动触碰存量数据。
