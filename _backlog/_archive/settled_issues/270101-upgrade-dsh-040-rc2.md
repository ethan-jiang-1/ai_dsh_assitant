---
status: 已结
opened: 2027-01-01
---

# 推敲：把 `vendor/dsh` 从 `dsh-v0.3.0-rc.4` 升到 `dsh-v0.4.0-rc.2`

> 立卡：2027-01-01 ｜ 状态：已结 ｜ 类型：Task ｜ 可关闭：是 ｜ 毕业：做现在 ｜ 去向：implemented ｜ 授权：用户本轮点名（2027-01-01 对话：「vendor/dsh 需要升级到0.4.0rc2了…先出现issue，然后再按流程落地」；同轮确认标题走 primary、关闭 Web 两行遥测、关闭 session-environment） ｜ 审查：agent — `pnpm check` 235 文件 1952/1952 + 17/17、`pnpm e2e` 12/12、`release-smoke`/`compat-matrix`（全局 0.4.0-rc.2）/`pack-parity`/`upgrade-smoke`/`export-dist` 全绿、`sync-dsh` typecheck 5/5 并写 `0.4.0-rc.2: verified`；独立 fresh-context 4-shot 审查 PASS（仅记非阻断的 Gate 6 `.ts` 命名目录边界与 eval 局部 live 抽样覆盖，均未造成当前行为缺陷） ｜ 结案：2027-01-01

**问题与期望结果：** 本仓当前钉 `dsh-v0.3.0-rc.4`，分发包 `dsh-smart-assistant@0.5.2` 的 `engines.dsh = ">=0.3.0-rc.4 <0.4.0-0"` 在 `0.4.0-rc.2` 上会被启动预检禁用。用户要求升到 `dsh-v0.4.0-rc.2`，第一位是**升级后插件能安装、激活并正常运行**，不是顺手接入主机新功能。完成后 pin、版本边界、现有契约、测试、真宿主安装与文档都应在同一套证据上收口。

**当前情况：** 升级已落地：`vendor/dsh` 钉 `dsh-v0.4.0-rc.2`（`29eacede0b60be1d`），分发包 `0.6.0`，`engines.dsh=">=0.4.0-rc.2 <0.5.0-0"`；`pnpm sync-dsh` 完整通道 typecheck 5/5 通过并写入 `release-verification.json["0.4.0-rc.2"]="verified"`。LLM 类型图、Gate 6 文件目标、colon 键、Workspace v3 测试、headless 死行清理、根 pi-ai 1.11.0 固定与 D1–D3 覆盖（标题 primary、关闭 Web 产品遥测两行、关闭 session-environment）均已落地。研究证据在 [题名页](../research/270101-dsh-040-upgrade-migration/README.md)、[migration plan](../research/270101-dsh-040-upgrade-migration/270101-dsh-040-migration-plan.md)、[宿主材料](../research/270101-dsh-040-upgrade-migration/270101-dsh-040-host-runtime-impact.md) 与 [客户端/组合材料](../research/270101-dsh-040-upgrade-migration/270101-dsh-040-client-composition-impact.md)。

**未决问题：** 无阻塞项。D4（Workspace 主目录被原生编辑改写）按计划记录为已知限制，不固化 workspace id；eval `prompt_sha` 由真实 live 三例×repeat 3 抽样后刷新，不冒充全量 L4 证据（`code_sha` 保持旧完整证据指针）。

**下一步：** 已结案归档；后续扩展/遗留问题另立卡，不复活本卡。

## 已知与未决

### 已确认事实（一手源码 + 仓库扫描）

