# AGENTS.md —— 本 repo 的常驻规则与入口链（V2）

> 给代码维护 Agent 的常驻开工指南：V2 架构入口、布局归属、启动命令与十一条硬规则。
> **身份边界**：你是**本仓库的维护工程师**，不是运行态幕僚角色。

## 这是什么 & 3 步开工路径

本仓是 DSH **V2 发行版** `dsh-smart-assistant`（`Option 5 + 3` 可配桌面幕僚团）：
- **零 DSH 依赖纯核** [`packages/dsh-smart-assistant/src/core/`](packages/dsh-smart-assistant/src/core/)（零 `@deepseek-ai/*` 导入、运行时零示范席位硬编码，目录接缝 + barrel 纪律），构建期由 Node `tsdown` 自闭打包进 `lib/`；
- **极薄 DSH 适配层** [`packages/dsh-smart-assistant/`](packages/dsh-smart-assistant/AGENTS.md)（包名不变，`0.3.3`）：拆为通用 `cabinet-host` + Web 专有 `cabinet-roster`，保留原生 `ui-sidebar` / `ui-workspace`，提供三档物理隔离能力预设（`cabinet-general` / `cabinet-external` / `cabinet-sealed`）；
- **规矩硬守、席位声明式可配**：1 席 = 1 原生根会话，默认 4 席高管编队蓝图仅住 `packs/executive-cabinet/`（定制手册见 [`docs/guides/customization.md`](docs/guides/customization.md)）；数据目录默认 `<dshHome>/cabinet/`，干净工作台默认 `<cabinetHome>/desk/`，路径与内容全程可调。

**用户说“启动 / 打开看看 / 给我看看这个插件”时**：直接跑 `pnpm start`，它交接一行 `URL: …`；加载细节与已知死路见 skill [`dev-startup`](.agents/skills/dev-startup/SKILL.md)。

**维护仓库 3 步最小路径**：
1. 读 [`docs/architecture.md`](docs/architecture.md)（V2 分层与组合）与 [`docs/README.md`](docs/README.md)（全仓文档路由地图）；
2. 改代码先看 [`packages/README.md`](packages/README.md)（单包分工与落点）与 [`packages/dsh-smart-assistant/AGENTS.md`](packages/dsh-smart-assistant/AGENTS.md)，并读 4 份薄合同（[`product.md`](docs/contracts/product.md) · [`presets.md`](docs/contracts/presets.md) · [`security.md`](docs/contracts/security.md) · [`data-model.md`](docs/contracts/data-model.md)）；
3. 改完按 [`docs/testing.md`](docs/testing.md)（测试、Harness 与 Agent 评测宪法）跑最小证据，收尾按 [`docs/policy.md`](docs/policy.md) 跑 `pnpm check`。

**不要读 / 探索排除边界**：
- 不读 `runtime/`（运行态 scratch 与 dev home）、`packages/dsh-smart-assistant/lib/`（构建生成物）与 `_backlog/_archive/`（历史归档）；
- `vendor/dsh/` 仅按需查具体符号实现，**绝不通读整棵子模块树**，且**严禁改动其中任何文件**；
- 默认示范席位蓝图仅住 [`packages/dsh-smart-assistant/packs/executive-cabinet/`](packages/dsh-smart-assistant/packs/executive-cabinet/pack.yaml)，核心运行时不得硬编码席位 ID。

## 仓库布局（改动前先认领 owner 面）

