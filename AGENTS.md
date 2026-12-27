# AGENTS.md —— 本 repo 的常驻规则与入口链（V2）

> 给代码维护 Agent 的常驻开工指南：V2 架构入口、布局归属、启动命令与硬规则（保留原编号，含两条流程提醒）。
> **身份边界**：你是**本仓库的维护工程师**，不是运行态幕僚角色。

## 这是什么 & 3 步开工路径

本仓是 DSH **V2 发行版** `dsh-smart-assistant`（`Option 5 + 3` 可配桌面幕僚团）：
- **零 DSH 依赖纯核** [`packages/dsh-smart-assistant/src/core/`](packages/dsh-smart-assistant/src/core/)（零 `@deepseek-ai/*` 导入、运行时零示范席位硬编码，目录接缝 + barrel 纪律），构建期由 Node `tsdown` 自闭打包进 `lib/`；
- **极薄 DSH 适配层** [`packages/dsh-smart-assistant/`](packages/dsh-smart-assistant/AGENTS.md)（包名不变，`0.5.0`）：拆为通用 `cabinet-host` + Web 专有 `cabinet-roster`，保留原生 `ui-sidebar` / `ui-workspace`，提供三档物理隔离能力预设（`cabinet-general` / `cabinet-external` / `cabinet-sealed`）；
- **规矩硬守、席位声明式可配**：1 席 = 1 原生根会话，默认 4 席高管编队蓝图仅住 [`packs/executive-cabinet/`](packages/dsh-smart-assistant/packs/executive-cabinet/pack.yaml)（定制手册见 [`docs/guides/customization.md`](docs/guides/customization.md)）；数据目录默认 `<dshHome>/cabinet/`，干净工作台默认 `<cabinetHome>/desk/`，路径与内容全程可调。

**启动与测试世界**：用户看插件跑 `pnpm start`（交接 `URL: …`，细节见 [`dev-startup`](.agents/skills/dev-startup/SKILL.md)）；Agent 视觉验收与 headless 探针只走 `pnpm e2e:ui` / `pnpm e2e:dsh`（隔离在 `runtime/e2e/`，不碰 `pnpm start` 的 dev home；详见硬规则 9 与 [`docs/testing.md`](docs/testing.md)）。

**维护仓库 3 步最小路径**：
1. 读 [`docs/architecture.md`](docs/architecture.md)（V2 分层与组合）与 [`docs/README.md`](docs/README.md)（全仓文档路由地图）；
2. 改代码先看 [`packages/README.md`](packages/README.md)（单包分工与落点）与 [`packages/dsh-smart-assistant/AGENTS.md`](packages/dsh-smart-assistant/AGENTS.md)，并读 4 份薄合同（[`product.md`](docs/contracts/product.md) · [`presets.md`](docs/contracts/presets.md) · [`security.md`](docs/contracts/security.md) · [`data-model.md`](docs/contracts/data-model.md)）；
3. 改完按 [`docs/testing.md`](docs/testing.md)（测试、Harness 与 Agent 评测宪法）跑最小证据，收尾按 [`docs/policy.md`](docs/policy.md) 跑 `pnpm check`。

**不要读 / 探索排除边界**：
- 不读 `runtime/`（运行态 scratch 与 dev home）、`packages/dsh-smart-assistant/lib/`（构建生成物）与 `_backlog/_archive/`（历史归档）；
- `vendor/dsh/` 仅按需查具体符号，**绝不通读整棵子模块树**（修改禁令见硬规则 1）。

## 仓库布局（改动前先认领 owner 面）

