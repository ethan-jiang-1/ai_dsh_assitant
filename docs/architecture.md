# V5 系统架构总览（多事项隔离专事 + DSH 原生隔离专席子代理 + 桌面幕僚团双态驾驶舱）

## 一、物理分层（Q1）

仓库采用单包目录接缝，严格分离纯业务逻辑与 DSH 宿主适配：纯核住 `src/core/`，运行时 `src/` 只经 `src/core/<domain>/index.ts`（8 个按域入口）或 `types.ts` 触达纯核（聚合桶 `index.ts` 仅限 `tests/`；CLI 脚本走域入口与 `cli.ts`，同样禁聚合桶；Gate 01 守纯度与 barrel 纪律）。

```text
packages/
└── dsh-smart-assistant/           # 对外唯一分发包名（0.6.0）；构建期 tsdown 自闭打包 src/core
    ├── patches/                   # dsh.bundle.patch 有序拆层：cabinet-core.patch.yml（host/roster/3 档 + 安全/配置红线；清单以 Gate 8 与产品合同为准）+ executive-shell.patch.yml（纯 UI 降噪；全量行见文件）
    ├── headless.patch.yml         # Headless 根平面隔离与 cabinet-roster 禁用覆写
    ├── personas/general.md        # 通用 persona 唯一可编辑源；pnpm gen-personas 生成 core/headless 两份 patch 标量块（Gate 8 守 freshness）
    ├── tsdown.node.config.ts      # Node ESM + .d.ts 打包 src/core（相对导入，共享程序 dts）
    ├── tsdown.config.ts           # Browser CJS 模块工厂封装包（__ModuleLoader__.load + CSS Modules → lib/client/index.js）
    ├── presets/assistant/skills/  # 高管通用英文策展技能（权威目录）
    ├── packs/executive-cabinet/   # 开箱 4 席高管显性蓝图包（pack.yaml + shared/knowledge + advisors/<id>/{seat.yaml,SOUL.md,MEMORY.md,knowledge/} + 专属例程；.pack-lock.json 防覆盖与防删席复生）
    └── src/
        ├── index.ts               # 通用宿主入口 cabinet-host（Web + Headless 皆可激活；含 pre-bound 子代理席位解析）
        ├── roster.ts              # Web 专有入口 cabinet-roster（Headless overlay 显式禁用；含 cabinet_open_matter / spawn(agentPreset) cabinet_ask / `/routine`）
        ├── core/                  # 0 @deepseek-ai/* 依赖；0 示范席位硬编码（目录接缝纯核）
        │   ├── internal-types.ts  # 仅核心内部共享类型（不经公共域 barrel 导出）
        │   ├── safety/            # SafeBoundaryFs、branded paths、严格 JSON/YAML 解析、原子写
        │   ├── verify/            # 交付物读取（readDeliverableBundle / readDeliverableFile）、算术/引用/备忘录核验、脏源追踪、只读文档提取与可插拔 DeliverableVerifier 契约（verifier.ts）
        │   ├── roster/            # 声明式名册与 primary 解析、显性蓝图包与 .pack-lock.json（pack.ts，含 Day-0 npm activePack）、推荐集成校验脱敏（integrations.ts）、两层能力模型（capabilities.ts）、安全导包与 3-way 升级（portability.ts）、乐观锁原子写、安全克隆、6 步轮转、matters.json、dispatches.json、routines.json 与三座纯状态/回滚核（dispatch-state-kernel.ts / matter-state-kernel.ts / seat-state-kernel.ts）
        │   ├── knowledge/         # 一等知识集合目录与 L0 摘要（catalog.ts）、惰性 node:sqlite FTS5 章节分块与 0-Token L1 骨架索引（index-engine.ts）
        │   ├── growth/            # 统一能力成长提案状态机、技能安全/预算 Linter 与避坑补丁（proposals.ts）、宿主权威遥测与标杆账本（telemetry.ts）、事件驱动睡眠综合与脱敏导出（sleep.ts）
        │   ├── brain/             # 幂等种子（.cabinet-desk）、文件脑、结构化 Delegatable Peer Roster 与模型可见默认提示词模板（snapshot-defaults.ts 外置常量）、中文 2-gram 召回、200 行守卫、来源分轨记忆提案与无工具巩固
        │   └── ifc/               # 单源工具目录（tool-catalog.ts）、Sentinel ToolPolicy 三源引擎与 YAML 读写（tool-policy.ts / tool-policy-store.ts）、纯同步 checkHardGuard、动态 confidentialRead + 精细知识密级/可信度与载荷检测 IFC、单事项污点隔离、5 条件 WriteApprover、侧文件审计与离线 cabinet_calc
        ├── shared/                # browser-safe 共层纯 helper（无 Node/DSH 导入）：CommonMark 围栏/注释/段落扫描状态机单 owner，以及 19/19 条 `/api/cabinet.*` 端到端判别联合契约（cabinet-routes-contract.ts）
        ├── host/                  # 薄宿主适配（service [含 registerToolPolicy/registerPackSource/registerDeliverableVerifier 扩展位] / tool-policy-hooks [MCP 四面围堵] / host-fs-gateway / skill-provider / ifc-hooks / brain-hooks / verify-tool [以 priority:0 自吃 DeliverableVerifier] / growth-coordinator / roster-bridge 门面 + 4 单责协调器 [routine-coordinator · seat-lifecycle · matter-coordinator · dispatch-coordinator] 与共享模块 [roster-shared] / inbox-watcher / cabinet-routes + routes/ 子路由 / diagnostics-command / observability）
        └── client/                # 三层 TSX + CSS Modules 原生槽位客户端（Layer 0 contract/ [含 useVersionedAsync / useKeyedSingleFlight 并发原语] + Layer 1 board/·reader/·panels/·conversation/ + Layer 2 纯 ESM index.ts；Gate 7b 纯净度、PLATFORM_MODULES 白名单与样式卫生见 docs/policy.md：Light/Dark ctx.theme.overrideTokens 与 theme-surface.css、sidebar.workspaces priority:-10 行动看板与 sidebar.footer.action 底部入口、conversation/sidebar-slots.tsx 根级单主权 data-dsha-surface 暖纸双境、tool.call.toolview 事项跳转卡与交接卡、conversation.chat.turnTail 与 deliverables.file.actions 能力成长槽位、原生 ui-user-questions 芯片拍板与 ui-subagent/ui-deliverables 协同、input.dock 轻确认浮条与右栏溯源阅读器）
```