- **目标与基线**：`dsh-v0.3.0-rc.4`（`22a53e17f6b4c380`）→ `dsh-v0.4.0-rc.2`（`29eacede0b60be1d`），1,159 commits；Node 门槛未变（`^24.22.3 || >=26.13.1`），本机 Node 24.23.0、全局 DSH 已是 0.4.0-rc.2、pnpm 11.28.5 与目标一致。
- **P0-1 引擎预检**：现行 range 在 `includePrerelease` 下仍拒绝 `0.4.0-rc.2`；`engines.dsh` 决定预检，旧宿主会禁用整行。新范围采用 `>=0.4.0-rc.2 <0.5.0-0`，包版本跨 minor 断代到 `0.6.0`。
- **P0-2 LLM 类型图**：`src/host/brain-hooks.ts` 仍 `declare module '@deepseek-ai/dsh-llm'` 声明 `MessageSourceMap`；0.4 要求改到 `@deepseek-ai/dsh-llm/types`，否则 TypeScript 可丢合并。Gate 6 的 base paths 检查只接受带 `index.ts` 的目录；`/types` 是文件目标（`src/types.ts`），因此还需补 `tsconfig.base.json` 映射并让 Gate 6 支持文件目标。Gate 2 的模块名加固因 `architecture-boundary.ts` 属冻结的 Gate 1–4 体积（`docs/policy.md` §二.5）本轮不做，不用新增行数换门禁；根值导入 `createUserMessage`/`ContextFormed` 不变。
- **P0-3 Workspace v3 测试字段**：生产 `src/` 未读 `Workspace.path`；仅 3 个测试文件仍用 `w.path`：`tests/host/cabinet-real-controller-seams.spec.ts`（两处）、`tests/host/cabinet-service-contracts.spec.ts`、`tests/host/cabinet-host-and-roster.spec.ts`。改用 `w.defaultEnvironmentId` + `ctx.workspaceRegistry.environments.mainDirectory(...)`。
- **P0-4 根 workspace 的 pi-ai 仍锁旧版**：根 `pnpm-workspace.yaml` 仍 override `@earendil-works/pi-ai: 1.9.0`、release-age 八条仍写 1.9.0、`patchedDependencies` 指向 `vendor/dsh/patches/@earendil-works__pi-ai@1.9.0.patch`；目标 tag 的 `llm-pi-ai` 依赖 `^1.11.0`，只有 1.11.0 补丁。上游去掉 override 依靠其 lockfile 锁定 1.11.0；本仓若删除 override 会解析到 registry 现有 1.12.0 并触发 `ERR_PNPM_UNUSED_PATCH`（实测），因此保留 override 但固定到 1.11.0，并同步八条 release-age/补丁路径。
- **P1-1 Cordis 关联键**：客户端 `remote.userQuestions` 桥的 inject/get/optional map、`matter-cards` 读取与测试都还是点号；0.4 只做静默归一化，下一轮删兜底。须改 `remote:userQuestions`（属性访问 `ctx.remote.userQuestions` 不变），并把闭集测试的服务名扫描正则从 `[a-zA-Z0-9_.]+` 扩到含冒号；测试 double 按上游 0.4 的 `remote:<name>` 命名同步。
- **P1-2 死 workflow 面**：`cabinet-core.patch.yml` 三处 `workflowEngine: true` 隔离、headless 的 `tool-workflow` 禁用行、`HEADLESS_CODING_ROWS`/guard 包名、`tests/host/cabinet-composition.spec.ts` 与 `tests/composition/v2-bundle.spec.ts` 的期望、`tools/release/export-dist.ts` 的安装手册模板都指向上游已删对象；须清理并让 headless SSOT 与 overlay 同源。工具策略的 `workflow`/`run_workflow` deny 作为未知来源防御保留；`src/host/routes/workflow-routes.ts` 是本仓事项路由，**不是** DSH workflow，不删。
- **P1-3 新默认的画面**：0.3 → 0.4 标准 `base + web-app + 本插件补丁` 静态组合新增 10 个活跃行（`auxiliary-model` 及四个 slot、`session-search-sqlite`、`session-environment`、`input-trigger`、`client-commands`、`ui-code-viewer`），移除 `ui-workflow-run`。D2/D3 选关闭后，闭集活跃集只加其余 9 行；闭集雷达不求值 `!!js disabled`，所以 0.4 新默认只靠旧 allowlist 不能证明已审。CUA 两行仍关闭；`ui-session-panel` 行仍在且继续关闭。
- **P1-4 `session_recall` 不误迁**：本仓直接依赖 `sessionQuery.searchSessions/listSessions/filterEvents/readTitleSnapshots`，0.4.0-rc.2 仍保留这些 API 与 `openAt`；新 `sessionSearch` 的返回形状不含本仓需要的 `header`/`bestMatch`，不能替代带污点/密级/归档分类的召回路径。`cabinet-core.patch.yml` 的 `session-query-sqlite` `openAt: first-search` 覆盖必须保留；新的 `session-search-sqlite` 是另一个服务/另一个库。
- **P1-5 不命中**：timer 旧键、`ctx.on/once` 布尔第三参、`agentLoop.create`、`agentCarrier`、`parentAgentOptionsForDelegation`、subagent `outputSchema`、workflow/Ralph 包 import、PTC 三配置、`session/page`/`/client/directories`/`scrollMark`/`newFilePreview`、Workspace RPC/`WorkspaceFileScope` 直呼、translator/timeline 配置迁移均不在本仓生产代码。
- **P1-6 持久化与回滚**：Workspace 存储域升 v3（旧 0.3 拒绝 v3 的 workspace.json，新版本会自动迁移 v2 记录）；Schedule 存储域 v3；新 5 类 Session 持久化事件旧进程会拒。`session-environment` 若关闭则不写 `environment/change`；workspace/schedule v3 仍会写。升级前备份原生存储与 Session 日志；回滚必须停实例并接受升级窗口内的新会话/新存储可能无法在 0.3 完整读取。
- **D4 残余风险（已知限制）**：0.4 `workspaceRegistry.create(path)` 只在某个 Workspace 的默认环境**主目录**等于 path 时复用；本包多处按 `create(host.deskDir)` 取/建新 Workspace。用户在原生编辑里改掉 `私人幕僚台` 的主目录后，下一次本包调用会建第二个同名 Workspace；旧会话/插件数据不丢，但 Workspace 分组可能分裂。关闭 `session-environment` 不能修复；本轮不固化 workspace id，记为限制并把该场景纳入实施期实机/组合验证。

