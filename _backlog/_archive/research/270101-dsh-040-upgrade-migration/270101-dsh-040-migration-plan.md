---
topic: DSH 0.3.0-rc.4 -> 0.4.0-rc.2 全仓迁移计划
intent: 先把 dsh-smart-assistant 升级后可安装、可激活、可运行，再完成版本断代、证据与收口
---

# DSH 0.3.0-rc.4 → 0.4.0-rc.2 全仓迁移计划

> 状态：研究计划（未实施）。基线：`vendor/dsh = dsh-v0.3.0-rc.4`（`22a53e17f6b4c380`）→ 目标 `dsh-v0.4.0-rc.2`（`29eacede0b60be1d`）。今天的全局 DSH 已是 `0.4.0-rc.2`，但本仓仍钉在旧 tag，所以“源码能编译”不等于“装进新宿主能运行”，两套证据都要。
>
> 一手依据：[上游迁移手册](/Users/bowhead/deepseek-harness/_misc/plugin-migration-0.3.0-to-0.4.0/00-index.md)（基线 `dsh-v0.3.0-rc.4` → `dsh-v0.4.0-rc.2`，含 01–06 分章与 06 的源码级差异清单）、上游 0.4.0-rc.2 源码检出 `/Users/bowhead/deepseek-harness`（同一 tag 可 `git show`/`git diff`），以及本仓当前 `packages/dsh-smart-assistant/` 的真实源码、补丁、测试与发布脚本。

## 一、结论与实施原则

1. **第一位是插件可运行**：先过安装预检、组合装配、插件激活、工具/UI 基本功能，再谈文档与发布；不把“主机 0.4 的新功能都接上”当成同轮目标。
2. **只走唯一升 pin 通道**：用户本轮已明确要求升级到 `dsh-v0.4.0-rc.2`，满足人类显性要求；执行 `pnpm sync-dsh -- --tag dsh-v0.4.0-rc.2 --confirm-human-sync`，不手改、不切分支、不补丁 `vendor/dsh`。`sync-dsh` 的 typecheck 失败时不得写 `verified`；修到通过后重跑同一命令补记。
3. **跨 minor 硬断代，不双版本兼容**：分发包版本从 `0.5.2` 断代到 `0.6.0`；`engines.dsh` 收紧为 `>=0.4.0-rc.2 <0.5.0-0`；Node/pnpm 门槛不变（上游仍为 Node `^24.22.3 || >=26.13.1`、pnpm `11.28.5`）。这不是授权凭据，只是与升级决定一致的版本边界。
4. **先编译、再组合、再真宿主、后发布**：pin → vendor 产物 → 生成 paths → typecheck → 实质上真实 Loader/Vitest → 全局 0.4.0-rc.2 真安装 → 浏览器 e2e/发布面。不能用旧 `vendor lib` 或旧 `tsconfig` 的结果充数。
5. **对迁移手册逐条核到本仓**：手册是作者视角的变更总表，不是本仓的适配清单；本仓自己特有的 `session_recall` / 三档组合 / headless 红线 / 闭集雷达 / 工作区归档 / 发布门禁都要单独核。上个 minor 升级就抓到过手册未覆盖的 `ctx.root` 等盲区。
6. **保持红线不变**：`src/core` 零 `@deepseek-ai/*`；不把 `@deepseek-ai/*` 写进 `dependencies`；不改 `vendor/dsh`；CUA 两行继续关闭；不借升级重新打开已否决路线；不擅自把插件产品行为改成上游新默认。

## 二、上游破坏面 × 本仓命中矩阵