**发包自闭契约**：
- 纯核 `packages/dsh-smart-assistant/src/core/` 与宿主同包，无独立 manifest；运行时 `src/` 经相对域入口导入（`../core/<domain>/index.ts` / `../core/types.ts`），仅测试可复用聚合桶 `../core/index.ts`，CLI 脚本使用域入口与 `../core/cli.ts`（同样禁聚合桶），零 `@deepseek-ai/*` 导入由 Gate 01 硬守；
- 客户端只允许 type-only 触达 `src/core`；跨层共用且 browser-safe 的纯 helper 住 `src/shared/`（CommonMark scanner 的 core/verify 与 client/contract 入口只是兼容 re-export，禁止再复制第二份状态机）；
- `pnpm build` 通过 `tsdown.node.config.ts` 将纯核代码与类型声明经相对导入完整打包进 `packages/dsh-smart-assistant/lib/`；
- `pnpm typecheck` 仅做纯 `--noEmit` 类型检查（含 `packages/dsh-smart-assistant/tsconfig.core.json` 纯核独立程序），绝不覆盖污染 `lib/`；
- Gate 7 以双端 `tsdown` scratch 字节比对保证 `lib/` 与 `src/` 一致，Gate 12 `publishedClosureProblems` 与 release-smoke / export-dist 产物扫描守住发包自闭。

## 二、DSH 组合面与三档隔离

组合由 [`packages/dsh-smart-assistant/package.json`](../packages/dsh-smart-assistant/package.json) 的有序 `dsh.bundle.patch` 声明（[`cabinet-core.patch.yml`](../packages/dsh-smart-assistant/patches/cabinet-core.patch.yml) → [`executive-shell.patch.yml`](../packages/dsh-smart-assistant/patches/executive-shell.patch.yml)）：

