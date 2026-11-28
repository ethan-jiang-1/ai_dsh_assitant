# AGENTS.md —— 本 repo 的常驻规则与入口链（V2）

> 给代码维护 Agent 的常驻开工指南：V2 架构入口、布局归属、启动命令与九条硬规则。
> **身份边界**：你是**本仓库的维护工程师**，不是运行态幕僚角色。

## 这是什么 & 3 步开工路径

本仓是 DSH **V2 发行版** `dsh-smart-assistant`（`Option 5 + 3` 可配桌面幕僚团）：
- **零 DSH 依赖纯核** [`packages/cabinet-core/`](packages/cabinet-core/package.json)（`private: true`，零 `@deepseek-ai/*` 导入、运行时零示范席位硬编码），构建期由 Node `tsdown` 自闭内联进外层分发包；
- **极薄 DSH 适配层** [`packages/dsh-smart-assistant/`](packages/dsh-smart-assistant/AGENTS.md)（包名不变，升 `0.2.0`）：拆为通用 `cabinet-host` + Web 专有 `cabinet-roster`，保留原生 `ui-sidebar` / `ui-workspace`，提供三档物理隔离能力预设（`cabinet-general` / `cabinet-external` / `cabinet-sealed`）；
- **规矩硬守、席位声明式可配**：1 席 = 1 原生根会话，默认 4 席示范模板仅住 `seeds/default-showcase/`；数据目录默认 `<dshHome>/cabinet/`，干净工作台默认 `<cabinetHome>/desk/`，路径与内容全程可调。

**维护仓库 3 步最小路径**：
1. 读 [`docs/architecture.md`](docs/architecture.md)（V2 分层与组合）与 [`docs/README.md`](docs/README.md)（全仓文档路由地图）；
2. 改代码读 [`packages/dsh-smart-assistant/AGENTS.md`](packages/dsh-smart-assistant/AGENTS.md) 及 4 份薄合同（[`product.md`](docs/contracts/product.md) · [`presets.md`](docs/contracts/presets.md) · [`security.md`](docs/contracts/security.md) · [`data-model.md`](docs/contracts/data-model.md)）；
3. 改完按 [`docs/testing.md`](docs/testing.md) 跑最小证据，收尾跑 `pnpm check`。

## 仓库布局（改动前先认领 owner 面）

| 路径 | 是什么 | 谁能改 |
|---|---|---|
| [`packages/cabinet-core/`](packages/cabinet-core/package.json) | 零 `@deepseek-ai/*` 依赖纯核（`safety/` · `verify/` · `roster/` · `brain/` · `ifc/`） | 领域纯核、安全与核验动这里 |
| [`packages/dsh-smart-assistant/`](packages/dsh-smart-assistant/AGENTS.md) | 极薄 DSH 分发包（`cabinet-host` · `cabinet-roster` · `src/host/` · `src/client/` · `seeds/` · `cordis.patch.yml` · `presets/`） | 宿主适配、客户端槽位、组合与技能动这里 |
| [`docs/`](docs/README.md) | 人机共读现态主干（`contracts/` · `guides/` · `reference/` · `decisions.md` · `policy.md` · `testing.md`） | 现行契约与指南进这里（禁回链 `_backlog/`） |
| [`notes/`](notes/README.md) | 持久决策理由与负知识（`proposed/` · `implemented/` · `archived/` · `rejected/`） | 提案与负知识复盘进这里 |
| [`_backlog/`](_backlog/AGENTS.md) | 推敲与切片台账（`issues/` · `bugs/` · `research/` · `methods/` · `_archive/`） | 活跃收口卡、缺陷与调研进这里 |
| [`tests/`](tests/README.md) | 全仓 Vitest 测试根（`core/` · `host/` · `client/` · `composition/` · `checks/`） | 单元、对抗与门禁负例测试动这里 |
| [`checks/`](checks/README.md) | 16 条精兵机械门禁（`gates/` · `verify/`）、测试跑器（`test/`）与发布验包（`release/`） | 门禁与只读验收动这里 |
| [`probes/`](probes/README.md) | 浏览器 preflight 与 CDP 取证（`probes/cdp/`） | 浏览器预检与取证动这里 |
| [`tools/`](tools/README.md) | 隔离开发启动（`dev/`）、路径生成（`build/`）、维护（`maintenance/`）、导出发布（`release/`） | 启动与发布脚本动这里 |
| [`vendor/`](vendor/README.md) | 钉住外部源码 `vendor/dsh/`（submodule，只读） | **永不手改**；升级仅走 `pnpm sync-dsh` |
| `_dist/` | `pnpm export-dist` 产出（tarball 忽略，跟踪《安装手册》） | 由脚本生成，不手改 |
| `.agents/skills/` | 开发用 Skill 根（`.claude/skills` 软链指向此处） | 开发技能动这里 |