| 面 | 上游 0.4 变化 | 本仓扫描结果（pin 前静态） | 等级与动作 |
|---|---|---|---|
| 引擎预检 | `0.4.0-rc.2` 不满足现行 `>=0.3.0-rc.4 <0.4.0-0`（`includePrerelease` 下仍按 `<0.4.0-0` 拒绝） | 根/包 `package.json` 均锁旧范围 | **P0 必改**：新范围和包版本断代 |
| 根 workspace 依赖/补丁 | 上游 `pi-ai` 1.9.0 → 1.11.0，补丁文件与 release-age 名单随版本改名；上游不再用 override 压 pi-ai（靠其 lock 解析 1.11.0） | 根 `pnpm-workspace.yaml` 仍 override `@earendil-works/pi-ai: 1.9.0`、release-age 八条仍写 1.9.0、`patchedDependencies` 指向 `vendor/dsh/patches/@earendil-works__pi-ai@1.9.0.patch`；新 tag 只有 1.11.0 补丁；当前 registry 已有 1.12.0，没有上限时会把补丁判为 unused | **P0 必改**：把根 pi-ai override 固定到 1.11.0（不删除，解释见 S1）、八条 release-age 改 1.11.0、补丁路径改 1.11.0；否则要么装旧 1.9.0，要么 `ERR_PNPM_UNUSED_PATCH` 或静默漂到 1.12.0 |
| Cordis 服务键 | `.` 关联键迁移 `:`，本轮静默归一化，下轮删兜底 | 客户端可选桥/读取仍用 `remote.userQuestions`（`src/client/index.ts`、`matter-cards.tsx`、`contract/runtime.ts` 及测试） | **P1 必迁**：改成 `remote:userQuestions`，保留属性读取 `ctx.remote.userQuestions`，测试同步，消灭下一轮定时炸弹 |
| timer | `timer` → `std:timer`，注入旧键不激活 | 生产源码无 `ctx.timer`/`inject timer`；使用的是 Node `setTimeout` | 不改；保留扫描/测试，防回归 |
| 事件第三参 | `ctx.on/once` 第三参不再接受布尔 | 全仓扫描无布尔第三参 | 不改；typecheck 与门禁复验 |
| workflow/Ralph 包族 | 八包删除、`workflowEngine` seam 删除 | 无 import；但补丁里有 `workflowEngine: true` 隔离键（x3）、headless 仍禁 `tool-workflow`、`HEADLESS_CODING_ROWS` 仍含该行、测试仍期待它；策略目录/禁用 slug 里有历史名 | **P1 清理**：删死隔离键与死 overlay 行，更新 headless SSOT/测试；保留工具策略里的 deny 名称作为防御纵深，不把它当已安装能力 |
| LLM 类型图声明 | `MessageSourceMap` 等必须在 `@deepseek-ai/dsh-llm/types` 声明，根模块声明会碰撞/丢合并 | `src/host/brain-hooks.ts` 仍 `declare module '@deepseek-ai/dsh-llm'` | **P0 编译面必改**：改到 `/types`，值导入 `createUserMessage`/`ContextFormed` 保持根导入；全仓搜同类声明 |
| 类型图路径与 Gate 6 | `@deepseek-ai/dsh-llm/types` 是文件导出（`src/types.ts`），不是一个带 `index.ts` 的目录 | `tsconfig.base.json` 没有该子路径；Gate 6 的 `importResolutionProblems` 要求每个直接导入的 `@deepseek-ai/*` 都有 base paths 且目标目录存在 `index.ts` | **P1 工具链必改**：加 `@deepseek-ai/dsh-llm/types` 映射与 `import type {}`；让 Gate 6 接受 `.ts` 文件目标并补负例/正例测试（否则要么 typecheck 合并丢失，要么 Gate 6 假红） |
| 辅助模型 | title/timeline/translation 统一到 `auxiliary-model`；退役配置会阻止对应行 | 本仓不配置 translator/timeline/session-title provider；`sessionTitle.rename` 仍走原生日志 | 不改配置。**记录行为风险**：默认辅助模型可能改变标题请求的提供方/计费；升级后实机观察，不在本轮擅自改上游默认 |
| 模型目录/LLM 类型 | pi-ai 两轮删模型；`LlmError` 新增 traceId 等 | 本仓只做模型选择/effort 桥，不硬编码目录条目；需 typecheck/实机验证 | 不改源码；真 Web 选择器/effort 列为实机项 |
| `sessionQuery` / 新 `session.search` | 侧栏和实验模型工具改走 `ctx.sessionSearch`；`sessionQuery.openAt` 不再是新搜索入口 | **本仓 `session_recall` 直接使用 `ctx.sessionQuery.searchSessions/listSessions/filterEvents/readTitleSnapshots`**；目标 0.4.0-rc.2 仍保留这些 API 与 `openAt` 语义 | **不能误删本仓 `session-query-sqlite` 覆盖**；保留 `openAt: first-search` 供自研召回，另用真实 SQLite 测试确认返回形态/污点包裹不回退 |
| workspace v3 | Workspace 改 environment 资源列表，存储域升级、v3 自动迁移旧记录；UI/Client 的 Workspace 形状改变 | 生产只取 `ws.id`，以 `workspaceId` 建 Session、用 `archiveSession/unarchiveSession/pinSession/archivedSessionIds`；未读 `Workspace.path` | 生产 API 仍需 typecheck 实证；测试/真实栈若依赖旧形状要改；升级后验证旧 workspace 记录与既有归档仍能工作 |
| workspace RPC / client | `WorkspaceLocation{path,hostId?}`、workspaceId 寻址、session-stop 列表等 | 本仓无 `WorkspaceFileScope`/`workspace/follow`/旧 `/client/directories` 直呼；客户端用 `uiWorkspace.openSession/archive...` 与 `useWorkspaces` 的归档集合 | 实机核 UI/归档；typecheck 暴露形状差异；不主动迁未使用的 RPC |
| `session.fork`/`agentCarrier`/`outputSchema`/`agentLoop.create` | 删除/收窄 | 静态扫描本仓生产代码零命中（自研 dispatch 用 `subagents.startActivation`/`sendMessage`/`interrupt`） | 不改；升级后用 typecheck + dispatch 套件复验 |
| `agent/request-error` → `agent/request-finish` | 监听错误收口事件需改 | 本仓监听 `agent/request`（改 maxTokens）、`session/event` 等，未监听 `agent/request-error` | 不改；核对 agent 生命周期测试 |
| PTC/exec-host/compaction | PTC 删三配置键；`tool-exec-host` 改名；compaction 参数变化 | 本仓未挂 PTC/exec-host；不消费 `compactionRetries`（eval case 里的 `compactionRetries` 是评测样本字段，非 DSH 组合配置） | 不改；核组合 dump，避免被误判为仍需旧配置 |
| 客户端组合拆分 | 自定义组合需 `client-commands` + `ui-commands`、`client-input-trigger` + `ui-input-trigger`；`commandUi` 只剩 `register/decorate/dismiss` 等 | 标准 web-app bundle 已带两对；本仓只 `ctx.inject(['commandUi'])`，不导入 provider 值；未直接注入 `inputTriggers` | 不改生产；真实装配测试/闭集雷达更新；若测试用自建 bundle 要补齐 |
| 转录/滚动/预览 | `scrollMark`/`newFilePreview`/`ChatSnapshot.legacy` 等 | 静态扫描无这些 API 使用；本仓自绘 UI 需实机看宽度/滚动 | 不改生产；e2e/实机检查 UI 是否变宽或错位 |
| credentials 启动 | credentials 行失败会阻止 profile 启动 | 本仓不定义 credentials 行；测试/发布栈需保持可用凭据存储 | 不改；真启动日志核验 |
| 默认组合新行 | 0.4 base/web 新增 `auxiliary-model` 及四 slot、`session-search-sqlite`、`session-environment`、`input-trigger`、`client-commands`、`ui-code-viewer`；`ui-workflow-run` 退场；Web 遥测条件变化 | `tests/host/cabinet-composition.spec.ts` 闭集雷达仍列旧 0.3 活跃集；HOST_PLANE 可能缺新服务 | **P1 必改**：更新闭集审查清单/测试装置并逐行判断是否为红线；不盲目把新行全当安全。CUA 行仍按既有否决关闭 |
| Headless 装配 | 新 base 行/删除 workflow 行 | headless overlay 仍禁已删 `tool-workflow`；`HEADLESS_CODING_ROWS` 与实际 overlay 必须同源 | **P1 清理**：更新 SSOT/overlay/测试；Headless fail-closed 守卫要验证新组合不会把编程/外网面漏出来 |
| 文本文件权限 | 新建文本文件请求 0644（受 umask） | 本仓不依赖旧 0666 默认 | 不改；发布/浏览器核读写 |
| CUA | 坐标/系统输入/helper 变化 | CUA 两行仍 `disabled: true`；无 CUA 调用 | 不改，继续关闭；不因 0.4 放开 |
| 会话存储单向性 | 新写入 5 类事件旧进程会拒 | 回滚风险，不在生产代码层 | 写进升级/回滚说明；升级后不让旧 DSH 读新日志；备份/停止实例步骤 |