1. **宿主拆行保活 Headless**：
   - `cabinet-host`（裸包名 `dsh-smart-assistant`，同时承载浏览器客户端半场）：Web 与 Headless 均独立激活；
   - `cabinet-roster`（`dsh-smart-assistant/roster`）：依赖 `sessionController` / `workspaceRegistry` / `schedule`（并按 `connection` 挂载认证 `/api/cabinet.*` 路由），仅 Web 激活，由 [`packages/dsh-smart-assistant/headless.patch.yml`](../packages/dsh-smart-assistant/headless.patch.yml) 显式 `disabled: true`。
2. **三档物理能力预设**（详规见 [contracts/presets.md](contracts/presets.md)）：
   - `cabinet-general`（默认）：综合协调，具备 `tool-fs`、`tool-fs-search`、`tool-subagent`（禁配 `agentPreset`）、`tool-schedule`、`tool-ask-user`、`tool-todo`、`tool-present`（V5.5 已收起 `command-goal` / `tool-goal` / `command-compact`），以及宿主注入的 `read_document` / `kb_search` / `verify_deliverable` / `propose_skill` / `ingest_knowledge` / `session_recall` / `cabinet_ask`（按 `canDispatch`）与主理人专属 `remember_preference` / `cabinet_open_matter`；
   - `cabinet-external`：外部调研，具备 `tool-web` 与只读 `read_document` / `kb_search`（仅限非机密集合）、`propose_skill` / `ingest_knowledge`，**物理无 `tool-bash`/`tool-pwsh`/`tool-session-query`/`tool-goal`/`command-goal`/`tool-schedule`**；
   - `cabinet-sealed`：内密核算，**物理无 `tool-web`/浏览器/通用 Shell/`tool-goal`/`command-goal`/`tool-schedule`**，配离线 `node:vm` `cabinet_calc` 与 `read_document` / `kb_search` / `verify_deliverable` / `propose_skill` / `ingest_knowledge`。
3. **放还原生界面**：绝不禁用原生 `ui-sidebar`（Gate 3 硬守）；每席对应 1 个原生 DSH 根会话，保留原生未读蓝点、待审批橙点、定时时钟标与全文检索。

## 三、宿主协调器与状态单一主权表

`packages/dsh-smart-assistant/src/host/roster-bridge.ts` 仅作为薄 Cordis `Service` 门面与事件路由层，各易失状态、并发锁与受控 IO 严格实行单一主权（均自带 `dispose()` 随插件卸载归零）：

| 模块 | 唯一主权范围 |
|---|---|
| `host/routine-coordinator.ts` | 常规流程与 `ScheduleService` 双向同步、`pendingRoutineRunsBySession` / `currentRoutineRunBySession` |
| `host/seat-lifecycle.ts` | 席位会话建档/懒唤醒、6 步安全轮转与工作台迁移、`rotatingSeats` / `ensuringSeats`（纯状态转移与回滚计划委托 `src/core/roster/seat-state-kernel.ts`） |
| `host/matter-coordinator.ts` | 专事生命周期（开立/待确认/归档/重开/双向同步）、`sessionDeliverableDirs` / `latestMatterReply` / `openingMatterLocks` / `pendingMatterTurnSids`（纯状态转移与回滚计划委托 `src/core/roster/matter-state-kernel.ts`） |
| `host/dispatch-coordinator.ts` | `cabinet_ask` 派单账本、防抖合并结算、防无限自激、归档中断与活跃等待句柄（纯状态转移与回滚计划委托 `src/core/roster/dispatch-state-kernel.ts`） |
| `host/host-fs-gateway.ts` | 宿主受控目录/交付物读取（含软链越界拦截）、知识库受控入库与 `.archive/` 替代、唯一记忆写入入口与 `<cabinetHome>/shared/verification-receipts.json` 主机核验收据 |
| `host/growth-coordinator.ts` | 通用 `cabinet-host` 能力成长协调器（`propose_skill` / `ingest_knowledge` 工具生命周期、`shared/growth-proposals.json` 确认/撤回、交付坐标反查与工具结果事件确定性遥测） |
| `client/sidebar-slots.tsx` | `document.documentElement.dataset.dshaSurface` 根级 `ctx.effect` 单一读写主权（覆盖空白会话与 Hero 卸载场景） |

