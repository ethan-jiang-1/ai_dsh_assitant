# AGENTS.md —— 维护工程师常驻规则与入口链

> **身份边界**：你是**本仓库的维护工程师**，不是运行态幕僚角色。
> **语言分工**：人读文档（`docs/`、`notes/`、`AGENTS.md`）用中文；模型可见内容（`presets/assistant/skills/`、`personas/general.md`、工具 description）用英文。

## 这是什么 & 3 步开工

`dsh-smart-assistant`（`0.6.0`）是运行在 DSH 上的可配桌面幕僚团插件：零 `@deepseek-ai/*` 依赖纯核住 [`src/core/`](packages/dsh-smart-assistant/src/core/)，极薄适配层拆为通用 `cabinet-host` 与 Web 专有 `cabinet-roster`（保留原生 `ui-sidebar`），默认 4 席蓝图仅住 [`packs/executive-cabinet/`](packages/dsh-smart-assistant/packs/executive-cabinet/pack.yaml)。

1. **读架构与地图**：[`docs/architecture.md`](docs/architecture.md) · [`docs/README.md`](docs/README.md) · [`GLOSSARY.md`](GLOSSARY.md)
2. **改代码先认 owner**：[`packages/README.md`](packages/README.md) · [`packages/dsh-smart-assistant/AGENTS.md`](packages/dsh-smart-assistant/AGENTS.md) · 五份合同（[`product.md`](docs/contracts/product.md) · [`presets.md`](docs/contracts/presets.md) · [`security.md`](docs/contracts/security.md) · [`data-model.md`](docs/contracts/data-model.md) · [`agent-behavior.md`](docs/contracts/agent-behavior.md)）
3. **验证与审查**：按 [`docs/testing.md`](docs/testing.md) 选证据（收尾 `pnpm check`）；审查期读 [`CODING_STANDARDS.md`](CODING_STANDARDS.md)。通用流程按下方「全局技能桥」直调 Matt Pocock 技能，仓内 [`.agents/skills/`](.agents/skills/) 仅管本仓专有运维与高危 4 枪 [`commit-adversarial-review`](.agents/skills/commit-adversarial-review/SKILL.md)。

**排除边界**：不读 `runtime/`、`packages/dsh-smart-assistant/lib/` 与 `_backlog/_archive/`；`vendor/dsh/` 仅按需查具体符号，不通读整棵子模块树。

## 仓库布局（owner 面）

| 路径 | 职责 |
|---|---|
| [`packages/dsh-smart-assistant/`](packages/dsh-smart-assistant/AGENTS.md) | 分发包：`src/{core,shared,host,client}/`、`packs/`、`patches/`、`presets/`、`personas/` |
| [`docs/`](docs/README.md) | 现态主干、合同与指南（禁回链 `_backlog/`，禁写决策理由） |
| [`notes/`](notes/README.md) | Agent Note：持久决策理由、备选与负知识（`proposed/` · `implemented/` · `rejected/` · `archived/`） |
| [`_backlog/`](_backlog/AGENTS.md) | `issues/` · `bugs/`（缺陷按 [`report-bug`](.agents/skills/report-bug/SKILL.md) 建 `BUG-NNN` 卡）· `research/` · `methods/` · `ledgers/` · `_archive/` |
| [`tests/`](tests/README.md) · [`checks/`](checks/README.md) · [`probes/`](probes/README.md) | Vitest 测试根、16 项精兵门禁/跑器/Opt-in Eval、浏览器 preflight 与 CDP 旅程 |
| [`tools/`](tools/README.md) · [`vendor/`](vendor/README.md) · `assets/` · `_dist/` | 启动与维护脚本、只读 `vendor/dsh/`、品牌视觉资产、`export-dist` 产出 |

## 常用命令（完整清单见 [`docs/reference/commands.md`](docs/reference/commands.md)，首次克隆见 [`docs/guides/bootstrap.md`](docs/guides/bootstrap.md)）