| 路径 | 是什么 | 谁能改 |
|---|---|---|
| [`packages/dsh-smart-assistant/src/core/`](packages/dsh-smart-assistant/src/core/) | 零 `@deepseek-ai/*` 依赖纯核（`safety/` · `verify/` · `roster/` · `knowledge/` · `growth/` · `brain/` · `ifc/`） | 不碰 `@deepseek-ai/*` 的纯规则/格式/算法动这里 |
| [`packages/dsh-smart-assistant/`](packages/dsh-smart-assistant/AGENTS.md) | 极薄 DSH 分发包（`cabinet-host` · `cabinet-roster` · `src/core/` · `src/host/` · `src/client/` · `packs/` · `cordis.patch.yml` · `presets/`） | 碰 DSH 钩子/工具/路由/UI/蓝图/技能动这里（目录接缝对照见 [`packages/README.md`](packages/README.md)） |
| [`docs/`](docs/README.md) | 人机共读现态主干（`contracts/` · `guides/` · `reference/` · `policy.md` · `testing.md`） | 现行契约与指南进这里（禁回链 `_backlog/`，禁写决策理由） |
| [`notes/`](notes/README.md) | Agent Note：持久决策理由、备选与负知识（`{lifecycle}/{class}/`：`proposed/` · `implemented/` · `rejected/`；冻结归档在 `archived/`） | 提案、决定理由与负知识复盘进这里 |
| [`_backlog/`](_backlog/AGENTS.md) | 推敲与切片台账（`issues/` · `bugs/` · `research/` · `methods/` · `_archive/`） | 活跃收口卡、缺陷与调研进这里；**发现缺陷 → 按 [`report-bug`](.agents/skills/report-bug/SKILL.md) 建 `BUG-NNN` 卡**（对话总结与 `runtime/tmp/` 报告都不算报 bug） |
| [`tests/`](tests/README.md) | 全仓 Vitest 测试根（`core/` · `host/` · `client/` · `composition/` · `checks/`） | 单元、对抗与门禁负例测试动这里 |
| [`checks/`](checks/README.md) | 精兵机械门禁（`gates/` · `verify/`）、测试跑器（`test/`）、Opt-in 行为评测（`eval/`）与发布验包（`release/`） | 门禁与只读验收动这里 |
| [`probes/`](probes/README.md) | 浏览器 preflight 与 CDP 取证（`probes/cdp/`） | 浏览器预检与取证动这里 |
| [`tools/`](tools/README.md) | 隔离开发启动（`dev/`）、路径生成（`build/`）、维护（`maintenance/`）、导出发布（`release/`） | 启动与发布脚本动这里 |
| [`vendor/`](vendor/README.md) | 钉住外部源码 `vendor/dsh/`（submodule，只读） | **绝对禁碰（最高宪章）**；唯有人类确定性、显性化要求时走 `pnpm sync-dsh` 与上游同步 |
| `_dist/` | `pnpm export-dist` 产出（tarball 忽略，跟踪《安装手册》） | 由脚本生成，不手改 |
| `.agents/skills/` | 开发用 Skill 根 | 开发技能动这里 |

- **语言分工**：人读文档（`docs/`、`notes/`、`AGENTS.md`）用中文；模型可见内容（`presets/assistant/skills/`、工具 description）用英文。

## 最小命令表

```sh
pnpm start   # 隔离 dev home 起 Web，preflight 绿才交 URL（--fresh 强制新起）
```

手工五步（首次克隆；`pnpm typecheck` / `pnpm check` / `pnpm start` 均以步骤 ② 为前提）：

```sh
nvm use                                      # ⓪a 按仓根 .nvmrc 切到 Node 24（低于下界时 install/start 直接拒绝，Gate 6 亦红）
git submodule update --init                 # ⓪ 拉起 vendor/dsh
pnpm install                                # ① 依赖
bash tools/dev/prepare.sh                   # ② 补 vendor/dsh 产物（typecheck 与启动前必跑一次）
bash tools/dev/setup.sh                     # ③ 建 dev / dev-task profile
pnpm dsh --profile dev --port 0 --no-open   # ④ Web（headless 用 --profile dev-task）
```

日常四条与收尾地板：