> 命中判定方法：本仓源码用针对性 `rg` 扫旧符号（`ctx.timer`、布尔第三参、`agentLoop.create`、`agentCarrier`、`outputSchema`、`executionMode`、`scriptPersistence`、`replScoped`、`/client/directories`、`session/page`、`session/search`、`scrollMark`、`newFilePreview`、`workflow` 包名等）；上游 0.4.0-rc.2 源码用 `git show dsh-v0.4.0-rc.2:<path>`/`git diff dsh-v0.3.0-rc.4 dsh-v0.4.0-rc.2 -- <path>`；最终以 typecheck/真实组合为准，静态零命中不替代运行证据。

## 三、实施切片（先让插件跑起来，再收口）

### S0 · 研究定性与推敲打磨（先不建 issue）

- 新建研究题目录与题名页（已有）；写三份材料：宿主运行时命中、客户端/组合命中、本迁移计划。
- 把候选 issue 只作为研究草案放在研究题目录；不写进 `_backlog/issues/`、不写进活跃卡索引。逐项复核证据、反例与“不做”清单，尤其是会改变插件产品行为的取舍（见下）。
- 完成 ADR 三步找法：`docs/contracts/{product,presets,security,data-model}`、`notes/implemented/architecture/2026-12-15-dsh-030-migration-and-boundaries.md`、`notes/rejected/`、`_backlog/triggers.md`、活跃 `notes/`；确认无否决本升级的边界，识别可复用的 0.3.0 迁移决定与需要新写的边界事实。

**退出条件**：所有结论有一手来源或可复跑探针；未决项明确标出且不阻塞迁移；尚未改变 `vendor/dsh`、尚未 promote issue。

### S0-P · Promote 为正式 issue（研究足够有信心之后）

- 把草案按 `_backlog/issues/README.md` 的完整形状迁入 `_backlog/issues/270101-upgrade-dsh-040-rc2.md`，写明用户本轮已显性授权、基线/目标、验收标准、切片台账、方案与取舍。
- 把研究题页的消费者/产出的卡改成正式相对链接，翻 `status: 已定性` 并填结论；活跃研究索引与活跃 issue 索引同步。
- **只有完成 promote 后才进入 S1**；promote 不是实施许可，用户本轮已给的点名授权覆盖 S1–S5 的实施。