| 路径 | 是什么 | 谁能改 |
|---|---|---|
| [`packages/dsh-smart-assistant/src/core/`](packages/dsh-smart-assistant/src/core/) | 零依赖纯核（`safety/` · `verify/` · `roster/` · `knowledge/` · `growth/` · `brain/` · `ifc/`） | 纯规则/格式/算法动这里 |
| [`packages/dsh-smart-assistant/`](packages/dsh-smart-assistant/AGENTS.md) | DSH 分发包（`src/{core,host,client}/` · `packs/` · `patches/` · `presets/` · `personas/`） | 钩子/工具/路由/UI/蓝图/技能动这里（接缝对照见 [`packages/README.md`](packages/README.md)） |
| [`docs/`](docs/README.md) | 人机共读现态主干（`contracts/` · `guides/` · `reference/` · `policy.md` · `testing.md`） | 现行契约与指南进这里（禁回链 `_backlog/`，禁写决策理由） |
| [`notes/`](notes/README.md) | Agent Note：持久决策理由、备选与负知识（`{lifecycle}/{class}/`：`proposed/` · `implemented/` · `rejected/`；冻结归档在 `archived/`） | 提案、决定理由与负知识复盘进这里 |
| [`_backlog/`](_backlog/AGENTS.md) | 推敲与切片台账（`issues/` · `bugs/` · `research/` · `methods/` · `ledgers/` · `_archive/`） | 活跃收口卡、缺陷与调研进这里；**发现缺陷 → 按 [`report-bug`](.agents/skills/report-bug/SKILL.md) 建 `BUG-NNN` 卡**（对话总结与 `runtime/tmp/` 报告都不算报 bug） |
| [`tests/`](tests/README.md) | 全仓 Vitest 测试根（`core/` · `host/` · `client/` · `composition/` · `checks/`） | 单元、对抗与门禁负例测试动这里 |
| [`checks/`](checks/README.md) | 精兵机械门禁（`gates/` · `verify/`）、测试跑器（`test/`）、Opt-in 行为评测（`eval/`）与发布验包（`release/`） | 门禁与只读验收动这里 |
| [`probes/`](probes/README.md) | 浏览器 preflight 与 CDP 取证（`probes/cdp/`） | 浏览器预检与取证动这里 |
| [`tools/`](tools/README.md) | 隔离开发启动（`dev/`）、路径生成（`build/`）、维护（`maintenance/`）、导出发布（`release/`） | 启动与发布脚本动这里 |
| [`vendor/`](vendor/README.md) | 钉住外部源码 `vendor/dsh/`（submodule，只读） | **绝对禁碰（见硬规则 1）** |
| `assets/` | 对外 README 品牌横幅与脱敏产品截图（单文件 `< 1 MiB`） | 对外视觉资产动这里 |
| `_dist/` | `pnpm export-dist` 产出（tarball 忽略，跟踪《安装手册》） | 由脚本生成，不手改 |
| `.agents/skills/` | 开发用 Skill 根 | 开发技能动这里 |

- **语言分工**：人读文档（`docs/`、`notes/`、`AGENTS.md`）用中文；模型可见内容（`presets/assistant/skills/`、`personas/general.md`、工具 description）用英文。
- **注释卫生（全仓编码期）**：禁写注释死代码、旁白解说、`Round-N` 疤痕、自辩供词与 `TODO`/`FIXME`/`HACK`/`XXX`/`NOSONAR`（后 5 类由 `.oxlintrc.json` + `pre-commit` 机械拦阻）；仅留外部怪癖、负空间/安全不变量、公开契约 JSDoc 与 `BUG-NNN` L2 溯源键（细则与已否决伪门禁见 [`packages/dsh-smart-assistant/AGENTS.md`](packages/dsh-smart-assistant/AGENTS.md) 规则 6）。

## 最小命令表

```sh
pnpm start      # dev home 起 Web，preflight 绿交 URL（--fresh 新起）
pnpm e2e:ui     # 隔离测试世界起 Web（详见硬规则 9）
pnpm e2e:dsh    # 隔离测试世界跑 headless / CLI 探针
pnpm e2e:clean  # 清 runtime/e2e/（--runs 只清自动化现场，--dry-run 只列）
```

手工五步（首次克隆；`pnpm check` / `pnpm start` 均以步骤 ② 为前提；单独跑 `pnpm typecheck` 另需先 `pnpm build`）：