### 历史 ADR 与否决边界核对

- 已查 `docs/contracts/{product,presets,security,data-model}.md` 直链、`notes/implemented/architecture/2026-12-15-dsh-030-migration-and-boundaries.md`、`notes/rejected/`、`_backlog/triggers.md` 与活跃 `notes/`：既有“vendor 只读、断代不双版本、CUA 关闭、core 零 DSH 依赖、静默运行、不把授权弹窗做成常规步骤”边界继续成立；0.4 跨 minor 需要新的架构 Note，旧 0.3 Note 保留为历史并互链。
- 本仓历史先例：`261215-upgrade-dsh-030.md` 的跨 minor 换包版本、`261218-upgrade-dsh-030-rc4.md` 的同线只收 `engines.dsh` 下界；本轮跨 minor，换包版本 + 收新下界 + 清旧上限。
- 重议触发已在 0.4.0-rc.2 上复扫：`tool-fs-search/src/glob.ts` 与旧 pin 无变更（path+斜杠 pattern 绕行条款保留）；`ui-conversation` 仍固定 `placeholder.hero`，未见可配置项/slot；0.4 新增 `auxiliary-model`/`session-search`/`session-environment`，但未发现原生长期记忆/知识分级 catalog/技能成长闭环等价物；Node engines/CI 仍 24；`ui-layout` 产品标题仍由环境变量/locale 决定；`web-fetch-http` 仍走 undici，无连接级 lookup/egress 钩子。未退役 `triggers.md` 行。

### 已拍板

1. **目标 pin**：`dsh-v0.4.0-rc.2`，唯一升 pin 通道 `pnpm sync-dsh -- --tag dsh-v0.4.0-rc.2 --confirm-human-sync`。
2. **本轮第一优先**：先让插件在 0.4 上可安装/激活/运行；新上游功能默认不扩面。
3. **断代**：`dsh-smart-assistant@0.6.0`、`engines.dsh=">=0.4.0-rc.2 <0.5.0-0"`，不保留 0.3 双兼容。
4. **D1（用户选择）**：`auxiliary-model-session-title` 配 `model: primary`，自动标题跟随会话主模型，保持 0.3 的日志主路由。
5. **D2（用户选择）**：在 `cabinet-core` 关闭 `product-analytics` 与 `desktop-product-telemetry`，保持 0.3 Web 不自动发产品遥测的默认。
6. **D3（用户选择）**：在 `cabinet-core` 关闭 `session-environment`，不把 Workspace 环境附加文件夹自动变成所有席位的可写根/上下文；多文件夹能力待逐席授权合同设计后再开。
7. **D4/D5（agent 计划决定）**：D4 本轮只记录限制/实机覆盖，不持久化 workspace id；D5 保留本地 `session-search-sqlite`（不新增外发路径），不动 Cabinet 的 `session-query-sqlite`。
8. **Note**：新建 `notes/implemented/architecture/2027-01-01-dsh-040-migration-and-boundaries.md`，`去向：implemented`；0.3 Note 保留历史并互链。