### S1 · 升 pin 与恢复可编译（唯一需要人类确认标志的一步）

1. 记录升级前证据：`vendor/dsh` detached 且洁净、当前 `engines.dsh` 拒绝目标版本的 semver 取证、当前包版本/范围清单。
2. 先处理根 `pnpm-workspace.yaml` 的配套依赖：目标 tag 把 `pi-ai` 从 1.9.0 提到 1.11.0，并删除了旧补丁文件。因为补丁路径只有在 pin 移后才存在，先用唯一通道的明确部分运行移 pin（不写 verified）：
   ```sh
   pnpm sync-dsh -- --tag dsh-v0.4.0-rc.2 --confirm-human-sync --no-install --no-typecheck
   ```
   然后对齐根 `pnpm-workspace.yaml`：把 `@earendil-works/pi-ai` 的 override **固定为 1.11.0**（上游去掉 override 是因为其 lockfile 已解析 1.11.0；本仓删掉后新解析会取 registry 上更新的 1.12.0，令只匹配 1.11.0 的补丁 `ERR_PNPM_UNUSED_PATCH`）、八条 `minimumReleaseAgeExclude` 改 1.11.0、`patchedDependencies` 改为 `vendor/dsh/patches/@earendil-works__pi-ai@1.11.0.patch`；逐段对照 `vendor/dsh/pnpm-workspace.yaml` 确认没有其他漂移。也可先跑完整 `sync-dsh` 让它因旧补丁路径/旧 override 失败，但不得把失败当 verified。最终必须再跑一次完整的：
   ```sh
   pnpm sync-dsh -- --tag dsh-v0.4.0-rc.2 --confirm-human-sync
   ```
   预期：pin/簿记更新；typecheck 可能因新类型图/新 API 失败，失败时 **不要** 期待 `release-verification.json` 出现新行，也不要手写 `verified`。`--no-install/--no-typecheck` 只服务于“先 checkout 出补丁文件”的排序，不构成最终验收。
3. 重建 vendor：`bash tools/dev/prepare.sh`（或按脚本提示分阶段 build deps/native/lib/web）；检查 stamp 新鲜。
4. `pnpm gen-paths` 重新生成 `tsconfig.tsx.json`，避免旧 alias 造成“缺模块”假故障；安装根/包依赖，清点是否引用了已删包（本仓 manifest 目前没有 workflow 八包，重点看生成产物与测试装置）。
5. 跑 `pnpm typecheck`，把错误按“真上游 API 漂移 / 测试夹具旧形状 / tsconfig/构建产物陈旧”分类记录到卡。先修最小编译面：`brain-hooks.ts` 的类型图声明移到 `@deepseek-ai/dsh-llm/types`；其余按 typecheck 实际报错处理，不猜。
6. 若 typecheck 因代码尚未适配而失败，pin 已移动但兼容声明仍不写；适配完成后重跑 `pnpm sync-dsh -- --tag dsh-v0.4.0-rc.2 --confirm-human-sync` 取得 `verified`。最终 `release-verification.json` 必须含 `0.4.0-rc.2: verified` 且只在真 typecheck 通过后出现。

**退出条件**：pin 精确为 `dsh-v0.4.0-rc.2`、vendor detached/洁净、vendor 产物可被当前消费者解析、typecheck 通过（或明确的下一步编译切片）。注意 `sync-dsh` 的 `--no-install`/`--no-typecheck` 只能用于拿证据，不能作为最终验收。

### S2 · 宿主/运行时适配（先保插件激活与核心行为）

