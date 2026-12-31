# 运行与排障手册（V2）

## 一、日常起停

```sh
pnpm start                # 自动复用健康实例（或新起）；缺省 3085；preflight 绿才交 URL
pnpm start -- --fresh     # 强制新起实例
ASSISTANT_DEV_PORT=3090 pnpm start   # 换端口；0 = 让 OS 分配
pnpm sweep                # 预览 runtime/tmp/ 过期临时文件（加 --apply 清理）
```

`pnpm start` 的缺省端口是 3085（`ASSISTANT_DEV_PORT` 覆写，`0` = OS 分配）；端口进实例账本的
launch args，换口不会复用旧口实例。`pnpm start -- --port N` 不生效（启动器末尾追加自己的
`--port`，Commander 取最后值）。`pnpm e2e:ui` 默认 `ASSISTANT_DEV_PORT=0`，不占 3085。

> **测试 / 验收不要用 `pnpm start`**：Agent 或人做浏览器与 headless 验收时用 `pnpm e2e:ui`（Web）或 `pnpm e2e:dsh`（CLI 探针）。它们使用专用测试世界 `runtime/e2e/`，不碰用户 `pnpm start` 的 dev home；自动化 run 成功即回收、失败保留现场。清测试数据用 `pnpm e2e:clean`（`--runs` 只清自动化现场，`--dry-run` 只列）。设计与取舍见 [E2E 测试世界 Agent Note](../../notes/implemented/testing/2026-12-16-e2e-test-world-isolation.md)。

停止后台交接的实例：执行 `pnpm start` 打印的 `kill -TERM -- -<pid>`（负 pid 连同进程组一并收回）。
交接块第一行是 `URL: …`（脚本可直接 `pnpm start | grep '^URL: '` 取）。
交接块还有一行「外观：…」，取自 preflight 的 `theme:` 结论：`跟随浏览器` 表示本页按 `prefers-color-scheme` 走；`固定 light/dark` 表示该 profile 存了一条显式外观偏好，本页不会跟随浏览器（恢复见 §三）。

## 二、三档原生观测与现场还原排障

> 设计理由与原生观测选型见 [运行态留痕与三档原生观测](../../notes/implemented/feature/2026-11-29-native-runtime-observability-and-diagnostics.md)。

1. **第零档 · 活态 dev Tab 现场一瞬查（1 秒，专为「刚启动的浏览器 Tab 出错切回来问」场景）**：
   - 开发态 `pnpm start` 自动通过 `tools/dev/overlays/profile-patch-dev.yml` 挂载零业务耦合黑匣子 `@dsh-dev/tab-diag`（在 Tab 标题加 `[dev:<port>]` 标记，实时收集前端 Toast/`role="alert"`、HTTP `>= 400`、`window.error` 与宿主全子系统 `WARN`/`ERROR` 到 `<DSH_HOME>/logs/dev-blackbox.jsonl`）；
   - 终端执行一条命令即得「账本 vs 真实活进程对照（标出账本外幽灵进程）+ `session.lock` 持锁归属与冲突警告 + 浏览器黑匣子快照 + 最近会话与 `server.log` 尾部」：
     ```sh
     pnpm diagnose --live                   # 或：pnpm dev:probe [--json]
     ```
2. **第一档 · 现场秒查（5 秒，零消耗 Token）**：
   - 在 `--debug`（`diagnosticsCommand: true`；发行默认关闭）下，会话内输入 `/cabinet-diagnostics`（支持 `status` / `inspect` / `dispatches` / `taint` / `logs [n]`），实时查看工作台目录、席位绑定、在途/中断异步派单、Lite-IFC 污点、`memoryRev`、收件箱状态与常驻 Cordis exporter 捕获的最近 `cabinet:*` 宿主日志（内存环 + `<DSH_HOME>/logs/cabinet-host.log` 回退）；
   - 核对实际挂载行与三档预设：产品组合默认隐藏原生插件页（`ui-plugin-manager` 等覆盖行），开发态请用 `pnpm dev:probe` 或 `pnpm dsh --profile dev --dump-config` 核查。