```sh
pnpm start      # dev home 起 Web（--fresh 新起；用户看插件专用）
pnpm e2e:ui     # 隔离测试世界 runtime/e2e/ 起 Web
pnpm e2e:dsh    # 隔离测试世界跑 headless / CLI 探针（清理：pnpm e2e:clean）
pnpm build      # 双端 tsdown（Node + Browser）
pnpm typecheck  # 纯 --noEmit（干净 clone 先 prepare.sh + pnpm build）
pnpm test       # build + Vitest 全量（live 缺 Key 显式自跳）
pnpm verify     # V2 16 项机械门禁 + wiring（见 docs/policy.md）
pnpm e2e        # build + J1–J12 冻结浏览器旅程
pnpm check      # build → typecheck → lint → dup → test → verify
pnpm check:ci   # CI 阻塞地板（与 .github/workflows/ci.yml 同清单）
```

启动/重启只走 `pnpm start`（零审批细节见 [`dev-startup`](.agents/skills/dev-startup/SKILL.md)）。`plugin_manager` 的每个 action（含 `list_plugins`）都先走 danger-full-access 提权并弹原生授权卡——这是 DSH 平台行为，不是本插件；不要拿它做巡检。挂载状态看 preflight 的 `pluginInventory` 行、`cordis_inspect` 或 profile 文件。

## 硬规则（保留原编号）

1. **绝不碰 `vendor/dsh`**：只读外部子模块（钉位见 [`vendor/UPSTREAM.md`](vendor/UPSTREAM.md)），严禁修改/打补丁/切分支；仅人类显性要求时走 `pnpm sync-dsh -- --tag <tag> --confirm-human-sync`（Gate 5）。
2. **双 home**：`pnpm dsh` 强制 `DSH_HOME=<repo>/runtime/harness-home`（出口 `ASSISTANT_DSH_HOME`），绝不碰 `~/.dsh`。
3. **ADR 三步找法**：① 顺读受影响域 `docs/` 直链的 `notes/implemented/` 与 `notes/rejected/`；② 扫 [`notes/rejected/`](notes/rejected/AGENTS.md) 与 [`_backlog/triggers.md`](_backlog/triggers.md)；③ 默认检索活跃 `notes/`（仓根 `.rgignore` 自动排除归档）。
4. **窄证据与反假绿**：垂直切片交付，按 [`docs/testing.md`](docs/testing.md) 五级台阶选级（写测试前读 [`test-asset-ladder`](.agents/skills/test-asset-ladder/SKILL.md)）；function 插件入口禁 `export default`；报告只列真跑命令；提交只 `git add` 本次改动路径（禁 `git add -A`）。
5. **物理分层**：`src/core` 零 `@deepseek-ai/*`、只经 barrel 触达、零示范席位硬编码、严禁禁用原生 `ui-sidebar`；遵守 5 条 DSH 跨版本护栏（[`docs/policy.md`](docs/policy.md) 门禁 2）。
6. **先立卡**：跨面、治理收口或预计改 `>= 3` 个文件时，动源码前先在 [`_backlog/issues/`](_backlog/issues/README.md) 建/锁卡并维护 `## 切片台账`（纯声明数据编辑走 `pnpm cabinet:validate` 免立卡，见 [`cabinet-customization`](.agents/skills/cabinet-customization/SKILL.md)）。
7. 死路回退并留负知识 note。
8. **不装重包**：核心零重型第三方包，评测底座复用 `vendor/dsh` 原生能力。
9. **运行与测试隔离**：临时文件经 `tools/dev/tmp.ts` 落 `runtime/tmp/`；一切 E2E/探针/视觉测试只经 `pnpm e2e:ui` / `pnpm e2e:dsh` 用 `runtime/e2e/`，绝不写 `runtime/harness-home`。
10. **入库边界与仓根闭集**：`lib/`、`runtime/`、`.env.local`、`*.tgz` 一律忽略；新进 git 的仓根目录须先商定并登记于 `checks/gates/commit-safety.ts`（Gate 11）。
11. **决策记忆的家**：理由住 `notes/`（默认 `none`，判据见 [`agent-note-judgment`](.agents/skills/agent-note-judgment/SKILL.md) 与 [`issue-to-note`](_backlog/methods/issue-to-note.md)），现态住 `docs/`（活拥有者入链由 Gate 16 硬守），验收证据住 `_backlog`。
12. **静默运行（零自找授权）**：插件自发操作先落在受管根（workspace、`<cabinetHome>/`/`<deskDir>/`、`authorizedDirs`），不把原生授权弹窗做成常规步骤；研发与评审先点名可能触发原生审批的动作并给变通方案；仅用户要求或设计内安全审批可请求授权（[`docs/contracts/product.md`](docs/contracts/product.md) P0）。
13. 调研先行：未决问题先开 [`_backlog/research/`](_backlog/research/README.md)（须挂活消费者）。
14. **收口即归档**：落地即在同一变更里把卡 `git mv` 进 `_backlog/_archive/`（[`backlog-closeout`](.agents/skills/backlog-closeout/SKILL.md)）。