- 类型图：修 `MessageSourceMap` 声明入口；全仓同名声明扫描一次，确认没有第二处；按上游指南加 `import type {} from '@deepseek-ai/dsh-llm/types'`，并在 `tsconfig.base.json` 加文件目标 paths；同步扩展 Gate 6 的路径存在判断与单测，接受 `.ts` 文件目标（仍拒绝不存在的路径/目录无 index）。
- Cordis 服务键：客户端 `remote.userQuestions` → `remote:userQuestions`（桥的 inject、读取、OptionalServiceMap、测试 stub/provide 全链一致）；保留 `scope.remote?.userQuestions` 属性读取。
- 组合死引用：删除三档预设 `workflowEngine: true` 隔离；删除 headless `tool-workflow` 行；更新 `core/ifc/tool-catalog.ts` 的 `HEADLESS_CODING_ROWS`、`host/headless-guard.ts` 包名集合、`headless.patch.yml`、相关测试和 README 的 headless 禁用清单。**保留** `tool-policy`/tool-catalog 里对 `workflow`/`run_workflow` 的全局 deny（这是对不明来源工具的防御，不依赖包还存在）。
- 重跑现有主机测试：`pnpm test:spec` / 逐文件 `pnpm exec vitest run tests/host/...`；重点观察真实组合测试的 HOST_PLANE 是否需要新增 base 行、workspace v3 夹具是否仍成立、`sessionTitle`/schedule/subagent 接口是否变化。新增测试装置只在“真实组合需要”时加，不把 stub 扩成假绿。
- 必改的旧 v3 测试夹具：`tests/host/cabinet-real-controller-seams.spec.ts`（`w.path` 两处）、`tests/host/cabinet-service-contracts.spec.ts`、`tests/host/cabinet-host-and-roster.spec.ts` 改为 `w.defaultEnvironmentId` + `ctx.workspaceRegistry.environments.mainDirectory(...)`；不要用宽松 `as` 保留旧字段。`tests/host/helpers/real-web-stack.ts` 若要证明新默认行为，按需挂 `sandbox-policy`/`session-environment`/`auxiliary-model*`/`session-search-sqlite`；本轮 D2/D3 是关闭覆盖，至少要在真实组合中证明它们不生效。
- 保留 `session_recall` 的 `sessionQuery` 路径和 `cabinet-core.patch.yml` 的 `session-query-sqlite` 覆盖；若目标源码确认某方法形状改变，再在 `session-recall-tool.ts` 适配并加/改边界测试，不切换到不保污点分支的新服务。
- 真实旧数据检查：用现有升级/真实控制器测试或隔离 home 核 `workspaceRegistry` v3 自动迁移、已归档/固定 Session 集合、`workspaceId` 建会话与 `archiveSession({stopActivity:true})`；不改用户数据目录。
- Gate 2 模块名加固不纳入本轮：`architecture-boundary.ts` 属冻结的 Gate 1–4 体积（`docs/policy.md` 第 5 条），本轮只靠 `pnpm typecheck`、`@deepseek-ai/dsh-llm/types` 直接导入与代码复核守住，不扩大该文件；如需机械门禁，另立过程变更。Gate 6 的 `resolution.ts` 不受此冻结，文件目标检查与其单测照做。
- D2/D3 的组合落地：`cabinet-core.patch.yml` 增加 `product-analytics`、`desktop-product-telemetry`、`session-environment` 的 `disabled: true`；把三行登记进 `docs/contracts/product.md` override 台账/安全红线与 `tests/host/cabinet-composition.spec.ts` 的 `mustDisable`，并让组合断言覆盖“三者不活跃”；同步更新 generated atlas（`pnpm docs:atlas`），不要手改生成物。
- D1 的组合落地：`cabinet-core.patch.yml` 增加 `auxiliary-model-session-title` 的 `config: { model: primary }`，在组合测试中断言；确认 `session-log-deepseek` 的既有默认不因标题路由重新引向 DeepSeek。

**退出条件**：typecheck 通过；至少一个真实组合测试能激活 `cabinet-host`/`cabinet-roster`；核心 host 套件无未解释的红灯；没有把旧 pin 的 lib 偷偷带进测试。

### S3 · 客户端、默认组合与闭集雷达

- 更新 `tests/host/cabinet-composition.spec.ts` 的 `reviewedActiveIds`：删除上游已退场的 `ui-workflow-run`，从活跃集移除被本包禁用的 `session-environment`/`product-analytics`/`desktop-product-telemetry`，逐行加入剩余 0.4 活跃新行（`auxiliary-model`、四个 `auxiliary-model-*` slot、`session-search-sqlite`、`input-trigger`、`client-commands`、`ui-code-viewer`），以实际 `composeEntries` 输出为准；把三条禁用行加进 `mustDisable`，并更新注释里的 0.3 字样。闭集雷达不求值 `!!js disabled`，所以 Web 遥测/环境行的关闭必须由显式 override 与 `mustDisable` 断言证明，不能靠 allowlist 的旧条目。
- 在 `tests/host/cabinet-composition.spec.ts` 补/改断言：新活跃集经审阅；headless 期望禁用集与 overlay 同源（删除 `tool-workflow`）；`auxiliary-model-session-title` 的 `model` 为 `primary`；`product-analytics`/`desktop-product-telemetry`/`session-environment` 仍 disabled；`ui-code-viewer`/`client-commands`/`input-trigger` 不会因缺依赖导致组合失败。
- 客户端回归：`pnpm test -- tests/client`/适用 spec；重点 `assembled-web-boot`、`slot-runtime-integration`、`cabinet-ui-slots`、`action-board-and-native-ux`、`matter-cards`。若测试夹具需要新服务，按真实 web-app 组合补，不把测试改弱。
- 真浏览器：`pnpm e2e`（J1–J12）；若失败先区分上游 DOM/槽位改变与本仓接线，再修；保持 UI 宽度/滚动/归档/原位作答/工作区显示验证。

**退出条件**：客户端与真实组合套件通过；闭集雷达没有未审阅活跃行；headless 守卫与 overlay 一致；CUA 红线仍绿。

### S4 · 版本断代、发布与文档事实

