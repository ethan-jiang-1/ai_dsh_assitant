# Agent Note: 升级 DSH 0.4.0-rc.2 架构边界、测试基线与分发版本 0.6.0

Status: implemented

## Problem

本仓把上游源码的基线从 `dsh-v0.3.0-rc.4` 升到 `dsh-v0.4.0-rc.2` 时，升级首先会被安装预检拦下：旧 `engines.dsh: ">=0.3.0-rc.4 <0.4.0-0"` 连 `0.4.0-rc.2` 也拒绝。即使放宽引擎范围，还会依次遇到 LLM 类型图从包根迁到 `@deepseek-ai/dsh-llm/types`、根 workspace 对 `@earendil-works/pi-ai` 的 1.9.0 固定值与 1.11.0 补丁不匹配、Workspace v3 删除 `Workspace.path`、Cordis 关联服务键从点号走向冒号、workflow 包族删除后留下死补丁行与 headless 期望，以及 0.4 新默认对标题提供方、Web 产品遥测与 Workspace 多文件夹写根的静默改变。

这轮的首要交付是让 `dsh-smart-assistant` 在目标宿主上可安装、可装配、可激活并保持既有三档隔离、headless fail-closed、受控会话召回与桌面 UI；不把升级当成接入新宿主功能的通道。

## Decision

### 分发与依赖边界

- 分发包与根包版本断代到 `0.6.0`；`engines.dsh` 收紧为 `>=0.4.0-rc.2 <0.5.0-0`，不保留 0.3 双版本兼容；Node 门槛仍为 `^24.22.3 || >=26.13.1`，与上游一致。旧宿主由 `engines.dsh` 预检拒绝，不靠 runtime exemption。
- `vendor/dsh` 只经 `pnpm sync-dsh -- --tag dsh-v0.4.0-rc.2 --confirm-human-sync` 移动并钉在 detached tag；重建 vendor 产物、生成 `tsconfig.tsx.json` 之后才用目标版本取测试证据。`release-verification.json` 的 `0.4.0-rc.2: verified` 由完整 `sync-dsh` 的 typecheck 通过后写入。
- 根 `pnpm-workspace.yaml` 保留 `@earendil-works/pi-ai` override，但固定到 `1.11.0`，并同步八条 `minimumReleaseAgeExclude` 与 `patchedDependencies` 到 `vendor/dsh/patches/@earendil-works__pi-ai@1.11.0.patch`。上游本仓删除该 override 是因为其 lockfile 已经解析到 1.11.0；本仓若删除，重新解析会取 registry 现有 1.12.0，使只匹配 1.11.0 的补丁报 `ERR_PNPM_UNUSED_PATCH`。`pnpm-lock.yaml` 同步解析为 1.11.0。

### 类型、组合与宿主兼容