```sh
nvm use                                      # ⓪a 交互 shell 切 Node 24；非交互 shell（agent/CI）没有 nvm，由 tools/dev/env.sh 自愈，挑不到才拒绝，Gate 6 亦红
git submodule update --init                 # ⓪ 拉起 vendor/dsh
pnpm install                                # ① 依赖
bash tools/dev/prepare.sh                   # ② 补 vendor/dsh 产物（启动与验证前必跑一次）
bash tools/dev/setup.sh                     # ③ 建 dev / dev-task profile
pnpm dsh --profile dev --port 0 --no-open   # ④ Web（headless 用 --profile dev-task）
```

日常四条与收尾地板：

```sh
pnpm build      # 双端 tsdown（Node 打包 src/core + Browser classic-script）
pnpm typecheck  # 纯 --noEmit（干净 clone 需先 prepare.sh + pnpm build，绝不污染 lib/）
pnpm test       # build + Vitest 全量（checks + spec + e2e + live，live 缺 Key 显式自跳）
pnpm verify     # V2 精兵机械门禁（详见 docs/policy.md）
pnpm e2e        # build + 12 条真浏览器冻结旅程（~27s，最快的端到端地板）
pnpm check      # build → typecheck → lint → dup → test → verify
pnpm check:ci   # CI 阻塞地板：与 .github/workflows/ci.yml 同一份清单（组成见 docs/reference/commands.md）
```

完整命令清单见 [`docs/reference/commands.md`](docs/reference/commands.md)。

## 硬规则（保留原编号；7、13 为流程提醒）