- 根与包 `package.json` 同步升至 `0.6.0`；包 `engines.dsh = ">=0.4.0-rc.2 <0.5.0-0"`；`engines.node` 按 vendor 实际保持 `^24.22.3 || >=26.13.1`；`packageManager` 按 vendor 对齐。
- 更新现行入口：根 `README.md`、`AGENTS.md`、`docs/architecture.md`、`docs/contracts/product.md`（分发包版本/范围/vendor override 台账与新增 D1–D3 行）、`docs/contracts/security.md`（如需要补多根/遥测边界）、`packages/dsh-smart-assistant/README.md`（范围、版本、升级顺序、遥测/多根说明）、`tools/maintenance/sync-dsh.ts` 注释示例、`checks/release/{compat-matrix,pnpm-matrix}.ts` 注释、`tools/release/export-dist.ts` 的兼容断言（改为接受目标 0.4.x/拒绝旧 0.3 与下一 minor，具体 expected 按新范围）与 headless 清单（删 `tool-workflow`）、`packages/dsh-smart-assistant/release-verification.json`。历史 issue/archive/旧 note 与测试 fixture 里的旧版本字符串不当现态回填。
- `_dist/` 是 gitignore 的本地生成物：不手改、不提交、不把现存 0.5.0 tarball/安装手册当 0.6.0 发布物；只修正生成器 `export-dist` 的文案/兼容断言。若要做发布自证，修好后在干净树本地 `pnpm export-dist`/`dist-freshness`，其文件不加入提交。
- 新 Agent Note（`notes/implemented/architecture/2027-01-01-dsh-040-migration-and-boundaries.md`，类目与格式按 `notes/README.md`）：记录跨 minor 断代、保留 `sessionQuery` 自研召回、Cordis colon 迁移、workspace v3 兼容边界、新默认行取舍、测试与实机证据。0.3.0 Note 保留为历史并在 Related 链到新 Note；同步 `docs/contracts/product.md` / `docs/architecture.md` 的决策正本入链（Gate 16）。

**退出条件**：所有现行文档/清单与 pin、版本、范围一致；无旧包版本/旧范围残留导致门禁或用户误解；Note 与卡去向符合规则。

### S5 · 全地板、真宿主安装与收口

1. `pnpm check`（build → typecheck → lint → dup → 全量 Vitest → verify 16 门）；任何金样/测试变更逐条说明原因，不机械刷新。
2. `pnpm e2e`（真浏览器旅程，隔离 `runtime/e2e/`）；必要时 `pnpm walk:dirty` / `pnpm preflight` 看原生 UI 变化。
3. 真宿主安装（不改本仓 `runtime/harness-home`）：`pnpm compat-matrix -- --dsh <global-dsh-path> --version 0.4.0-rc.2 --expect install`，确认全局 0.4.0-rc.2 能接受 tarball、组合出现 `preset-cabinet-general`、安装不提前建数据目录；必要时再用隔离 home 启动 Web 看插件行激活/无禁用行。
4. 发布面：`pnpm pack-parity`、`pnpm release-smoke`、`pnpm upgrade-smoke`（至少跑与本次引擎/组合相关的；证据要真跑，不以“CI 会跑”代替）。若运行 `pnpm check:ci`，把其真实结果和已知环境噪声分开记录。
5. 收口：完成验收表、`审查：`、`去向`；在卡 `git mv` 进 `_backlog/_archive/settled_issues/`，研究题最后一个消费者离开后整目录迁 `_backlog/_archive/research/` 并补归档行；更新两个索引；不能手改 `_archive/ledger.json`。`pnpm verify` 绿后再提交。

**退出条件**：全地板与真宿主证据成立；卡/研究归档、索引、Note 入链在同一收口变更中完成。

## 四、验收标准（对应 issue 卡）

