# dsh-smart-assistant（V2 · 桌面个人幕僚团）

基于 [DSH（DeepSeek Harness）](vendor/UPSTREAM.md) 构建的可配置桌面个人幕僚团发行版（`Option 5 + 3`）：

- **原生清爽、席位可配可复制**：完整保留 DSH 原生 `ui-sidebar` 与 `ui-workspace`，1 席 = 1 原生根会话；规矩由代码硬守，席位由配置/目录驱动（默认 4 席高管示范模板，零代码改名、调整、安全克隆与扩充）。
- **三档物理能力隔离拆散致命三要素**：
  - `cabinet-general`（综合协调）：受控 `session_recall`、原生定时日程、按声明单跳请托；
  - `cabinet-external`（情报外联）：物理无 Shell、无跨会话检索，纯同步读围栏隔离机密目录与凭据；
  - `cabinet-sealed`（内密核算）：物理无外网工具、默认无通用 Shell，本地确定性算术核验。
- **物理分层与发包自闭**：零 DSH 依赖纯核住 `packages/dsh-smart-assistant/src/core/`（目录接缝），构建期由 `tsdown` 完整自闭打包进同包的 `lib/`；对外仍是唯一分发包 `packages/dsh-smart-assistant/`，除 `yaml` 外零运行时 npm 依赖。

## 快速开始（仓内隔离开发）

> 运行前提：Node `^24.22.3 || >=26.13.1`（对齐当前钉位 `vendor/dsh` `dsh-v0.3.0-rc.4`；Node 22 不满足门槛）、pnpm `>=10.6.0`。
> 仓根 `.nvmrc` 钉 `24`：交互 shell 里先 `nvm use`。**非交互 shell（CI run 步骤、agent 的一次性 `bash -c`）里 `nvm` 是个 shell 函数、根本不存在**，所以 `pnpm start` / `prepare` / `setup` 会经 `tools/dev/env.sh` 自己挑 Node 24（先 source `$NVM_DIR/nvm.sh` 再 `nvm use`，退而把 `~/.nvm/versions/node/v24*/bin` 里最高的一个前插 PATH），挑不到才拒绝并打印一条**可原样执行**的命令。`pnpm install` 不替父进程改 PATH（子进程改不到），低于下界直接拒绝并给同一条命令；`pnpm verify` 的 Gate 6 同样会报红——这是刻意的，因为 Node 22 上的其余门禁结论不具代表性。
> CDP 预检与 `pnpm check:ci` 的冻结旅程需要本机 Chrome 或 Edge；装在非默认路径时用 `DSH_PROBE_CHROME=/path/to/chrome` 指定（缓存与报告落 `runtime/tmp/cdp/`）。

```sh
nvm use         # 按 .nvmrc 切到 Node 24（Node 22 会让 Gate 6 报红）
git submodule update --init
pnpm install
pnpm start      # 自动 prepare → setup → build → 启动隔离 dev Web → preflight 绿灯交 URL
```

> 测试与探针数据只住 `runtime/e2e/`：Agent 做浏览器 / headless 验证用 `pnpm e2e:ui` / `pnpm e2e:dsh`，`pnpm start` 始终是用户自己的 dev 实例；`pnpm e2e:clean` 一条命令清测试区（`--runs` 只清自动化失败现场）。

## 常用验证命令

> 首次克隆跑 `pnpm typecheck` / `pnpm check` 前，请先执行一次 `bash tools/dev/prepare.sh`（或直接跑一次 `pnpm start` 自动准备 `vendor/dsh` 声明与运行产物）。`pnpm typecheck` 需要已构建的 `lib/`（`checks/eval` 的类型来自产物），干净 clone 请先 `pnpm build` 一次；`pnpm check` 已自带 `build` 前置，无需手跑。

```sh
pnpm typecheck  # 纯 --noEmit（core + 包 host/client + tests + scripts）
pnpm build      # 双端 tsdown 构建（Node ESM+DTS 自闭打包 src/core + Browser classic-script 模块工厂）
pnpm test       # build + 全量测试（checks + spec + e2e + live，live 缺 Key 显式自跳）
pnpm verify     # V2 精兵机械门禁（清单见 docs/policy.md）
pnpm check:quick # 便宜门禁预检：build → typecheck → lint → dup → verify:fast → 车道语法（不进全量 Vitest）
pnpm check      # 本地收尾地板：build → typecheck → lint → dup → 车道语法 → test → verify
pnpm check:ci   # CI 阻塞地板（本地 check + 门禁负控 + 真旅程 + 装包冒烟；组成见 docs/reference/commands.md）
```

## 导航

- 维护者入口规则：[AGENTS.md](AGENTS.md)
- 文档总地图：[docs/README.md](docs/README.md)
- V2 架构总览：[docs/architecture.md](docs/architecture.md)
- 决策理由与备选：[notes/README.md](notes/README.md)
- 发行版使用与安装说明：[packages/dsh-smart-assistant/README.md](packages/dsh-smart-assistant/README.md) · [_dist/安装手册.md](_dist/安装手册.md)
- 已否决路线与防复犯标本：[notes/rejected/AGENTS.md](notes/rejected/AGENTS.md) · [V1 切代复盘](notes/rejected/architecture/2026-11-27-v1-pivot.md)