## 方案与取舍

1. **promote 后再动源码/pin**：研究已定性并建本卡；接下来先提交研究、题名页与本卡，再升 pin。
2. **升 pin 与根 workspace 配置按顺序落地**：目标 tag 删除旧 pi-ai 补丁，而新补丁文件只有 checkout 后才有；先用唯一通道 `--no-install --no-typecheck` 的明确部分移 pin（不写 verified），对齐根 `pnpm-workspace.yaml`（pi-ai override 固定 1.11.0/补丁路径/release-age），再真装、`prepare.sh`、`gen-paths`、typecheck，最后重跑完整 `sync-dsh` 才写 `0.4.0-rc.2: verified`。`--no-install/--no-typecheck` 只用于拿 checkout，不是最终验收。
3. **只改本仓适配层**：`brain-hooks` 类型图入口与 base paths/Gate 6、客户端 colon 键与测试扫描、组合死引用、闭集/headless/测试装置、根 workspace 依赖版本、版本与文档；不碰 vendor。Gate 1–4 冻结体积不改。
4. **保持自研召回架构**：保留 `sessionQuery` 与 `session-query-sqlite` 覆盖；不因新 `sessionSearch` 换路，除非后续证明旧路径失效且新路径有同等污点/密级语义。
5. **D1–D3 以显式覆盖落地**：每个新增 override 都登记 `docs/contracts/product.md` 台账（D2/D3 纳入安全红线/闭集 `mustDisable`），D1 断言组合中 `model: primary`；关闭不改变插件可用性，用户仍可用 profile patch 自行选择。
6. **工作区 v3 兼容取“用法不变 + 测试改形状”**：生产只用 `ws.id`、`workspaceId`、归档集合；测试改读 environment 主目录；不手工写/回退 Workspace/Schedule 存储。
7. **headless 与红线保持 fail-closed**：只删除不存在的 workflow 行；新 base 行逐行审阅；CUA、`ui-session-panel`、D2/D3 行继续关闭；`ui-sidebar` 永不关闭。
8. **版本与文档同变更新**：`engines.dsh`、README/AGENTS/架构/合同/工具注释/`export-dist` 的兼容断言与安装手册模板/`release-verification.json` 一致；历史归档和测试 fixture 中的旧版本字符串不机械替换。
9. **不做**：不改 vendor；不兼容 0.3 与 0.4；不借升级接 CUA/auto review；不自动改上游默认隐私/计费行为（D1–D3 是用户明确选择的 0.3 保持）；不手改、提交或伪造 `_dist`（它是 gitignore 的本地生成物；只修生成器，必要时本地跑 `pnpm export-dist`/`dist-freshness` 但文件不入库）；不机械刷新金样。

## 外部结果三要素

- **触发**：用户明确要求把 `vendor/dsh` 从 `dsh-v0.3.0-rc.4` 升级到 `dsh-v0.4.0-rc.2`，并按仓库流程先研究/立卡后落地。
- **用户得到**：`dsh-smart-assistant@0.6.0` 在 DSH `0.4.0-rc.2` 上可安装、可装配、可激活；三档隔离、headless fail-closed、自研召回、UI 与归档行为不退化；D1/D2/D3 保持 0.3 的标题/隐私/单根写面默认。
- **完成条件**：验收表全过；pin/产物/typecheck/全量门禁/真浏览器/全局 0.4.0-rc.2 真安装均有真跑证据；现行文档与迁移 Note 同步；卡与研究按规则归档。

## 验收标准

