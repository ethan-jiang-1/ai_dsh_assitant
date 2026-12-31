# 全仓命令参考（V2）

| 命令 | 用途 |
|---|---|
| `pnpm start` | 一键准备、构建自证、启动隔离 dev Web 并跑 preflight；缺省端口 3085（`ASSISTANT_DEV_PORT` 覆写，0 = OS 分配） |
| `pnpm e2e:ui` | 在专用测试世界 `runtime/e2e/home` 起隔离 Web（与 `start` 同一套准备 / 自证 / preflight / 实例复用；参数透传如 `--fresh`）。**Agent 验收 / 测试用这个，不碰用户 `pnpm start` 的 dev home** |
| `pnpm e2e:dsh` | 在专用测试世界 `runtime/e2e/home` 跑 DSH CLI / headless 探针（如 `pnpm e2e:dsh --profile dev-task "…"`），凭据从 dev home 只读投影 |
| `pnpm e2e:clean` | 清测试世界 `runtime/e2e/`（先停 E2E 区实例；`--runs` 只清自动化失败现场，`--dry-run` 只列）；`runtime/harness-home` 不受影响 |
| `pnpm dsh <args>` | 在隔离 `runtime/harness-home` 下运行钉住的 DSH CLI |
| `pnpm gen-paths` | 从 `vendor/dsh` 重新生成运行期 `tsconfig.tsx.json` |
| `pnpm gen-personas` | 从唯一源 `packages/dsh-smart-assistant/personas/general.md` 生成 core/headless 两份 persona YAML 标量块（`pnpm gen-personas:check` 只读检验新鲜度） |
| `pnpm docs:atlas` | 从源码 / Schema / Patch / 客户端 AST 自动生成 [`docs/reference/customization-atlas.generated.md`](customization-atlas.generated.md)（加 `pnpm docs:atlas:check` 只读检验新鲜度） |
| `pnpm ready` | 只读检查干净 clone 是否就绪：`vendor/dsh` 产物与 `packages/dsh-smart-assistant/lib/` 是否在盘；缺件立刻失败并打印 `prepare.sh` 或 `pnpm build`。不碰 `~/.dsh` |
| `pnpm typecheck` | 纯 `--noEmit` 有界并发类型检查（先运行 `vendor-artifacts` 全树就绪前置，缺 `lib/index.d.ts` / `lib/roster.d.ts` 立刻失败，再以有界池默认 `2` 并发且降权跑 `packages/dsh-smart-assistant/tsconfig.core.json` + `host` + `client` + `tests` + `scripts`，可用 `ASSISTANT_TYPECHECK_WORKERS` / `ASSISTANT_TOOL_WORKERS` 覆写；干净 clone 须先 `pnpm build` 以供 `checks/eval` 解析 `lib/` 类型） |
| `pnpm lint` | 全仓类型感知静态检查（经 `checks/verify/run-budgeted.ts` 以默认上限 `4` 线程、`GOMAXPROCS`/`RAYON_NUM_THREADS` 与 `nice=10` 运行 `oxlint --type-aware --disable-nested-config .`，含 `sonarjs` 与 `@stylistic`，可用 `ASSISTANT_TOOL_WORKERS` 覆写） |
| `pnpm lint:fix` | 自动修复全仓可修格式与静态规则问题（同 `pnpm lint` 预算封装，附加 `--fix`） |
| `pnpm lint:staged` | 对显式文件运行无类型推导极速 Lint（`oxlint --config .oxlintrc.staged.json --disable-nested-config`，供 `pre-commit` Hook 复用） |
| `pnpm dup` | 检测 `packages` `checks` `tools` `probes` 的 TypeScript 精确克隆（经 `checks/verify/run-budgeted.ts` 以默认上限 `4` worker 与 `nice=10` 运行 `jscpd --config .jscpd.json`，可用 `ASSISTANT_TOOL_WORKERS` 覆写）；`tests/` 按 `.jscpd.json` 的 `ignore` 显式排除（夹具样板，实测纳入会产生 80 处克隆） |
| `pnpm build` | 双端 `tsdown` 构建（Node ESM+DTS 打包 `src/core` + Browser CJS 模块工厂 `__ModuleLoader__.load`） |
| `pnpm clean` | 清除 `packages/dsh-smart-assistant/lib` |
| `pnpm test` | `pnpm build` + Vitest 默认全量运行（跳过 `defaultRun: false` 的 `gate-sampling` lane；默认 `max(1, min(2, floor(cores/2)))` = `2`，无条件传 `--maxWorkers` 并消毒 `VITEST_MAX_WORKERS`，幂等 `os.setPriority` 让路 `nice=10`；可用 `ASSISTANT_TEST_WORKERS` / `VITEST_MAX_WORKERS` / `ASSISTANT_TEST_NICE` 显式覆写） |
| `pnpm tdd <filter>` | 极速红绿 TDD 单文件/筛选入口（裸 Node 24 启动 `checks/test/tdd.ts`，跳过 `pnpm build` 与全仓 AST/git 预检；按目标目录分走 `core-fast` / `client-fast` / `host-fast` 三档轻量配置并校验 `vendor-artifacts.stamp.json`，缺失或过期时显式报错指引 `prepare.sh` 或使用 `--from-source` 回退） |
| `pnpm test:coverage` | `pnpm build` + Vitest 全量覆盖率报告 |
| `pnpm test:spec` | 仅跑 `spec` lane（纯核、宿主、客户端与组合单测） |
| `pnpm test:e2e` | 仅跑 `e2e` lane（裸 Node ESM 加载与运行时导出子进程校验） |
| `node checks/test/run.ts --lane live` | 仅跑 `live` lane（真模型顾问冒烟；直读 DSH 原生 `runtime/harness-home/.credentials.yaml` / `$ASSISTANT_DSH_HOME` 或 `DEEPSEEK_API_KEY`，无凭据或 `ASSISTANT_SKIP_LIVE=1` 时自跳并打印 SKIP） |
| `pnpm test:checks` | 仅跑 `checks` lane（V2 门禁负例 + bootstrap/release 纯逻辑） |
| `pnpm test:gate-sampling` | 仅跑 `gate-sampling` lane（`tests/checks/gate-sampling.test.ts` 全量端到端 `probe:gates` 采样负控，纳入 `pnpm check:ci`） |
| `node checks/test/run.ts --repeat 3 [--shuffle] <filters...>` | 显式 opt-in 的 flake 与顺序依赖诊断：连跑 N 次并输出 first-attempt、`pass^k`、flaky/always-failed 与缺报告轮次；`--shuffle` 透传 `--sequence.shuffle`；任一轮失败仍非零，默认 `pnpm test` 仍单跑且 retry=0。失败时保留 Vitest JSON 报告或崩溃兜底 `worker-crash-attempt-N.json`（CI 失败时上传 `vitest-failure-report` 与 `cdp-failure-evidence` artifact） |
| `pnpm verify` | 跑全量 V2 精兵门禁（总表见 `docs/policy.md`） |
| `pnpm verify:fast` | 跳过慢速重建门禁的快速校验 |
| `pnpm verify-notes-archive` | 只读校验 `notes/archived/manifest.json` 封条；加 `--write` 先证明旧封条仍匹配再追加新文件哈希 |
| `pnpm check` | 收尾地板：`build` → `typecheck` → `lint` → `dup` → 车道语法校验（`--list`） → 全量 Vitest（不含 `gate-sampling` lane） → `verify` |
| `pnpm check:quick` | 便宜门禁预检：`build` → `typecheck` → `lint` → `dup` → `verify:fast` → 车道语法校验（`--list`）；不进 Vitest 全量，迭代中先跑它再进 `pnpm check` |
| `pnpm check:ci` | CI 阻塞地板（与 `.github/workflows/ci.yml` 同一份清单，CI 只调它）：`prepare` → `vendor-artifacts` → `check` → `test:gate-sampling` → `setup` → `cdp:journeys` → `walk:dirty` → `pack-parity` → `release-smoke` → `upgrade-smoke`。**不要把它命名为 `ci`**：`pnpm ci` 是 pnpm 内建的 `clean-install`，会静默跑成一次安装 |
| `pnpm check:ui` | 前端改动的单条最小验证地板：`build` → `tests/client` spec → `verify:fast` → `cdp:journeys` → `walk:dirty` |
| `pnpm e2e` | **最快 E2E 地板（~27s）**：`build` + `cdp:journeys` 的 12 条真浏览器冻结旅程（DOM + 磁盘 + 会话账本）。改动客户端后先跑这条 |
| `pnpm e2e:full` | `pnpm check:ui` 的别名（~100s）：+ client spec 车道 + `verify:fast` + `walk:dirty` 6 视口几何。改布局/样式时跑 |
| `pnpm e2e:release` | 发布面 9 条检查串行（~66s）：`dist-freshness` · `pack-parity` · `release-smoke` · `install-parity` · `standalone-smoke` · `bootstrap-guards-smoke` · `web-install-smoke` · `install-resilience-smoke` · `upgrade-smoke`。发版前跑 |
| `pnpm preflight <url>` | 对运行中 Web 实例做 token、combo classic-script、boot graph 与 boot 主题契约预检，并打印一行 `theme:` 指明本页跟随浏览器还是被固定成单一配色 |
| `pnpm shots <url>` | 对运行中 Web 实例执行无头 Chrome CDP 截图与交互取证 |
| `pnpm walk <url>` | 以用户视角走查运行中 Web 实例的全部一级面板与伴随页签，输出截图集与滚动/CSS/遮挡/报错体检报告 |
| `pnpm walk:dirty` | 在 `runtime/e2e/runs/` 的隔离 home 预埋脏态（逾期/作废承诺、不可信冲突、待确认专事、审计流水、边界交付物）自起 Web 并跑全屏物理走查（5 视口含 `720×450`）与 UI↔落盘交互绊线（CI 阻塞门；成功删现场，失败保留并打印路径） |
| `pnpm cdp:journeys` | 无真实 API Key 回放模式下在 `runtime/e2e/runs/` 的隔离 home 起 Web 并跑 12 条冻结 CDP 关键旅程（J1–J12，含 `Page.reload()`、Brand/快捷键护栏与后台轮询，同验 UI DOM 与磁盘落盘；成功删现场，失败保留并打印路径） |
| `pnpm eval` | Opt-in 生产 Agent 行为与蜕变评测闭环（`checks/eval/run.ts`，支持 `--mode replay\|noop\|live`、`--clause <AB-n[,...]>`、`--metamorphic`、`--baseline`、`--gate-mode superiority\|non-inferiority`、`--audit-only`） |
| `pnpm eval:sample` | 只读确定性人工抽验 CLI（`checks/eval/sample.ts`，从 `*.transcripts.jsonl` 按种子抽样并渲染 `checks/eval/human-sampling-checklist.md` 五问骨架；缺文件或空文件以 exit 1 报错） |
| `pnpm diagnose` | 解析运行态会话 `.jsonl(.zstd)`、`matters.json` 与 `dispatches.json` 生成 V5 诊断与性能摘要（加 `--live` 查活态进程、`session.lock` 与黑匣子） |
| `pnpm dev:probe` | 跨 DSH 插件仓通用的活态 dev Tab 现场一瞬查（`tools/dev/dev-tab-probe.ts`，支持 `--repo`/`--home`/`--json`） |
| `pnpm export-dist` | `pnpm pack` 导出 `_dist/` tarball、校验和、独立 `bootstrap.mjs`、《安装手册》与 `.build.json` 新鲜度侧车 |
| `pnpm dist-freshness` | 校验 `_dist` tarball 的 build record `sourceHash` 与当前随包输入一致且 `sha256` 匹配；`commit`/`dirty` 仅作人读追溯；无本地 tarball（干净 clone / CI）时显式 skip |
| `pnpm vendor-artifacts` | 环境前置单一正本判定：读 `vendor/dsh/pnpm-workspace.yaml` 校验 `deps` / `main` / `types` / `bin` / 非通配条件 `exports` / `web-dist` 与本机 `node-api` 二进制；缺失具名报「环境缺口，不是代码回归」 |
| `pnpm publish-release` | 发版预检（加 `--publish` 执行真发布到 npm） |
| `pnpm market` | 从已发布包生成市场索引元数据 |
| `pnpm release-smoke` | 干净临时 home 打包与 headless/web 安装组合与真启动冒烟 |
| `pnpm install-parity` | tarball 形状与干净 web profile 零 patch 组合对等验证 |
| `pnpm upgrade-smoke` | 升级、卸载与 `--cleanup-legacy` 数据边界冒烟 |
| `pnpm web-install-smoke` | 标准 Web profile 安装、真浏览器 client boot 与运行中升级冒烟 |
| `pnpm install-resilience-smoke` | 并发安装加锁串行化与损坏包重试恢复测试 |
| `pnpm standalone-smoke` | 独立目录 `bootstrap.mjs` 起停与搬家修复冒烟 |
| `pnpm bootstrap-guards-smoke` | `bootstrap.mjs` 非法参数、保留 profile 与 pnpm 版本下限守卫冒烟 |
| `pnpm pnpm-matrix` | pnpm 版本下界（10.6+）安装与低版本拒绝矩阵测试 |
| `pnpm compat-matrix` | 指定版本 `dsh` CLI 的安装接受/拒绝兼容矩阵测试 |
| `pnpm pack-parity` | 验证 `pnpm pack` 与 `npm pack` 文件集合、非 manifest 字节及规范化清单一致性；npm 探头显式设 `DSH_ALLOW_NPM_PACK=1` 穿过 `prepack` 硬闸 |
| `pnpm sync-dsh -- --tag <tag> --confirm-human-sync` | **仅限人类明确、确定性、显性化要求后使用**：唯一允许调整只读 `vendor/dsh` submodule 钉位的上游同步命令（须洁净树与人类确认标志） |
| `pnpm install-hooks` | 检查、安装或卸载可选本地 Git `pre-commit`（`git diff --cached --check` + staged `oxlint --fix` + `vendor/dsh` 保护）与 `pre-push` 防线（`-- --install` / `-- --uninstall` / `-- --check`） |
| `pnpm cabinet:validate [path]` | 静态校验幕僚蓝图包（默认 `packs/executive-cabinet`）或运行态 `<cabinetHome>` 的组织、能力、知识库与路由契约完整性 |
| `pnpm cabinet:inspect [path]` | 透视打印幕僚编队分组、席位档位、能力、知识库、技能、例程与路由摘要（加 `--json` 输出结构化 JSON） |
| `pnpm cabinet:preview-prompt <seatId> [path]` | 零成本预览指定席位最终组装的 Tier Persona、冻结热记忆头（`cabinet:brain`）、有效工具、过滤后技能、知识集合、元数据口径与确定性钩子（支持 `--role` 与 `--json`） |
| `pnpm cabinet:init-pack -- --id <packId> [dir]` | 生成自包含自定义蓝图包骨架（`pack.yaml` + `USER.md` + `desk/README.md` + `shared/*` + 初始主理人席位） |
| `pnpm cabinet:init-seat -- --id <seatId> [--pack dir]` | 在指定蓝图包内生成新席位骨架（`advisors/<id>/{seat.yaml,SOUL.md,MEMORY.md}`）并自动追加进 `pack.yaml.seats` |
| `pnpm cabinet:export-seat <home> <seatId> <outDir>` | 安全导出可移植席位包（剥离 `MEMORY.md`、会话 ID、本机挂载与机密知识库） |
| `pnpm cabinet:import-seat <home> <pkgDir> [--id X]` | 校验并导入可移植席位包（拒绝软链/私有记忆泄漏，自动接入主理人名册） |
| `pnpm cabinet:upgrade-preview <home> [packDir]` | 基于 `.pack-lock.json` 预览 3-way 蓝图包升级差异（不覆盖用户定制、不复生已删席位） |
| `pnpm sweep` | 分级巡检/清理 `runtime/tmp/` 与 `runtime/reports/evals/`（加 `--apply`、`--scratch`、`--all-tmp`、`--reports`） |
| `pnpm backlog:gc` | `_backlog/_archive/` 三层物理代谢 GC（默认 `--dry-run`；`--apply` 落盘并写 `_backlog/_archive/ledger.json`，`--include-research` 处理超期调研，`--sync-readmes` 只同步归档索引，`suspended_*` 与 `notes/` 豁免） |
| `pnpm backlog:history` | 只读查询 L1 `ledger.json`（`--list`）或按编号/slug 从 L0 工作树或 L2 Git 历史按需还原已出树卡片（`BUG-<id>` / `<slug>`，支持 `--file` / `--path-only`） |
| `pnpm backlog:open-bug` | 单入口开缺陷卡：只读校核 `Next BUG ID` 与 `ledger.json` 水位线、强制已注册 `classes:`、`wx` 独占写入合规骨架并原子更新 `_backlog/bugs/README.md`（支持 `--dry-run`） |
| `pnpm backlog:close-bug -- BUG-NNN` | 单入口收口缺陷卡：验证 `修复落地` + `审查：`/`去向：` + 非空 `## 修好定义` 后，同一次操作翻 frontmatter + 状态行为 `已修`、搬进 `_archive/fixed_bugs/` 并改两处索引；`--dry-run` 只验证，重复调用幂等 |
| `pnpm repair-vendor` | 修复损坏或缺失的 `vendor/dsh` 本地构建产物 |
| `pnpm probe:live` | 隔离 `runtime/e2e/home` 一键无头实机探针与纯 Node 多帧 `.jsonl.zstd` 解包统计（`--inspect <log>` 离线解包，`--dry-run` 仅预览路径） |
| `pnpm probe:gates` | 闸门反向对照：在一次性克隆里按 [`gate-probes.baseline.json`](../../tools/maintenance/gate-probes.baseline.json) 注入门内缺陷，验证目标门**能被抓住**（覆盖全量 Gate 1–16；Gate 7a 双端 `tsdown` 重建由 `pnpm verify` 与 core 单测兜底，详见 [`tools/maintenance/README.md`](../../tools/maintenance/README.md)） |