| # | 行为 | 触发/输入 | 通过信号 | 负例/恢复 |
|---|---|---|---|---|
| 1 | 唯一合法 pin 移动 | `pnpm sync-dsh -- --tag dsh-v0.4.0-rc.2 --confirm-human-sync` | `vendor/dsh` detached at tag；`UPSTREAM.md` tag/SHA/日期一致；vendor 无手改；Gate 5 绿 | 没 `--confirm-human-sync` 拒绝；vendor 脏拒绝 |
| 2 | 宿主预检不再禁用插件 | 根/包 `package.json` | 新 range 满足 `0.4.0-rc.2`/`0.4.0`，拒绝 `0.3.0-rc.4`/`0.5.0-rc.1`；Gate 6a 绿 | 旧 range/版本不一致红 |
| 3 | 0.4 类型图可编译 | `pnpm typecheck` | 5 个 program 全过；`@deepseek-ai/dsh-llm/types` 声明生效，无根模块碰撞 | 任何 API 漂移 -> 修本仓调用点，不碰 vendor |
| 4 | 组合/CS 组合仍真实装配 | `tests/host/cabinet-composition.spec.ts` + build | Loader 经裸包名解析 built lib；三档 preset 注册；`cabinet-host` 激活；3 个 `Workspace.path` 测试改用 `environments.mainDirectory` 并通过；闭集无未审阅新行；D1–D3 三组覆盖在真实组合中断言 | 旧 HOST_PLANE/旧闭集/旧 `w.path` -> 修夹具与审查表，不能跳过 |
| 5 | 客户端服务键与 UI 兼容 | 客户端套件 + e2e | `remote:userQuestions` 桥可用；`commandUi`/命令注册/可选服务不炸；J1–J12 与核心 UI 行为通过 | 盲留点号 -> 下一轮 break；UI 错位/无回答 -> 修接线 |
| 6 | 自研召回/安全边界不退化 | 真实 `sessionQuery` + taint 套件 + host 测试 | `session_recall` 仍走 `sessionQuery` 且有 `openAt` 覆盖；机密/外源/归档分类与包裹不变；工作区归档语义不回退 | 误删索引配置/换服务丢分支 -> 红；不得以“上游新 search”绕过污点 |
| 7 | Headless fail-closed 与红线 | headless overlay/guard 测试 + 组合 dump | `HEADLESS_CODING_ROWS` 与 overlay 同源；无已删 workflow 行；CUA 两行仍 disabled；D2/D3 行仍 disabled；D1 标题只走主模型；无新增未审阅隔离面 | 死行/遥测/多根写面被静默打开 -> 门禁/测试应暴露 |
| 8 | 版本/文档/发布载体一致 | 全部现行入口 | 包/根版本 `0.6.0`；范围新；README/AGENTS/架构/合同/注释/验证账本一致；迁移 Note 入链；卡与研究方向按规则归档 | 旧范围/旧 pin 文本残留 -> Gate/人工检查红 |
| 9 | 全地板与真宿主可运行 | `pnpm check`、`pnpm e2e`、`compat-matrix`、必要 release smoke | 真跑命令绿且有证据；全局 `0.4.0-rc.2` 接受 tarball 并装配 preset；无凭据/插件禁用行 | 任一红 -> 不翻 `已结`；环境缺口单独列出不计绿 |

## 五、关键取舍（证据收敛后由主人拍板）

以下是把“升级后会安静改变既定行为”的 0.4 新默认单独拎出来，不把测试绿当成已经批准：

> **已拍板（2027-01-01，主人选择）**：D1 固定 `model: primary`；D2 关闭 `product-analytics` 与 `desktop-product-telemetry`；D3 默认关闭 `session-environment`。三者都按“保持 0.3 行为/安全姿态”落地，须登记 override 台账、组合/闭集断言与迁移 Note。D4 本轮只记录限制并实机覆盖；D5 保留本地新索引。

| # | 决策 | 证据与后果 | 建议 |
|---|---|---|---|
| D1 | 自动标题是否固定走会话主模型 | 0.3 的 `session-title-llm` 在未配置 route 时使用日志里捕获的主请求路由；0.4 新增 `auxiliary-model-session-title` 默认走共享 auxiliary 的 `automatic`（DeepSeek Flash 账号 → API key → 主模型）。自动标题可能把内容交给与主模型不同的提供方、改变计费；本包对席位/事项的显式 `rename` 不受影响。证据：主机材 §P1-3；上游 `auxiliary-model/README.md`、`session-title-llm` 0.3/0.4 diff | **建议覆盖为 `model: primary`**，恢复 0.3 的会话主路由；已在 0.4 改过的用户仍可由 profile patch 改回。若保留上游默认，必须在用户文档中说明新的提供方/计费。 |
| D2 | 普通 `dsh web` 安装本插件时是否允许 Web 产品遥测 | 0.3 Web 两行恒关；0.4 带 `runtimeVersion` 的 Web 默认挂 `desktop-product-telemetry` + `product-analytics`。它发送交互/设备/账号/环境元数据，不发提示词、回复或凭据，可带 Session/Message ID；本包 `bootstrap.mjs` 的启动路径已默认 `DSH_TELEMETRY_DISABLED=1`，但用户直接 `dsh web` 不经过它。闭集雷达不求值 `!!js disabled`，抓不到这项变化。证据：客户端材 D2 | **建议在 `cabinet-core` 关闭两行**，与“私人幕僚台不由插件默认外发”的产品姿态一致；若主人希望保留上游产品分析，则在 README/迁移 Note 明确“遥测由 DSH 启动策略决定，插件 bootstrap 默认关”。加关闭时必须登记 override 台账/红线测试。 |
| D3 | 是否关闭 `session-environment` 的 workspace 多目录自动写根 | 0.4 base 默认给 Session 所跟随 Workspace 环境的额外文件夹注册 `sandboxPolicy` 可写根并列进模型上下文。Cabinet 的 `私人幕僚台` workspace 一旦被原生编辑加入文件夹，三档（包括 sealed）在后续 turn 都可能直接写入这些目录；本包合同目前只认会话 `header.cwd`、`deskDir`、`<dshHome>/cabinet` 与显式 `authorizedDirs`。`cabinet-external` 的强白名单反而会拒绝这些目录，模型上下文会说“可访问”而工具层拒绝，形成不一致。证据：主机材 §P1-1、客户端材 D4、上游 `packages/session/session-environment/README.md` | **建议默认关闭** `session-environment`（本轮只依赖单目录 Cabinet Workspace）。关闭不影响建会话/归档/轮转；不产生 `environment/change` 新事件，降低回滚单向性。未来要做“多文件夹 Workspace”时先设计逐席授权与 `cabinet-external` 读/写策略，再打开。 |
| D4 | 原生编辑把 `私人幕僚台` 的主目录改掉后怎么处理 | 0.4 `workspaceRegistry.create(path)` 只复用“默认环境主目录等于 path”的 workspace；本包多处按 `create(host.deskDir)` 找/建，因此用户若把主目录移走或改掉，下一次本包调用会建第二个同名 Workspace（旧会话仍可读，席位/事项数据不丢）。这不是 `Workspace.path` 类型报错，关闭 `session-environment` 也不能解决。证据：主机材 §P1-2 | **本轮不改持久化 workspace id**（保运行优先，避免引入 manifest 迁移）；在用户文档/迁移 Note 记为已知限制，并在实机/组合矩阵覆盖“编辑 Workspace 文件夹后重启/轮转”不丢数据、不崩插件。把“固化 workspace id、按已有成员定位、或 UI 提示”列为后续独立决定。 |
| D5 | 是否关闭新本地 `session-search-sqlite` | 它会在 DSH cache 建会话文本的本地搜索副本并后台更新；不向外部发送，侧栏搜索可用；与 Cabinet 自用的 `session-query-sqlite` 是两个库/两个服务。证据：客户端材 D3、上游 `session-search-sqlite/README.md` | **建议保留**（本地能力，不新增外发路径）；若主人更在意磁盘副本/后台开销，可单独关闭它，但不要动 `session-query-sqlite` 的 `openAt/first-search`。 |