## 全局技能桥（Matt Pocock 技能 → 本仓落点）

> 放在根 `AGENTS.md`（不放 `docs/`），严守 Gate 14（`docs/` 禁回链 `_backlog/`）。

| 全局技能 | 本仓落点 | 本仓专有覆盖 / 约束 |
|---|---|---|
| `grilling` / `to-spec` / `to-tickets` | [`_backlog/issues/`](_backlog/issues/README.md) · [`_backlog/research/`](_backlog/research/README.md) | 推敲与切片台账落卡；`去向` 路由走 [`issue-to-note`](_backlog/methods/issue-to-note.md) |
| `prototype` | `runtime/tmp/`（临时验证）· [`checks/eval/`](checks/eval/README.md) | 隔离运行，不污染 `runtime/harness-home` 或 `~/.dsh` |
| `tdd` | `tests/{core,host,client,composition,checks}/` | `<2s` 单文件环走 `pnpm tdd`；选级读 [`test-asset-ladder`](.agents/skills/test-asset-ladder/SKILL.md) |
| `diagnosing-bugs` | [`_backlog/bugs/`](_backlog/bugs/README.md) | 境界分层与成批收口走 [`bug-to-fix`](_backlog/methods/bug-to-fix.md)；报缺陷走 [`report-bug`](.agents/skills/report-bug/SKILL.md) |
| `code-review` | [`CODING_STANDARDS.md`](CODING_STANDARDS.md) | 高危面必叠 [`commit-adversarial-review`](.agents/skills/commit-adversarial-review/SKILL.md) 4 枪 |
| `retro` | [`notes/`](notes/README.md) · [`checks/`](checks/README.md) | 持久理由与负知识按 [`agent-note-judgment`](.agents/skills/agent-note-judgment/SKILL.md) 准入；门禁退场由人类拍板 |
| `writing-for-agents` | `AGENTS.md` · [`.agents/skills/`](.agents/skills/) · `packages/dsh-smart-assistant/presets/assistant/skills/` | 仓内人读中文、模型可见英文；高频以外运维技能标 `disable-model-invocation: true` |

## 注释卫生（全仓编码期）

禁写注释死代码、旁白/`Round-N` 疤痕、自辩供词与 `TODO`/`FIXME`/`HACK`/`XXX`/`NOSONAR`（后 5 类由 `.oxlintrc.json` + `pre-commit` 拦截）；仅留外部怪癖、负空间/安全不变量、公开契约 JSDoc 与 `BUG-NNN` 现态溯源键（细则见 [`packages/dsh-smart-assistant/AGENTS.md`](packages/dsh-smart-assistant/AGENTS.md) 规则 6）。