## 四、外部依赖边界

- 唯一钉住外部源码：[`vendor/dsh/`](../vendor/UPSTREAM.md)（`dsh-v0.4.0-rc.2`，只读 detached-tag submodule；仅可由人类维护者明确、确定性、显性化要求后经 `pnpm sync-dsh -- --tag <tag> --confirm-human-sync` 与上游同步调整）；
- 核心运行期唯一 npm 依赖：`yaml`；全部 `@deepseek-ai/*` 走 `peerDependencies`；
- 浏览器扩展、语音、可视化与提示音等一律作为独立可选插件外挂，绝不写入核心 `patches/cabinet-core.patch.yml`（Gate 8 硬守）。
- 开发者可通过 [`tools/dev/overlays/power-user.overlay.yml`](../tools/dev/overlays/power-user.overlay.yml) 安全恢复 `executive-shell.patch.yml` 隐藏的开发者 UI，扩展阶梯与源码图谱见 [`docs/guides/companion-extension-cookbook.md`](guides/companion-extension-cookbook.md) 与 [`docs/reference/customization-atlas.generated.md`](reference/customization-atlas.generated.md)。
- **DSH 平台行为（非本插件）**：原生 `plugin_manager` 工具由 Standard/PTC/Creator 预设提供，每个 action（含 `list_plugins`/`list_bundles`）都要 `danger-full-access` 或单次批准（[`plugin-manager` README](../vendor/dsh/packages/boot/plugin-manager/README.md)）；不要用它做状态巡检，见 [`run-ops`](guides/run-ops.md)。

## 五、关键决策与已否决路线（唯一正本在 `notes/`）

- **架构正本**：[V2 纪元切代与双包分层](../notes/implemented/architecture/2026-11-28-v2-cabinet-epoch-cutover.md) · [单包目录接缝：收回双包物理分层](../notes/implemented/architecture/2026-12-10-single-package-directory-seam.md) · [core 按域入口与全消费面 Gate 01 语料](../notes/implemented/architecture/2026-12-28-core-domain-entrypoints-and-gate-01-corpus.md) · [端到端共享路由契约、纯状态核下沉与内容哈希行为评测边界](../notes/implemented/architecture/2026-12-29-shared-route-contracts-pure-kernels-and-eval-boundaries.md) · [薄宿主单责协调、结构防呆与真接缝验证转向](../notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md) · [幕僚显性蓝图包、DSH 原生能力裁剪与一等知识库架构](../notes/implemented/architecture/2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md) · [升级 DSH 0.2.2 架构边界与分发版本 0.3.0](../notes/implemented/architecture/2026-12-06-dsh-022-migration-and-boundaries.md) · [升级 DSH 0.3.0 架构边界、测试基线与分发版本 0.4.0](../notes/implemented/architecture/2026-12-15-dsh-030-migration-and-boundaries.md) · [升级 DSH 0.4.0-rc.2 架构边界、测试基线与分发版本 0.6.0](../notes/implemented/architecture/2027-01-01-dsh-040-migration-and-boundaries.md) · [默认 Cabinet 与 power-user 的 0.4 边界](../notes/implemented/architecture/2027-01-01-cabinet-040-default-boundaries.md) · [Fresh Coding Agent 显性单源图谱与单包内壳核 Patch 拆层](../notes/implemented/architecture/2026-12-13-customization-legibility-and-shell-split.md) · [Sentinel ToolPolicy、MCP 四面围堵与三类狗粮伴生扩展位](../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md) · [多事项上下文隔离与原生隔离子代理](../notes/implemented/feature/2026-11-29-matter-threads-and-native-subagents.md) · [client 契约层手写 type-only 镜像边界](../notes/implemented/architecture/2026-12-08-client-contract-mirror-boundary.md)
- **已否决禁区（重提前先读重启条件）**：[V1 外置语义服务 / 工单内核 / 自绘外壳](../notes/rejected/architecture/2026-11-27-v1-pivot.md) · [直接拼装高星第三方生态插件](../notes/rejected/architecture/2026-11-27-thirdparty-plugin-assembly-and-ecosystem-deps.md)