| # | 行为 | 类别 | 输入/状态 | 通过信号 | 负例/恢复 | 证据 owner |
|---|---|---|---|---|---|---|
| 1 | `vendor/dsh` 精确升到目标 tag | 编排 | 唯一完整通道 `pnpm sync-dsh -- --tag dsh-v0.4.0-rc.2 --confirm-human-sync` | `vendor/UPSTREAM.md` 与 submodule HEAD/detached 一致；vendor 洁净；Gate 5 绿；`release-verification.json` 有 `0.4.0-rc.2: verified` 且只在完整 typecheck 通过后写 | 无确认标志/树脏拒绝；无 typecheck 不写 verified；手改 vendor 红 | `sync-dsh`、Gate 5、验证账本 |
| 2 | 版本边界覆盖 0.4 且拒绝 0.3/0.5 | 编排 | 根/包 manifest | 包/根 `0.6.0` 同步；range 接受 `0.4.0-rc.2`/`0.4.0`，拒绝 `0.3.0-rc.4`/`0.5.0-rc.1`；Gate 6a 绿 | 旧 range/版本不一致红 | `vendor-release.ts`、README/docs |
| 3 | 0.4 类型图与工具链门禁 | 确定性 | `pnpm typecheck` + Gate 6 单测 | 5 个 program 通过；`MessageSourceMap` 只在 `@deepseek-ai/dsh-llm/types`；Gate 6 接受 `.ts` 文件目标且路径双向对齐；Gate 2 文件体积不越冻结上限 | typecheck 合并丢失/Gate 假红 -> 修适配与门禁 | `brain-hooks.ts`、`tsconfig.base.json`、`checks/gates/resolution.ts` |
| 4 | 根 workspace 依赖与图为 0.4 | 编排 | 根 `pnpm-workspace.yaml` + lock+vendor | pi-ai override 固定 1.11.0、八条 release-age/补丁改 1.11.0、`pnpm install` 成功且实际解析 1.11.0；`pnpm gen-paths` 后不再含 workflow 旧 alias；`prepare.sh`/vendor-artifacts 新鲜 | 仍装 1.9.0/1.12.0 或找不到补丁 -> 红 | `pnpm-workspace.yaml`、`pnpm-lock.yaml`、`vendor-artifacts.ts` |
| 5 | 真实组合、三档与 Workspace v3 | 确定性/组合 | `cabinet-composition.spec.ts`、真实控制器套件 + build | Loader 经裸包名解析 built lib；host/roster 激活；3 个旧 `w.path` 测试改 environment 主目录并通过；闭集新增行经审阅；无未审阅活跃行 | 旧 HOST_PLANE/旧闭集/旧 `w.path` -> 修夹具/审阅表，不能跳过 | `tests/host/cabinet-composition.spec.ts` 等 |
| 6 | D1–D3 覆盖生效且可回退 | 确定性/安全 | `cabinet-core.patch.yml` + 组合测试 | 标题槽为 `model: primary`；`product-analytics`/`desktop-product-telemetry`/`session-environment` 仍 disabled；override 台账/红线/闭集门禁一致；用户可用 profile patch 恢复 D1/D5 等非红线选项 | 上游 `!!js` 改动静默打开遥测/多根写面 -> 测试/门禁红 | `patches/cabinet-core.patch.yml`、`docs/contracts/product.md`、`tests/host/cabinet-composition.spec.ts` |
| 7 | 客户端运行在真实 0.4 结构上 | 确定性/UI | 客户端套件 + `pnpm e2e` | `remote:userQuestions` 桥（含测试 double 的 colon 命名与扫描正则）可用；命令/可选服务不炸；Action Board/事项卡/归档/原位作答/Workspace 显示正常；J1–J12 通过 | 点号残留/槽位或 DOM 布局失效 -> 修接线，不弱化断言 | `tests/client/*`、CDP journeys |
| 8 | 自研召回与安全语义不退化 | 确定性/安全 | 真 `sessionQuery` SQLite、taint/recall 套件 | 仍走 `sessionQuery` 且有 `openAt: first-search` 覆盖；机密/外源/归档分类、污点包裹、CJK 回退不变；不误迁 new sessionSearch | 误删索引配置/换服务丢分支 -> 红 | `session-recall-tool.ts`、`cabinet-real-controller-seams.spec.ts` |
| 9 | Headless/红线不退化 | 组合/安全 | overlay/guard/闭集测试 + 真实 `base+headless` | `HEADLESS_CODING_ROWS` 与 overlay 同源；无已删 `tool-workflow` 行；CUA 两行与 `ui-session-panel` 仍 disabled；D2/D3 行在 headless/base 组合不活跃；无新增未审阅隔离面 | 死行/未审阅行/CUA 放开 -> 红 | headless/composition/Gate 8 |
| 10 | 版本/文档/Note/发布口径一致 | 编排 | docs/notes/manifests/tools | 所有现行入口版本/范围/pin 一致；README 说明升级顺序与 D2/D3 默认；迁移 Note 入链；`export-dist` 兼容断言与 headless 模板更新；`_dist` 未手改/未入库；D4 限制已记录 | 旧范围/旧模板残留/Note 断链 -> 红 | Gate 16、文档/清单核对 |
| 11 | 全地板、真宿主可运行 | 编排 | `pnpm check`、`pnpm e2e`、全局 DSH compat-matrix、必要 release/upgrade smoke | 命令真跑绿且有证据；全局 `0.4.0-rc.2` 接受 tarball 并出现 `preset-cabinet-general`；真实启动无插件禁用行/凭据失败行；安装不提前建 Cabinet 数据目录 | 任一真红 -> 不翻 `已结`；环境缺口单列不计绿 | `pnpm check` / compat / release / upgrade |