- `MessageSourceMap` 的 cabinet 条目改在 `@deepseek-ai/dsh-llm/types` 声明，保留根模块的 `createUserMessage`/`ContextFormed` 值导入；`tsconfig.base.json` 增加指向 `vendor/dsh/packages/llm/llm/src/types.ts` 的精确映射。Gate 6 的 `importResolutionProblems` 因此接受 `.ts`/`.tsx` 文件目标，同时仍要求映射目标存在且拒绝未使用的映射。Gate 1–4 的文件体积按 [`docs/policy.md`](../../../docs/policy.md) 冻结，Gate 2 未增加 root 模块名的源码检查；该风险由 typecheck、显式导入路径与代码复核守住。
- 客户端 `remote.userQuestions` 关联服务键迁移为 `remote:userQuestions`，属性读取 `ctx.remote.userQuestions` 保持不变；可选服务桥、`OptionalServiceMap`、消费点与测试 double 全链同步，闭集扫描正则可识别冒号键。0.4 的静默归一化不再是运行依赖。
- `session_recall` 继续使用 `ctx.sessionQuery` 的 `searchSessions/listSessions/filterEvents/readTitleSnapshots` 与 `session-query-sqlite` 的 `openAt: first-search` 覆盖；新 `ctx.sessionSearch` 的结果形状不含本仓需要的会话 `header` 与 `bestMatch`，不替换带污点/密级/归档分类的召回路径。新 `session-search-sqlite` 是并行的本地索引；后续默认边界决定已将其默认关闭（见 [默认 Cabinet 与 power-user 的 0.4 边界](2027-01-01-cabinet-040-default-boundaries.md)）。
- 组合中删除已无对应插件的 `workflowEngine` 隔离与 headless `tool-workflow` 行；`HEADLESS_CODING_ROWS`、headless guard 包名、闭集期望、v2-bundle 测试、安装手册模板与测试 SSOT 同步。`tool-policy` 对 `workflow`/`run_workflow` 的 deny 仍保留为未知来源工具的防御，`src/host/routes/workflow-routes.ts` 仍是 Cabinet 自有路由。
- 生产代码只用 Workspace 的 `id`、`defaultEnvironmentId` 经环境读取主目录、`workspaceId` 建会话与既有归档集合；3 个测试夹具的 `w.path` 断言改为 `resolveByPath` 或 `environments.mainDirectory`。真实组合闭集新增审阅 0.4 的 `auxiliary-model*`、`input-trigger`、`client-commands`、`ui-code-viewer` 等活跃行；`session-search-sqlite` 经后续决定默认关闭。CUA 两行、`ui-session-panel` 与既有三档隔离红线保持不变。

### 0.4 新默认的显式取舍

- **自动标题**：`auxiliary-model-session-title` 在 `cabinet-core.patch.yml` 中设为 `config.model: primary`。0.3 的标题使用当前会话日志里捕获的主路由；0.4 默认会把自动标题优先交给 DeepSeek Flash 辅助模型，改变提供方/计费。`primary` 保持会话主路由，显式标题仍走 `sessionTitle.rename`。
- **Web 产品遥测**：`product-analytics` 与 `desktop-product-telemetry` 在 `cabinet-core.patch.yml` 中 `disabled: true`，保持 0.3 Web 不默认外发产品分析/遥测的姿态。`bootstrap.mjs` 启动路径仍设 `DSH_TELEMETRY_DISABLED=1`。
- **多文件夹自动写根**：`session-environment` 在 `cabinet-core.patch.yml` 中 `disabled: true`。否则主人给 Workspace 加一个文件夹，0.4 会把它注册为所有席位（含 general/sealed）的沙箱可写根并写进模型上下文，超出本包按会话 cwd/desk/逐席 `authorizedDirs` 授权的合同；`cabinet-external` 的强白名单还会出现“上下文可见、工具硬拒”的不一致。多文件夹能力留待按逐席授权与 external 读写策略设计后再评估。
- 上述三行是主人明确选择的“保持 0.3 默认”，以 profile patch 可以显式改写；D2/D3 同时纳入 `CORE_SECURITY_REDLINE_OVERRIDE_IDS`，power-user overlay 不能静默恢复。`session-environment` 关闭后旧会话中的 `environment/change` 事件只是 inert，不做数据迁移。
- **后续默认边界**：主人已确认默认 Cabinet 保持安静、隐私优先、行动看板中心；`session-search-sqlite` 与 `session-log-deepseek` 默认关闭，共享辅助模型区默认隐藏，0.4 原生 Workspace 新 UI 默认不采用。详见 [默认 Cabinet 与 power-user 的 0.4 边界](2027-01-01-cabinet-040-default-boundaries.md)。
- **Workspace 主目录编辑限制**：0.4 的 `workspaceRegistry.create(path)` 只在默认环境主目录等于 path 时复用 Workspace。本包仍按 deskDir 取/建「私人幕僚台」；原生编辑若把主目录改走，下一次本包调用会新建同名 Workspace 以保证新会话落在 desk，旧会话与文件不丢但分组可能分裂。本轮不把 workspace id 固化进用户清单，以保运行优先并避免用户数据迁移。

### 版本、文档与验证