**仍有信心保留不变的**：`sessionQuery` 自研召回（不迁新 `sessionSearch`）、`session-query-sqlite` 的 Cabinet 覆盖、CUA 两行关闭、`ui-session-panel` 关闭、无 timer/布尔事件参数/`agentLoop.create` 等已确认不命中面。D1–D3 的建议都属于“保持 0.3 行为/安全姿态”，不新增能力；D4 记录残余风险；D5 保留本地新能力。主人拍板后把选择写进正式 issue 的「已拍板」，并在迁移 Note 记理由与后果。

## 六、风险、回滚与不做清单

- **风险最高的不是编译，是“旧资产换新引擎”**：新 pin 的 `workspace` v3、`session-environment`、schedule v3 和 5 类新 Session 事件会改变持久化形态；先备份隔离 home/用户 profile，再跑真安装与旧数据场景。回滚到 0.3 时，新写入事件可能被旧进程拒绝，已归档/工作区迁移也不应靠手改存储回退。
- **双 pin 盲区**：`vendor/dsh` 的 lib 是 gitignored 构建产物；升 pin 后不重建会把旧 0.3 lib 给 Vitest/真实 profile 用，出现“修了仍红”或“明明红却绿”。必须 `prepare.sh`/`vendor-artifacts` 验新鲜后取证据。
- **测试假绿**：组合测试若继续用 0.3 的 HOST_PLANE/闭集清单，会漏掉新 base 行；`sync-dsh` 若只看 typecheck 会漏运行期不激活。用真实 Loader、真实控制器、全局 0.4.0-rc.2 安装三层证据补齐。
- **升级决定不等于新功能授权**：不借 0.4 打开 CUA、auto review 或已否决路线；D1–D3 是主人明确选择的“保持 0.3 默认”覆盖（标题主路由、关 Web 产品遥测、关多目录 auto-write），不是新能力扩张。CUA 红线维持 [Computer Use 已否决路线](../../../../notes/rejected/feature/2026-12-11-computer-use-not-a-cabinet-capability.md)。
- **回滚边界**：回滚只能“停实例、恢复旧 DSH 与备份的 profile/数据”，且需承认升级窗口内的新 Session 事件/新存储形态的不可逆性；不能把 `vendor/dsh` 手动改回或把旧插件装进 0.4 宿主。

**明确不做**：

- 不在同一包里兼容 0.3 与 0.4；不保留旧引擎分支。
- 不修改/补丁/切 `vendor/dsh`，不绕过 `sync-dsh` 的 `--confirm-human-sync`。
- 不把 `session_recall` 草率改到 `sessionSearch`（先确认服务形状、普通/机密过滤、污点语义与 openAt 行为；本轮目标只是保运行与既有契约）。
- 不因上游新增默认行而自动放开本仓已禁路线；不为了刷新红灯改金样/测试断言。
- 不把历史 backlog 文件当现态回填旧版本；只在现行 docs/notes/manifests/工具注释/安装手册中同步。