```sh
pnpm build      # 双端 tsdown（Node 打包 src/core + Browser classic-script）
pnpm typecheck  # 纯 --noEmit（先校 vendor/dsh 产物就绪，绝不污染 lib/）
pnpm test       # build + Vitest 全量（checks + spec + e2e + live，live 缺 Key 显式自跳）
pnpm verify     # V2 精兵机械门禁（详见 docs/policy.md）
pnpm e2e        # build + 12 条真浏览器冻结旅程（~27s，最快的端到端地板）
pnpm check      # typecheck → lint → dup → test → verify
pnpm check:ci   # CI 阻塞地板：与 .github/workflows/ci.yml 同一份清单（组成见 docs/reference/commands.md）
```

完整命令清单见 [`docs/reference/commands.md`](docs/reference/commands.md)。

## 十一条硬规则

1. **绝不碰 `vendor/dsh`（最高宪章 · 铁律底线）**：`vendor/dsh/` 是钉死在特定上游发行 tag 上的只读外部子模块（当前钉位与精确 SHA 见 [`vendor/UPSTREAM.md`](vendor/UPSTREAM.md)）。**任何情况下**（含排障、修缺陷、测试适配或急于绿灯）严禁修改、新增、删除、打补丁、切分支或私动其中任何文件或 git `HEAD`；遇到上游限制或缺陷只能在本仓适配层绕行或记入 `_backlog/` `等人拍板`。**唯一允许调整 `vendor/dsh` 钉位的前提，是人类维护者确定性、显性化提出调整要求；且唯一允许的手段是执行 `pnpm sync-dsh -- --tag <tag> --confirm-human-sync` 与上游同步**——绝不允许代理自行发起版本调整、手工 `git checkout` 或采用第二同步手段（Gate 5 与 `sync-dsh` 脚本机械阻断）。
2. **双 home**：`pnpm dsh`（`tools/dev/dsh.ts`）永远强制 `DSH_HOME=<repo>/runtime/harness-home`（显式出口 `ASSISTANT_DSH_HOME`），绝不碰日用 `~/.dsh`。
3. **探索路由与 ADR 三步找法**：平台事实读钉住的 `vendor/dsh` 源码；查组合用 `pnpm dsh --profile dev --dump-config`；搜代码用 `git grep`（排除 `runtime/`、`lib/`）。查历史决策理由与已否决禁区走三步（详见 [`docs/README.md`](docs/README.md)）：① 读受影响域的 `docs/` 合同/主干页直链的 `notes/implemented/` 与 `notes/rejected/`；② 扫 [`notes/rejected/`](notes/rejected/AGENTS.md) 与 [`_backlog/triggers.md`](_backlog/triggers.md) 重启条件；③ 默认范围检索活跃 `notes/`（仓根 `.rgignore` 自动排除 `notes/archived/` 与 `_backlog/_archive/`）。
4. **窄证据、DSH-First 测试与反假绿**：垂直切片交付（代码 + 测试 + 合同同 diff）；遵循 [`docs/testing.md`](docs/testing.md) 宪法——测试优先复用 `vendor/dsh` 官方测试/回放/快照原语（只 mock LLM/外网/时钟），验真实落盘与真实执行数，拒绝覆盖率 KPI、单跑均分与未校准 Judge 阻断；**插件测试按宪法 §五五级台阶交付**（导出守卫 → 行为 spec → HMR-safety → REAL composition → 组装转录；写测试前加载 [`test-asset-ladder`](.agents/skills/test-asset-ladder/SKILL.md) 技能），hand-built `ctx.plugin()` 不算组装证据，function 插件入口禁 `export default`（门禁 2）；报告只列真跑过的命令；提交只 `git add` 本次改动路径（严禁 `git add -A`）。
5. **物理分层与零硬编码**：`src/core` 零 `@deepseek-ai/*` 依赖、宿主/客户端只经 barrel 触达；核心运行时零示范席位 ID 硬编码；严禁禁用原生 `ui-sidebar`；遵守 5 条 DSH 跨版本护栏（门禁 2）。
6. **先立卡显性化与轮内任务面**：复杂任务先呈批再动手，实施期维护活 checklist；凡涉及跨面、治理/体检收口或预计修改 `>= 3` 个文件的工作，**动第一行源码前必须先在 [`_backlog/issues/`](_backlog/issues/README.md) 建卡（或锁定已有 `BUG-` / issue 卡）**并维护 `## 切片台账`（单文件局部微调豁免）。**纯声明式定制数据编辑不计入「源码」立卡门槛**：豁免边界划在**模型可见行为面**而非文件扩展名——豁免结构化声明字段（`id`/`preset`/`clearance`/`capabilities`/`knowledge` 引用/`routines` 结构/`skills` 列名等）与新建席位模板初稿，经 `pnpm cabinet:validate` 闭环即可直接改（配方见 [`cabinet-customization`](.agents/skills/cabinet-customization/SKILL.md) 技能）；**不豁免**任何注入 snapshot/prompt 的散文值（`seat.yaml` 的 `roleSummary`/`routing` 散文值，经 `packages/dsh-smart-assistant/src/core/brain/snapshot.ts` 注入冻结头）与 `SOUL.md`/`MEMORY.md`/策展 `SKILL.md` 散文——重写它们 = 改 agent 行为，须立卡 + 行为证据（金样/表征测试或 live-probe）。一旦触及 `.ts`/`.tsx` 源码或门禁/构建/组合，仍按本条立卡。
7. **步步为营，死路回退**：每阶段达标即落提交锚点；死路回退并留负知识 note，不留半成品。
8. **生态只借思路，不装重包**：核心 4 支柱零第三方包、零非闭包实验包硬依赖；评测与回放底座直接复用 `vendor/dsh` 原生能力，不引入外部重型 Eval 框架。
9. **临时文件只落 `runtime/tmp/`**：脚本与夹具通过 `tools/dev/tmp.ts` 写进固定工具槽；手工日志与临时排查一律落 `runtime/tmp/scratch/<topic>/`（禁往 `runtime/tmp/` 根甩散文件），活实例账本住 `runtime/state/`，清扫走 `pnpm sweep`（规程见 [`docs/guides/run-ops.md`](docs/guides/run-ops.md)）。
10. **入库边界**：构建产物 `lib/`、运行态 `runtime/`、凭据 `.env.local`、tarball `*.tgz` 一律 `.gitignore`；已被证伪或取代的旧代码与死文档不滞留 HEAD；**仓根目录是闭集**（Gate 11）：凡会进 git 的新仓根目录必须先与人类维护者商量，并在同改动把目录与归属登记进 `checks/gates/commit-safety.ts` 的 `ROOT_DIRECTORY_OWNERS`——不得自行在根部新建 `src/`、`scripts/`、`evals/` 一类目录（gitignored 的 `runtime/`、`deliverables/` 等不受此限）。
11. **决策记忆的家**：只在有**持久决策理由**时才建 Agent Note——机械改动与局部改动（含本地 UI 呈现与交互）豁免，已有 owner 就地更新、不建重复。**决定不写第二份**：理由与备选住 `notes/`，现态契约住 `docs/`（每篇活跃 `implemented/` 与 `rejected/` 必须由活拥有者文档原地入链，Gate 16 硬守），验收证据住 `_backlog` 收口卡。改架构/方案或建新 note 前先过三步 ADR 找法并核对 [`notes/rejected/`](notes/rejected/AGENTS.md) 重启条件；每条新 note 触发取代巡检（含 `rejected/` 复活/退役三态核销）；每个阶段收口（一次 campaign 的最后一张卡归档）跑一次全量体检，四类动作与报告记进当次收口卡；归档 note 冻结，永不编辑也不当现行权威。判据、体检步骤与去向见 [`agent-note-judgment`](.agents/skills/agent-note-judgment/SKILL.md) 与 [`notes/README.md`](notes/README.md)。