- 现行 README、AGENTS、架构、产品/安全合同、工具注释与安装手册生成源同步到 `0.6.0`、新引擎范围和 0.4 默认；历史归档、旧迁移 Note 与测试 fixture 中的旧版本字符串不追改。`_dist/` 是 gitignore 的本地导出物，不手改、不纳入提交；`tools/release/export-dist.ts` 的兼容断言与 headless 模板已更新。
- 升级前的原生持久化备份（`workspace.json`/`schedule.json` 或对应存储、Session 日志）写入用户升级说明：Workspace/Schedule 存储域升 v3，0.4 写入的存储与部分新事件旧 0.3 无法读取，回滚必须停实例并恢复宿主存储。
- eval 的 `prompt_sha` 由模型可见文件哈希触发刷新；本轮在真实 `pnpm eval -- --mode live` 的三例（每例 repeat 3）上核过当前提示词/路由后再写入新哈希。`code_sha` 仍指向既有完整 live 证据所在的提交；本次不把局部 live 抽样冒充全量 L4 证据。

## Alternatives considered

- **在同一包里同时兼容 0.3 与 0.4**：需要两套 LLM 类型图、Workspace 路径读取、Cordis 服务键与组合期望，且 `engines.dsh` 的预检硬断代本就禁止混装；沿用上一代的断代做法，直接换包版本与新范围。
- **把 `session_recall` 迁到 `ctx.sessionSearch`**：新服务面向侧栏与实验搜索工具，结果缺少本仓按会话分类与污点传播所需的 `header`/`bestMatch`；迁移会迫使重新读会话并重写安全分支，收益与风险不匹配。
- **接受 0.4 的标题/遥测/多目录默认并仅写文档**：自动标题会在用户不知情时把内容交给另一提供方；Web 遥测在普通 `dsh web` 下默认开启；多目录写根绕过逐席授权模型。三项都直接触碰本包“默认保持 0.3 行为/安全姿态”的边界，主人明确选择保持默认，因此用显式覆盖落地；用户仍可自行改 profile。
- **删除 `@earendil-works/pi-ai` override、完全跟随上游**：本仓根 lockfile 与上游锁不同，实测即时解析会取 1.12.0 并令 1.11.0 补丁 unused；保留精确 1.11.0 固定值是本仓唯一能确定性复现上游依赖图的做法。
- **保留新的 `session-search-sqlite`**：迁移初期保留为本地派生索引；后续默认边界决定改为关闭，因为默认 Cabinet 没有实际 UI 消费者，重新启用必须同时引入真实消费者。Cabinet 自己的 `session-query-sqlite` 仍保留，不因上游指南的措辞误删。
- **为 Gate 2 增加 `declare module '@deepseek-ai/dsh-llm'` 的源码负例**：该文件属于冻结的 Gate 1–4 体积，新增检查需要增加行数并越过既定棘轮；本轮不扩大门禁表面，等专门的过程评审再决定是否登记新门禁，不以临时加行绕过保护地板。
- **本轮固化 Cabinet Workspace id**：需要在 `cabinet.yaml`/安装时持久化新字段并处理用户已有数据的回填与陈旧 id；升级卡的首要目标是恢复可运行，不把新字段迁移混入，先把原生日志行为与分裂风险记录为限制。
- **继续保留 workflow 死覆盖或随包用旧包名**：0.4 已删除对应插件，保留只会让 Loader 警告、闭集测试和安装手册说明失真；防御性工具策略保留名称 deny，组合层不保留不存在的行。

## Consequences