1. **绝不碰 `vendor/dsh`（最高宪章）**：`vendor/dsh/` 为只读外部子模块（钉位见 [`vendor/UPSTREAM.md`](vendor/UPSTREAM.md)），严禁任何修改、打补丁、切分支或私动 `HEAD`；上游限制只能在本仓适配层绕行。唯一允许调 pin 的前提是人类显性要求，且只能走 `pnpm sync-dsh -- --tag <tag> --confirm-human-sync`（Gate 5 硬守）。
2. **双 home**：`pnpm dsh`（`tools/dev/dsh.ts`）永远强制 `DSH_HOME=<repo>/runtime/harness-home`（显式出口 `ASSISTANT_DSH_HOME`），绝不碰日用 `~/.dsh`。
3. **探索路由与 ADR 三步找法**：平台事实读 `vendor/dsh` 源码；查组合用 `pnpm dsh --profile dev --dump-config`；搜代码用 `git grep`（排除 `runtime/`、`lib/`）。查历史决定与否决禁区走三步（[`docs/README.md`](docs/README.md)）：① 读受影响域 `docs/` 原地直链的 `notes/implemented/` 与 `notes/rejected/`；② 扫 [`notes/rejected/`](notes/rejected/AGENTS.md) 与 [`_backlog/triggers.md`](_backlog/triggers.md)；③ 默认检索活跃 `notes/`（`.rgignore` 自动排除 `notes/archived/` 与 `_backlog/_archive/`）。
4. **窄证据、DSH-First 测试与反假绿**：垂直切片交付（代码 + 测试 + 合同同 diff），遵循 [`docs/testing.md`](docs/testing.md)（测试复用 `vendor/dsh` 原语、按 §五五级台阶交付，写测试前读 [`test-asset-ladder`](.agents/skills/test-asset-ladder/SKILL.md)，function 插件入口禁 `export default`）；报告只列真跑命令；提交只 `git add` 本次改动路径（禁 `git add -A`）。
5. **物理分层与零硬编码**：`src/core` 零 `@deepseek-ai/*` 依赖、宿主/客户端/测试只经 barrel 触达；核心运行时零示范席位 ID 硬编码；严禁禁用原生 `ui-sidebar`；遵守 5 条 DSH 跨版本护栏（[`docs/policy.md`](docs/policy.md) 门禁 2）。
6. **先立卡与轮内任务面**：复杂任务先呈批并维护活 checklist；跨面、治理收口或预计修改 `>= 3` 个文件时，动源码前必须先在 [`_backlog/issues/`](_backlog/issues/README.md) 建卡（或锁定已有卡）并维护 `## 切片台账`。纯结构化声明编辑（不碰 `.ts`/`.tsx`、门禁/构建及注入 prompt 的 `roleSummary`/`routing`/`SOUL.md`/`MEMORY.md`/`SKILL.md` 散文）经 `pnpm cabinet:validate` 闭环可免立卡（见 [`cabinet-customization`](.agents/skills/cabinet-customization/SKILL.md)）。
7. **流程提醒（非硬规则）：步步为营，死路回退**：每阶段达标即落提交锚点；死路回退并留负知识 note，不留半成品。
8. **生态只借思路，不装重包**：核心 4 支柱零第三方包、零非闭包实验包硬依赖；评测与回放底座直接复用 `vendor/dsh` 原生能力，不引入外部重型 Eval 框架。
9. **临时文件只落 `runtime/tmp/`，测试数据只落 `runtime/e2e/`**：脚本与夹具通过 `tools/dev/tmp.ts` 写进固定工具槽；手工排查落 `runtime/tmp/scratch/<topic>/`，活账本住 `runtime/state/`，清扫走 `pnpm sweep`；一切 E2E / 探针 / 视觉测试只经 `pnpm e2e:ui` / `pnpm e2e:dsh` 使用 `runtime/e2e/`，绝不写 `runtime/harness-home`，清理走 `pnpm e2e:clean`（[`docs/guides/run-ops.md`](docs/guides/run-ops.md)）。
10. **入库边界**：`lib/`、`runtime/`、`.env.local`、`*.tgz` 一律 `.gitignore`；死代码与死文档不滞留 HEAD；**仓根目录是闭集**（Gate 11），新进 git 根目录须先商定并登记进 `checks/gates/commit-safety.ts` 的 `ROOT_DIRECTORY_OWNERS`。
11. **决策记忆的家**：仅在有持久决策理由时建 Agent Note，已有 owner 就地更新；理由住 `notes/`，现态契约住 `docs/`（活跃 `implemented/` 与 `rejected/` 须由活拥有者文档原地入链，Gate 16 硬守），验收证据住 `_backlog` 收口卡。建新 note 或改架构前先过 ADR 三步并做取代/复活核销，阶段收口做体检，归档 note 冻结不改；判据见 [`agent-note-judgment`](.agents/skills/agent-note-judgment/SKILL.md) 与 [`notes/README.md`](notes/README.md)；issue 结案的 note 收件走 [`issue-to-note`](_backlog/methods/issue-to-note.md)（默认 `none`）。
12. **静默运行（零自找授权）**：启动与运行态，插件自行发起的操作一律先落在受管根内（会话 workspace、`<cabinetHome>/`/`<deskDir>/`、显式 `authorizedDirs`）；越界就改设计，不把 DSH 原生沙箱授权弹窗做成正常流程的一步。研发与评审先点名方案里可能触碰受管根外、可能触发原生审批的动作并先给变通方案；运行态以冻结旅程的零 `approval/asked` 断言为回归警戒。仅用户明确要求、设计内安全审批或极端不可替代的高风险操作可请求授权，须有意、中文可懂、可审计；不放松沙箱、不做通用自动放行。见 [`docs/contracts/product.md`](docs/contracts/product.md) P0。
13. **流程提醒（非硬规则）：调研先行**：需要预研、调研、实验才能想清楚的事，默认先开 `_backlog/research/` 研究题（开题即挂活消费者：推敲中的卡、trigger 或方向判据），吃透后显性 promote 成 issue（或按结论落别处），不先开一张承诺落地的 issue；见 [`_backlog/README.md`](_backlog/README.md#调研先行)。
14. **收口即归档**：收口是完成的一部分，不是另一轮，出口守卫照旧。issue 落地或 bug 修好，就在同一变更里把卡 `git mv` 进 `_backlog/_archive/`，并把去向载体送走；research 的寿命跟最后一个活消费者走，消费者离场就整目录随迁。用户说「告一段落收口了」＝立刻扫一遍活跃 issues、bugs、research，把已落地、已修、无活消费者的都归档，只留真活卡。同一机制的一组 bug 由一次变更一起修、一起收；细则见 [`_backlog/AGENTS.md`](_backlog/AGENTS.md#收口即归档) 与 [`backlog-closeout`](.agents/skills/backlog-closeout/SKILL.md)。
