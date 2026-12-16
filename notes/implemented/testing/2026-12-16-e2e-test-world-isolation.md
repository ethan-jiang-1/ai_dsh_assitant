# Agent Note: E2E / 探针测试数据独占 `runtime/e2e/` 测试世界

Status: implemented

## Problem

`runtime/harness-home` 是用户通过 `pnpm start` 打开的持久 dev home；它同时装着 profiles、凭据、sessions 与 `cabinet/`。历史上 E2E / 实时探针测试也在这份 home 上直接跑（`repo-live-probe` 用 `pnpm dsh --profile dev-task`、`client-ui-contribution` 用 `pnpm dsh --profile dev`），于是测试创建的 matters、deliverables、memory proposals、desk 文件与 sessions 会在下一次启动时混进用户看到的产品内容。`ASSISTANT_SESSION_CWD` 只换会话工作目录，不隔离 `sessions/` 与 `cabinet/`，因此不能作为隔离手段。

自动化 E2E（`pnpm cdp:journeys` / `pnpm walk:dirty`）本来就跑在隔离临时 home，但失败现场落在可被 `pnpm sweep` 回收的 `runtime/tmp/`，且 `walk:dirty` 失败也会删除现场；“测完就删”无法覆盖没有明确成功/失败边界的人工与 Agent 实时探针，也可能让事后才发现的 bug 失去现场。

## Decision

**测试数据与用户 dev home 物理分家。** `runtime/` 顶层新增测试专用区 `runtime/e2e/`：`home/` 是持久交互测试 home，`runs/<tool>-<stamp>-<random>/` 是每次自动化 run 的隔离 home；区根写 `.e2e-zone` marker，run 写 `.e2e-run` marker。`runtime/harness-home` 只保留给 `pnpm start` 的用户 dev 实例。

**唯一入口。** `tools/dev/e2e-world.ts` 拥有全部测试区路径、启动与清理逻辑；`pnpm e2e:ui` 复用 `start.sh` 的 prepare/setup/build/preflight 在同管线启动测试 Web，`pnpm e2e:dsh` 在该 home 跑 headless / CLI 探针，`pnpm e2e:clean` 清区。入口设置 `ASSISTANT_DSH_HOME=runtime/e2e/home`，实例账本按 `(profile, home)` 自然分账；解析到 `runtime/harness-home` 或 `runtime/e2e/` 之外即抛错（fail-closed）。测试 home 的凭据经 `resolveDshLiveCredentials` 从 dev home 只读解析、由 `stageIsolatedCredentials` 写成 0600 副本，不软链、不回写。

**成功即删、失败保留落在测试区内。** 自动化浏览器 E2E 的隔离 home 由 `createE2eRunHome` 建在 `runtime/e2e/runs/`；成功 run 删除自己的 home，失败 run 保留并在输出中打印路径。`pnpm e2e:clean --runs` 只清自动化现场，`pnpm e2e:clean` 先停 E2E 区实例再清整个区；`runtime/harness-home` 与 `runtime/state/`、`runtime/tmp/` 的既有语义不变。

**探针只读源 profile。** `stageIsolatedDevProfile` 从 dev profile 复制 package.json / 锁文件并 junction `node_modules`，缺 `@deepseek-ai/dsh-llm-replay` 时以“请先跑 `bash tools/dev/setup.sh`”blocked，不再向源 dev profile 的 `node_modules` 回写测试包链接。

**Agent 入口治理。** `pnpm start` 仍是用户说“打开看看”时的唯一入口；所有面向 Agent 的实时探针、浏览器验收与视觉检查说明改走 `pnpm e2e:ui` / `pnpm e2e:dsh`。规则正文落在 `docs/testing.md` 的测试数据边界；操作细节落在 `docs/guides/run-ops.md` §四。

## Alternatives considered

**只做 A（成功即删、失败保留）。** 否决：它约束不了没有明确起止边界的实时探针，主污染面正是这些实时会话；失败现场继续放在 `runtime/tmp/` 还会受 `pnpm sweep` 的 60 分钟窗口影响。

**在同一 dev home 内用特殊前缀 / 特殊 workspace 标记测试数据。** 否决：`ASSISTANT_SESSION_CWD` 不换 cabinet 数据根，测试 matters / deliverables 仍会出现在 dev UI；前缀靠约定而不是物理隔离，漏一次就重新污染。

**同一 home 内另建 profile 并把 sessions / storage / cabinet root 逐项改到测试目录。** 否决：要逐个插件重定向，漏一个表面就会混入；同一 home 的会话锁与共享状态也把两个世界绑在一起。

**把全部测试数据都留在 `runtime/tmp/`。** 否决：`runtime/tmp/` 的契约是“随时可回收的纯临时”，保留失败现场与持久交互测试 home 会破坏它，且 sweep 会静默删掉待查现场。

**自动清空存量 dev home 里的历史测试数据。** 否决为本决定的动作：存量内容混有无法仅凭数据区分的产品演练，销毁性操作需要用户单独确认；机制先保证不再新增污染，存量迁移/清理另行处理。

## Consequences

用户重新启动 `pnpm start` 后不会再看到测试创建的 sessions、matters、deliverables 或 memory proposals；Agent 与人的测试统一进入一个名字、路径、marker 都明显是测试专用的世界，删测试数据只需一个命令且碰不到 dev home。

代价是 `runtime/` 多一个分区、首次使用测试 home 需建 profile 并 stage 凭据（凭据副本是项目内 0600 文件，仍受 `.gitignore` 保护）；持久测试 home 会增长，靠 `pnpm e2e:clean` 显式回收。自动化失败现场保留在 `runtime/e2e/runs/`，`pnpm sweep` 不会碰它，需要时由人/Agent 主动清。既有存量 dev home 测试内容不自动迁移。

## Testing

`tests/checks/e2e-world.test.ts` 覆盖路径派生与拒绝 dev home、唯一 run home 与 marker、成功/失败清理边界、`--runs`/`--dry-run` 以及 marker 缺失拒删。实跑：`pnpm test:checks` 242/242、`pnpm typecheck` 5/5、`pnpm lint` 0 error、`pnpm dup` 0 clone；`pnpm cdp:journeys` 12/12 与 `pnpm walk:dirty` green 都经 `runtime/e2e/runs/` 的 home 运行并在成功后自动回收；`pnpm e2e:ui --fresh` 起隔离测试 Web、`pnpm e2e:clean` 清区后，`runtime/harness-home` 的 sessions / cabinet 文件指纹前后一致。`pnpm verify` 中与本次相关的文档 / note 入链门禁通过。