- `CLAUDE.md` 是 `AGENTS.md` 的 symlink，`.claude/skills` 是 `.agents/skills` 的 symlink。
- **语言分工**：人读文档（`docs/`、`notes/`、`AGENTS.md`）用中文；模型可见内容（`presets/assistant/skills/`、工具 description）用英文。

## 最小命令表

```sh
pnpm start   # 隔离 dev home 起 Web，preflight 绿才交 URL（--fresh 强制新起）
```

手工五步（首次克隆）：

```sh
git submodule update --init                 # ⓪ 拉起 vendor/dsh
pnpm install                                # ① 依赖
bash tools/dev/prepare.sh                   # ② 补 vendor/dsh 产物
bash tools/dev/setup.sh                     # ③ 建 dev / dev-task profile
pnpm dsh --profile dev --port 0 --no-open   # ④ Web（headless 用 --profile dev-task）
```

日常四条与收尾地板：

```sh
pnpm build      # 双端 tsdown（Node 内联 cabinet-core + Browser classic-script）
pnpm typecheck  # 纯 --noEmit，绝不污染 lib/
pnpm test       # build + Vitest 全量
pnpm verify     # 16 条 V2 精兵门禁
pnpm check      # typecheck → test → verify
```

完整命令清单见 [`docs/reference/commands.md`](docs/reference/commands.md)。

## 九条硬规则

1. **双 home**：`pnpm dsh`（`tools/dev/dsh.mjs`）永远强制 `DSH_HOME=<repo>/runtime/harness-home`（显式出口 `ASSISTANT_DSH_HOME`），绝不碰日用 `~/.dsh`。
2. **探索路由**：平台事实读钉住的 `vendor/dsh` 源码；查组合用 `pnpm dsh --profile dev --dump-config`；搜代码用 `git grep`（排除 `runtime/`、`lib/`）。
3. **窄证据与干净提交**：垂直切片交付（代码 + 测试 + 合同同 diff）；报告只列真跑过的命令；提交只 `git add` 本次改动路径（严禁 `git add -A`）。
4. **物理分层与零硬编码**：`cabinet-core` 零 `@deepseek-ai/*` 依赖；核心运行时零示范席位 ID 硬编码；严禁禁用原生 `ui-sidebar`；遵守 4 条 DSH 跨版本护栏。
5. **轮内任务面**：复杂任务先呈批再动手，实施期维护活 checklist。
6. **步步为营，死路回退**：每阶段达标即落提交锚点；死路回退并留负知识 note，不留半成品。
7. **生态只借思路，不装重包**：核心 4 支柱零第三方包、零非闭包实验包硬依赖。
8. **临时文件只落 `runtime/tmp/`**：所有脚本、夹具与 scratch 产物一律落 `runtime/tmp/<用途>/`（通过 `tools/dev/tmp.mjs`）。
9. **入库边界**：构建产物 `lib/`、运行态 `runtime/`、凭据 `.env.local`、tarball `*.tgz` 一律 `.gitignore`；已被证伪或取代的旧代码与死文档不滞留 HEAD。