3. **第二档 · 开发态实时深潜（仅 `--debug`，不污染产品包）**：
   - 使用 dev-only 调试 overlay 启动，解禁原生 `ui-trajectory`、开启 `diagnosticsCommand`，并借用 DSH 官方开发者工具三件套（`experimental-inspector`、`session-inspector`、`client-ui-stats`；因 `captureFetch: true` 明文抓取请求头与正文，本档不进常规 `pnpm start`，且常规 `pnpm start` 不会复用本档实例）：
     ```sh
     pnpm start -- --debug
     ```
   - 在原生 **Trajectory** 页签看每步 TTFT / Decode / Tool 泳道与累计 Token；在 **Statistics**（`client-ui-stats`）看逐 turn/step 上下文体积、首 token 延迟与缓存命中；在右侧栏 **Session Inspector** 过滤 `plugin:cabinet/`、`command/`、`approval/` 并与气泡双向定位；按 `Cmd/Ctrl+Shift+.` 打开底部内嵌 NodeJS Inspector 查 Cordis Fiber 与 Host Fetch。
4. **第三档 · 离线多席复盘与现场还原（10 秒，纯只读）**：
   - 产品组合已禁用原生 `/export`（`session-log-download`），直接在终端运行离线多席诊断探针（默认只读隔离 `runtime/harness-home`，绝不隐式碰 `~/.dsh`；显式 `--home <dir>` 可指向任意隔离目录或解包目录）：
     ```sh
     pnpm diagnose                          # 单会话指标、原生命令与 plugin:cabinet/* 摘要
     pnpm diagnose --cabinet                # 展开主理人 + 专事 + 被委派专席 + 子代理联邦总账、派单时间线、V3+V5 共 13 类反模式体检与日志切片
     pnpm diagnose --cabinet --json         # 机器可读 JSON（供 Agent/脚本二次分析）
     ```

## 三、常见排障

| 现象 | 原因与处理 |
|---|---|
| `pnpm verify` 报 Gate 7 `lib/` 陈旧 | 改了 `src/` 未重建：执行 `pnpm build` |
| `pnpm verify` 报 Gate 12 发布闭合失败 | 检查 `lib/` 相对导入目标是否真实存在且落入 `package.json` `files[]` 发布闭合；`src/` 越出包界或依赖 `vendor/` 同样报红 |
| `dev-task` 报 pending 服务 | 检查 `packages/dsh-smart-assistant/headless.patch.yml` 是否将 `cabinet-roster` 置为 `disabled: true` |
| 旧 V1 profile 升级后报 `agent-preset/not-found` | 运行 `bash tools/dev/setup.sh`（dev）或 `node packages/dsh-smart-assistant/bootstrap.mjs --cleanup-legacy` 清理旧 `selectedDefault: assistant` |
| 界面不跟随浏览器深浅色（深色浏览器里仍是浅色） | 该 profile 的 `cordis.patch.yml` 存了一条显式外观偏好（`ui-theme` 的 `preference: light`/`dark`），它会一比一压过 `prefers-color-scheme`；交接块「外观：」与 preflight 的 `theme:` 行会说明这一点。在 Settings → 外观 选「跟随系统」即回到跟随——这是持久化选择，不是启动参数 |
| 启动/巡检弹出 danger-full-access 授权卡 | 多用了 `plugin_manager` 巡检（含 `list_plugins`）：DSH 对这个工具的每个 action 都先做 danger-full-access 提权（平台行为，非本插件）。启动/重启只走 `pnpm start`，挂载状态看交接的 `pluginInventory` 行、`pnpm dev:probe`、`cordis_inspect` 或 profile 文件；细节见 [`dev-startup`](../../.agents/skills/dev-startup/SKILL.md) |
| 3085 已被别的进程占用 | `pnpm start` 会起不来（DSH 报端口占用）。用 `ASSISTANT_DEV_PORT=<空闲端口> pnpm start` 换口；别占 3080（DSH web 缺省）或 3083（deep-research run 通道） |
| `vendor/dsh` 产物缺失导致起不来 | 执行 `bash tools/dev/prepare.sh`（或 `pnpm repair-vendor`） |
| `pnpm typecheck` / `pnpm ready` 报缺 `lib/` | 干净 clone 尚未 `pnpm build`：执行 `pnpm build` 后再跑。`pnpm ready` 只读检查 vendor 产物与本包 `lib/`，不碰 `~/.dsh` |
| `dsh plugin add` 报 `ERR_PNPM_UNEXPECTED_STORE` | profile 的 `node_modules` 记录的 pnpm store 与 `setup.sh` 钉的 `<repo>/.pnpm-store` 不一致（例如上一次装来自全局 store）。`bash tools/dev/setup.sh` 重装前会自动 `pnpm install --force --config.store-dir=<repo>/.pnpm-store` 对齐；手工修法同上 |