## 切片台账

| 片 | 状态 | 证据 |
|---|---|---|
| S0 研究、主人拍板与 promote | 已完成 | 三份研究材料 + 题名页 + 本卡；D1–D3 已由 2027-01-01 问答选定；提交 `c9711a04` 先于 pin/源码落地。 |
| S1 升 pin、对齐根 workspace/pi-ai、重建产物、gen-paths、typecheck 暴露 | 已完成 | `sync-dsh --no-install --no-typecheck` 移 pin 后对齐根 workspace；`pnpm install --no-frozen-lockfile` 重解 pi-ai 1.11.0 补丁；`prepare.sh`、`gen-paths`、vendor-artifacts 通过；最终完整 `sync-dsh` typecheck 5/5 并写 `0.4.0-rc.2: verified`。 |
| S2 宿主/客户端适配：类型图、Gate 6、colon 键、workspace v3 测试、D1–D3 覆盖、死 workflow 清理 | 已完成 | `brain-hooks` 改 `/types` + `tsconfig.base` 文件目标 + Gate 6 文件目标单测（缺失/未使用负例沿用既有断言）；3 个 `w.path` 夹具改 mainDirectory/resolveByPath；组合测试断 D1–D3 与闭集；headless SSOT/手册/测试删 `tool-workflow`；未扩 Gate 2 冻结体积。 |
| S3 真实组合/闭集/headless/客户端与浏览器回归 | 已完成 | 真实 Loader 组合（`cabinet-composition.spec.ts` 16/16）、客户端套件、`pnpm e2e` 12/12 全绿；闭集新增 0.4 行与 mustDisable 断言。 |
| S4 版本断代、文档/Note/发布口径（含 D4/D5 记录） | 已完成 | 根/包 `0.6.0`、新 engines、README/AGENTS/架构/合同/export-dist 手册模板同步；迁移 Note 与三处 owner 入链落地；eval `prompt_sha` 在真实 live 3 case×repeat 3 后刷新。 |
| S5 全地板、真宿主安装、trigger 复核与收口归档 | 已完成 | `pnpm check` 235 文件 1952/1952 + 17/17；`release-smoke`、`compat-matrix`（全局 0.4.0-rc.2）、`pack-parity`、`upgrade-smoke`、`export-dist` 全绿；`vitest.config` afterEach 清理超时余量 60s；trigger 复核见「已知与未决」与迁移 Note。 |

## 关闭条件

验收标准 1–11 全绿；S0–S5 每片有真跑命令与证据；D1–D3 覆盖与 D4/D5 记录随迁移 Note/文档落地；`审查：`/`去向：` 已记；`vendor/dsh` 无手改；卡翻 `已结` 并归档，研究题无活消费者后按规则归档；`pnpm verify` 与适用发布证据通过。

## 去向

`implemented` — 已落 [升级 DSH 0.4.0-rc.2 架构边界、测试基线与分发版本 0.6.0](../../../notes/implemented/architecture/2027-01-01-dsh-040-migration-and-boundaries.md)，并在 `docs/contracts/product.md`、`docs/contracts/security.md` 与 `docs/architecture.md` 挂活入链。