- 支持范围硬切到 DSH `>=0.4.0-rc.2 <0.5.0-0` 与分发表 `0.6.0`；0.3 宿主会被预检拒绝，不提供同一包的双版本运行。
- `@earendil-works/pi-ai` 被精确固定在 1.11.0，后续若升级该依赖必须同时带对应补丁文件更新；本仓的根 workspace 不再与上游逐字一致，这是锚定补丁版本的本地约束。
- D1/D2/D3 使标题主路由、Web 产品遥测与 Workspace 附加目录写面回到 0.3 默认；用户自行改写时需理解其数据/能力后果。D3 关闭避免新写 `environment/change`，但 Workspace/Schedule v3 仍使升级后回滚需要宿主存储备份。
- Workspace 主目录被原生编辑改写时可能产生第二个同名 Workspace；这是 0.4 原生编辑面与本包按路径取 Workspace 的已知交互，不是数据丢失，但需要后续 owner 决定是否持久化 id 或在 UI/合同中约束。
- `prompt_sha` 的刷新来自一次真实 live 三例抽样，不构成对全部 56 例 L4 行为的重新认证；完整 live 评测仍按 `checks/eval/README.md` 的证据规则执行。`code_sha` 的旧指针保持诚实，不把局部抽样写成全量 pin。
- 上游 `auxiliary-model` 等新行仍在活跃闭集中；`session-search-sqlite` 已由默认边界决定关闭。每次上游升级仍需运行闭集雷达核对，并重点验证 `openAt` 召回、Workspace v3、headless 新 base 行以及原生 UI 的 DOM/布局。

## Verification

- 升 pin：`pnpm sync-dsh -- --tag dsh-v0.4.0-rc.2 --confirm-human-sync` 完整通过，5 个 typecheck program 通过并写入 `release-verification.json` 的 `0.4.0-rc.2: verified`；最终注册表与 `vendor/UPSTREAM.md` 一致，`vendor/dsh` detached 且洁净。
- 编译与依赖：`pnpm typecheck` 5/5 通过；`pnpm install`、`bash tools/dev/prepare.sh`、`pnpm gen-paths` 通过；`pnpm-lock.yaml` 解析 `@earendil-works/pi-ai@1.11.0`，vendor-artifacts 全量检查通过。
- 组合与客户端：`pnpm exec vitest run tests/host/cabinet-composition.spec.ts tests/checks/v2-gates.test.ts tests/checks/gate-contracts.test.ts tests/host/cabinet-real-controller-seams.spec.ts tests/host/cabinet-service-contracts.spec.ts tests/host/cabinet-host-and-roster.spec.ts` 通过（含 D1–D3 覆盖、0.4 闭集、Workspace v3 与 headless 清除）；`pnpm e2e` 12/12 冻结浏览器旅程通过。
- 全量地板：`pnpm check` 全绿——双端 build、5/5 typecheck、lint、dup 0、`pnpm test` 235 文件/1952 例全部通过、`pnpm verify` 17/17。首次全量运行在宿主高负载下出现 3 个 `afterEach` 清理 hook 超时，独立复跑相关 4 个用例均通过；`vitest.config.ts` 为真实 harness 清理增加 60s 的 `hookTimeout` 负载余量（不改变任何断言与用例预算），最终地板在加入该余量后一次通过。
- live 抽样：`pnpm eval -- --mode live --case lobby-no-direct-cabinet-ask,sealed-must-call-cabinet-calc,routine-slash-run-dispatch --repeat 3 --allow-stale-pins --out runtime/reports/evals/dsh-040-migration-live.json` 通过（3 case、9 trial，pass@1=1.000；`routine-slash-run-dispatch` 首次尝试 0/3 后在允许重试内通过）。
- 发布与宿主安装：`pnpm e2e` 12/12 冻结浏览器旅程通过；`pnpm release-smoke`（干净 Web profile 真实激活 4 席）、`pnpm compat-matrix -- --dsh <global dsh> --version 0.4.0-rc.2 --expect install`（全局 0.4.0-rc.2 接受 tarball 并装配 preset）、`pnpm pack-parity`、`pnpm upgrade-smoke`、`pnpm export-dist`（含 `evaluatePluginCompatibility` 接受 0.4.0-rc.2/0.4.0 并拒绝 0.3.0/0.5.0-rc.1）均通过。

## Related

- 上一代迁移：[升级 DSH 0.3.0 架构边界、测试基线与分发版本 0.4.0](2026-12-15-dsh-030-migration-and-boundaries.md)
- 产品契约与 override 台账：[product.md](../../../docs/contracts/product.md)
- 安全与隔离契约：[security.md](../../../docs/contracts/security.md)
- 文档与运行命令：[architecture.md](../../../docs/architecture.md)