## 四、`runtime/` 目录布局与清扫规程

`runtime/` 全量被 `.gitignore` 忽略，按生命周期严格划分为 5 个顶层分区（前四个的布局与清扫决策见 [Agent Note](../../notes/implemented/process/2026-12-03-runtime-layout-and-sweep-governance.md)，测试世界的决策见 [Agent Note](../../notes/implemented/testing/2026-12-16-e2e-test-world-isolation.md)）：

| 顶层目录 | 定位 | 所有者 | 清理策略 |
|---|---|---|---|
| `runtime/harness-home/` | 隔离 Dev Home（profiles、凭据、sessions、`cabinet/`） | `tools/dev/setup.sh`、`pnpm dsh` | 持久态；`pnpm sweep` 永不碰，需要复位时重建 profile 或显式清理 |
| `runtime/e2e/` | 测试世界：`home/`（交互测试 home）与 `runs/`（自动化 run 隔离 home） | `tools/dev/e2e-world.ts`（`pnpm e2e:ui` / `e2e:dsh` / E2E probes） | 测试专用持久区；`pnpm sweep` 不碰；`pnpm e2e:clean` 整区清（先停该区实例），`--runs` 只清失败现场；非测试用途绝不写入 |
| `runtime/state/` | 运行中控制面账本（`start/instance-*.json`、`server.log`） | `tools/dev/start.sh`、`tools/dev/instance.ts` | 活态控制面；由启停脚本自管 |
| `runtime/reports/` | 可审阅离线报告（`evals/*.json`、`coverage/`） | `pnpm eval`、`pnpm test:coverage` | 通过 `pnpm sweep --reports [--keep-reports 5] --apply` 按最新份数轮替 |
| `runtime/tmp/` | 纯临时、可随时回收的 scratch 根 | `tools/dev/tmp.ts`、测试、探针 | 全部可由 `pnpm sweep` 回收 |

`runtime/tmp/` 内部只允许两类目录，**禁止直接往 `runtime/tmp/` 根部丢散装 `.log`/`.txt` 文件或随机名目录**：

- **固定工具槽**（登记于 [`tools/dev/tmp.ts`](../../tools/dev/tmp.ts) `RUNTIME_TMP_BUCKETS`，Gate 10 禁止脚本绕过手拼）：`vitest/`（测试 `TMPDIR` 与 worker home）、`host/`（`pnpm dsh` `TMPDIR`）、`build-check/`、`verify-bundle/`、`gate-probes/`、`cdp/`（`chrome-profile/`、`shots/`、`ux-walk/` 等）、`release/`、`work/`（不透明行为运行工作区）、`npm-cache/`；
- **手工 / Agent 临时排查槽**：`runtime/tmp/scratch/<topic>/`（脚本里通过 `scratchDir('<topic>')` 获取）。

日常清扫套路：

```sh
pnpm sweep                                    # 默认 dry-run，预览各槽位可回收项与 lsof 占用提示
pnpm sweep --apply                            # 常规清扫（保护窗默认 60 分钟 + lsof fail-closed）
pnpm sweep --scratch --apply                  # 只清 scratch/ 与根层误放散文件，不动工具槽
pnpm sweep --all-tmp --apply                  # 大扫除（保护窗归零，仅保留 lsof 活句柄目录）
pnpm sweep --reports --keep-reports 5 --apply # 仅保留最新 5 份 runtime/reports/evals/ 报告
pnpm e2e:clean                                # 清整个测试世界 runtime/e2e/（先停该区实例；不动 dev home）
pnpm e2e:clean --runs                         # 只清自动化失败现场 runtime/e2e/runs/
pnpm e2e:clean --dry-run                      # 只列将删目标
```

`runtime/e2e/runs/` 里的 home 由 `pnpm cdp:journeys` / `pnpm walk:dirty` 等自动化入口创建：成功 run 自动删除、失败 run 保留并在输出里打印绝对路径，供人/Agent 还原现场。`pnpm e2e:ui` 起的持久测试 home 位于 `runtime/e2e/home/`，与用户 dev home 物理分离，随时可 `pnpm e2e:clean` 整区清掉。
