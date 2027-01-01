---
topic: DSH 0.3.0-rc.4 → 0.4.0-rc.2 功能增量盘点（新包、新默认行、升级指南与 README 增量）
intent: 回答「0.4 到底新增了什么、哪些是实际新能力而非仅破坏性改名」，为插件借力评估提供一手事实底稿
---

# DSH 0.3.0-rc.4 → 0.4.0-rc.2 功能增量盘点

## 取证口径

- 上游只读；本稿比较 `dsh-v0.3.0-rc.4`（`22a53e17f6b4c38096bfa655da76c46f2f9887b3`）与 `dsh-v0.4.0-rc.2`（`29eacede0b60be1d4943f53ab40854d55a207ffd`），`vendor/dsh` 工作树正位于后者。行号引用均为 0.4 tag 的工作树；只存在于 0.3 的事实用 tag 路径/`git show` 标明。
- 包名集合由两个 tag 的 `packages/**/package.json` 取 `name` 去重得到；默认挂载由 `packages/bundle/*/cordis.patch.yml`、preset 补丁和可选 bundle 补丁读取。文中的「默认」均指这些 bundle 的静态组合，不含某个 profile/launcher 的后续 overlay。
- 稳定性按包路径与 README 自述标注：位于 `packages/experimental/` 或 README 明说实验性/需显式组合的记为「实验性」，其余记「普通」。下文标「推断」的是对插件应用层的含义判断，不是上游行为声明。

## 0. 结论先行

0.4 的平台级新能力主要不是「多了 13 个包」，而是三块服务化：**任务级辅助模型**（`auxiliary-model`，含 title/timeline/translation/auto-review 四个任务槽）、**独立会话全文检索**（`session-search` + `session-search-sqlite`，替代 `sessionQuery` 的可选 FTS 角色）、**会话环境与多文件夹工作区**（`session-environment` + workspace v3）。此外是 Web 默认行为变化（产品分析、CodeMirror 查看器、进度提示、compaction 阈值、新文本文件权限）和一批 Cordis/agent/workspace/forge 的破坏性迁移。

## 1. 去伪：包名增量、默认行增量与「不算新能力」的部分

### 1.1 包名增量：13 个新名字，8 个消失

文件级 diff 很大（997 A / 428 D / 5337 M，其中大量测试、文档、实现文件搬家）；按包名去重后，带 fixture 的计数 452→457，排除 `@fixture/*` 后为 **445→450，新增 13、消失 8**。下表逐一判定 13 个新名字（路径均相对 `vendor/dsh/`）：

| 新包名 | 路径 | 归因（是否新能力） |
|---|---|---|
| `@deepseek-ai/dsh-auxiliary-model` | `packages/llm/auxiliary-model` | 真新增：共享辅助模型服务 + 任务槽；取代分散的 title/timeline 模型设置与付费翻译 provider 选项 |
| `@deepseek-ai/dsh-client-commands` | `packages/client/commands` | 拆分：把 `ctx.commandUi` 定义从 `ui-commands` 移出；`register`/`decorate` 在 0.3 已有 |
| `@deepseek-ai/dsh-client-input-trigger` | `packages/client/input-trigger` | 拆分：把 `inputTriggers` 服务从 `ui-input-trigger` 移出；另加少量新 API（`refreshAfter`） |
| `@deepseek-ai/dsh-client-ui-code-viewer` | `packages/client/ui-code-viewer` | 抽取 + 新扩展面：把旧 `newFilePreview` 后的 CodeMirror 阅读器独立为 `code.viewer` Factory |
| `@deepseek-ai/dsh-client-ui-worktree` | `packages/experimental/client-ui-worktree` | 抽取：worktree UI 从 `client-ui-forge` 拆出；能力主要承运，仍在 experimental |
| `@deepseek-ai/dsh-exec-host-policy` | `packages/experimental/exec-host-policy` | 改名 + 改设计：0.3 的 `tool-exec-host`；改为 `ctx.execHostPolicy` / Session 允许主机模型 |
| `@deepseek-ai/dsh-progress-updates` | `packages/context/progress-updates` | 真新增：一条进度汇报行为提示 |
| `@deepseek-ai/dsh-session-environment` | `packages/session/session-environment` | 真新增：会话环境、附加写根与模型上下文 |
| `@deepseek-ai/dsh-session-search` | `packages/session-search/session-search` | 真新增：独立搜索服务契约 |
| `@deepseek-ai/dsh-session-search-sqlite` | `packages/session-search/session-search-sqlite` | 真新增：独立搜索索引 provider |
| `@deepseek-ai/dsh-typert-api-extractor` | `packages/typert/api-extractor` | 真新增，但只是内部工具库，不是运行时插件 |
| `@deepseek-ai/dsh-util-text-detection` | `packages/util/text-detection` | 抽取去重：0.3 的 `workspace-changes` 与 `client-ui-forge` 各自带 NUL/UTF-8 判定 |
| `@deepseek-ai/dsh-util-text-secrets` | `packages/util/text-secrets` | 抽取：0.3 的 `ui-secret-mask` 已有 `CredentialScanner` 与格式表 |

消失的 8 个包名：`dsh-agent-tool-presentation`（0.3 已标 deprecated）、`dsh-client-ui-workflow-run`、`dsh-experimental-ralph-bundle`、`dsh-tool-exec-host`（改名为 exec-host-policy）、`dsh-tool-ralph`、`dsh-tool-workflow`、`dsh-workflow`、`dsh-workflow-ptc`。其中 workflow 家族与 ralph 家族是**能力撤出**，不是改名；`agent-tool-presentation` 是删除旧的 deprecation 桥。Git 的重命名检测有噪音：例如 `client-ui-workflow-run/package.json` 被检测为 R055→`input-trigger/package.json`，不能据此把 workflow UI 当成迁入了 input-trigger。拆分/搬家的直接证据：worktree 的多个 `Worktree*.tsx` 以 R080–R100 从 `client-ui-forge` 移入 `client-ui-worktree`；`ui-input-trigger` 的核心文件以 R071–R100 移入 `client-input-trigger`；`ui-commands/src/client/contract.ts` 以 R081 移为 `client-commands/src/types.ts`（`git -C vendor/dsh diff --name-status -M dsh-v0.3.0-rc.4 dsh-v0.4.0-rc.2 -- ...`）。因此**真正的新运行时原语**是 auxiliary-model、session-environment、session-search、session-search-sqlite、progress-updates（外加纯工具 typert-api-extractor）；其余 7 个是搬运/改名/抽取。

另有一个容易误读的名字：`@deepseek-ai/dsh-experimental-session-search` **不是新包**，0.3 已存在；它是可选的模型搜索工具 bundle，0.4 只是改为使用共享的 `ctx.sessionSearch`，默认关闭且隐藏（`packages/experimental/session-search/README.md:12,44`）。

### 1.2 默认组合的新增行与移除行

0.4 默认组合新增的行（`git grep 'id:' <tag> -- 'packages/bundle/*/cordis.patch.yml'` 对比：仅 0.4 出现 11 个 id，仅 0.3 出现 4 个）：

| 位置 | 新增行 | 证据 |
|---|---|---|
| base | `auxiliary-model` 及 `auxiliary-model-session-title`、`-timeline-report`、`-translation`、`-auto-review` 四个偏好行 | `packages/bundle/base/cordis.patch.yml:64-78` |
| base | `session-search-sqlite`（`warmup: false`） | `packages/bundle/base/cordis.patch.yml:177-186` |
| base | `session-environment` | `packages/bundle/base/cordis.patch.yml:283-287` |
| web-app | `session-search-sqlite` 覆盖为 `warmup: true` | `packages/bundle/web-app/cordis.patch.yml:28-33` |
| web-app | `ui-code-viewer` | `packages/bundle/web-app/cordis.patch.yml:370-373` |
| web-app | `input-trigger`、`client-commands`（与既有 `ui-input-trigger` / `ui-commands` 并列） | `packages/bundle/web-app/cordis.patch.yml:490-503` |
| 内置编码 preset | `progress-updates`（web-app 与 sdk-preset 的 preset；sdk-app 的 Host 也插） | `packages/bundle/web-app/presets/cordis.patch.yml:17-19`、`packages/bundle/sdk-preset/presets/cordis.patch.yml:18-20`、`packages/bundle/sdk-app/cordis.patch.yml:16-17` |
| 可选 forge-bundle | `worktree-ui` | `packages/experimental/forge-bundle/cordis.patch.yml:5-8` |

仅 0.3 出现的默认行是 `delegation`、`workflow-ptc`、`tool-workflow`、`ui-workflow-run`。`delegation` 只是 `cordis:group` 容器，其 `tool-subagent-control` / `tool-subagent` / `tool-subagent-fork` 在 0.4 被提升为 preset 的直接行，能力仍在（`packages/bundle/web-app/presets/cordis.patch.yml:83-99` 的 diff）；`workflow-ptc`、`tool-workflow`、`ui-workflow-run` 则随 workflow 能力一起撤出（`packages/bundle/base/cordis.patch.yml` 与 `packages/bundle/web-app/cordis.patch.yml` 的 0.3→0.4 diff）。`base` 的 `session-query-sqlite` 仍在，但 `openAt: never`，注释明确「没有随包发布的消费者再用它自己的全文索引」（`:170-176`）。

### 1.3 四类变化的分界

- **真正新增的服务/插件/工具**：见 1.1 表中判为「真新增」的 6 项。`auxiliary-model` 虽是新增服务，标题/时间线的模型覆盖在 0.3 已有，新的是统一模型解析、候选链、任务槽与第三方可绑定任务。
- **既有包新增功能或默认行为**：session search 进默认组合、session-environment、workspace 多文件夹、workspace 原生编辑、workspace Files 的 host 坐标、workspace session-stop 的删除清理、job detach、team-menu 默认值、compaction 新阈值、0644 新文件权限、Web 产品分析、`progress-updates`、code viewer 常开等（见第 2 节）。
- **破坏性 API 迁移（不应当作新功能）**：Cordis 事件选项/`std:timer`/关联服务键、`ctx.agents.create`、`scopeTarget`、subagent parent options/fork 继承、forge 子服务、workspace v3 与 id 化、Workspace Files 签名、PTC 配置、LLM 类型声明路径等。
- **只是配置默认值/数据变化（有行为影响，但不是新原语）**：compaction 阈值、Web 产品分析的启用范围、新文本文件 0644、pi-ai 模型目录删减、CUA helper 预构建；见 2.10、2.11、2.13。
- **文档/元数据，不计功能**：29 份 v0.4 升级指南、各包 README/翻译、包版本号与 i18n 变更本身。文档写了不等于运行时变了。

一个关键反例：**`session-log-deepseek` 相对 0.3 没有代码变化**，diff 只含版本号与 `locale/ru.json`；`enabled: true` 和 title/auto-review 携带 Session id 的行为在 0.3 已存在（`git -C vendor/dsh diff --stat dsh-v0.3.0-rc.4 dsh-v0.4.0-rc.2 -- packages/session/session-log-deepseek`；`packages/session/session-log-deepseek/README.md:32,75`）。它「更像默认被触发」是因为 0.4 的 `auxiliary-model` 把标题/时间线/翻译默认路由到 DeepSeek，而非该插件自身升级。

## 2. 重点能力逐项盘点

### 2.1 `@deepseek-ai/dsh-auxiliary-model`

- **是什么/新增还是改变**：新增共享辅助模型服务，集中配置 `model`、`reasoningEffort`、有序 `candidates`；任务用 `AuxiliaryModel.bindSlot(...)` 声明槽，base 预置 `session-title`、`timeline-report`、`translation`、`auto-review` 四个偏好行，第三方 bundle 可用 `auxiliary-model-<task>` 的 `/slot` 行接入，任务之间不能互相引用（`packages/llm/auxiliary-model/README.md:32,62`）。
- **默认挂载/默认值**：base 默认挂载（`packages/bundle/base/cordis.patch.yml:64-78`）。共享默认 `model: automatic`：按序检查 `deepseek-account/deepseek-flash`、`deepseek-official/deepseek-flash`，都不可用才回退 primary；标题、翻译、Timeline 默认用共享辅助模型，auto-review 默认 primary；显式任务 effort 优先，否则标题/翻译用最低支持级别，Timeline/auto-review 跟随辅助模型时继承共享 effort（README:12,50,52；升级指南 `docs/upgrade-guide/v0.4.0-alpha.1/auxiliary-models/guide.md:12-16`）。
- **稳定性**：普通（非 experimental），base 默认。**对插件意义（推断）**：本仓自有的标题/时间线/翻译/auto-review 模型选择与设置 UI 可改为绑定任务槽；需要接受默认把标题、时间线、翻译内容与可能的费用送往 DeepSeek，auto-review 仍默认用主模型这一安全差异。
- **默认行为副作用**：DeepSeek 上的标题请求也受既有 `session-log-deepseek` 开关控制，默认开启时可带待上传会话事件与环境信息；可用 `session-log-deepseek.enabled: false` 停止这部分上传，任务输入和模型选择不受影响（guide:14；`docs/user/guide/providers.md:59-61`）。

### 2.2 `session-search` / `session-search-sqlite` / `searchStream`

- **是什么/新增还是改变**：新增独立服务契约 `ctx.sessionSearch` 与 SQLite provider；不是 `sessionQuery` 改名。字段为 `title|prompt|response|thinking|tool-call|tool-result`，范围是 global 或 workspace（`paths`，按 Session header 的 `cwd` 匹配）；每次命中是 `SessionSearchSessionHit { sessionId, title?, cwd?, createdAt, parentSession?, match }`，其中的 `match { field, seq, time, snippet, highlights }`，`highlights` 是 snippet 上的 UTF-16 半开区间；流式帧为 `{ type: 'matches', items }` 与 `{ type: 'done', hasMore, complete, progress? }`；`search()` 收集同样的结果，`searchSession()` 返回单会话命中（`docs/subsystems/session-search.md:15,26-31,47-122`）。
- **查询语义/索引**：聚合子串匹配（含词片段、数字、路径、标识符、CJK、emoji），大小写与兼容折叠；索引是独立的、可删的 SQLite 文件，默认位于 Session storage key 对应的 `<DSH home>/cache/session-search/`，通过 `ctx.sessionPersistence` 读取 Session，因此支持 JSONL 与 SQLite（`packages/session-search/session-search-sqlite/README.md:12,40-56`）。默认 `indexThinking: true`、`indexToolResults: false`、默认字段 title/prompt/response/thinking/tool-call，权重 4/3/2/1/1.5（可打开 tool-result）；`warmup` 包默认 `true`，但 base 覆盖为 `false`、web-app 覆盖为 `true`。
- **与旧 `session-query` 的区别**：`sessionQuery` 继续负责精确读取、标题、来源优先级、关系追踪与 provider 无关过滤，SQLite 仍负责它自己的全文索引生命周期，但 0.4 随包发布的消费者已不用其全文索引，base 保持 `openAt: never`（`docs/subsystems/session-query.md:5`；base:170-176）。旧的可选 `experimental-session-search` bundle 的模型搜索工具现在也改用共享 `ctx.sessionSearch`，但该 bundle 仍默认关闭且隐藏（`packages/experimental/session-search/README.md:12,44`）；`session-query-sqlite.openAt` 不再影响搜索（guide `docs/upgrade-guide/v0.4.0-alpha.2/session-search-service/guide.md:12-16`）。
- **默认组合/稳定性**：base 挂载 provider，web-app 设 `warmup: true`（base:177-186；web:28-33）；普通，非 experimental。**对插件意义（推断）**：本仓若已有会话检索/摘要面板，可直接消费 `ctx.sessionSearch` 的流式接口，省去自带索引与 `SessionObservation` 租约；但它是 Host 信任能力，没有内建调用方授权，面向非 owner 的 API/工具必须自行做 Workspace、归档与 principal 过滤（`packages/session-search/session-search/README.md:85`）。
- **Remote 面**：一元 `session/search` 被删除，`session/searchStream` 成为唯一 Remote 搜索入口，流以 `done { hasMore, available, complete }` 结束；只列 `session/search` 的远程访问角色也随之失效（`docs/upgrade-guide/v0.4.0-alpha.2/session-search-remote-stream/guide.md:12-14`）。**破坏性**。
- **模型工具面**：`session_search` / `session_event_search` 移除了 `availability`、`event_types`、`event_surfaces`、`surfaces`，改用可选 `fields`；旧调用方需改参数（search-service guide:16）。
- **注意（待验证/推断）**：`SessionSearchScope.workspace.paths` 仍按 header `cwd` 匹配，不是按 workspace id；多文件夹 Workspace 下搜索结果的 Workspace 归属语义需要后续验证（`docs/subsystems/session-search.md:30`）。

### 2.3 `@deepseek-ai/dsh-session-environment`

- **是什么/新增还是改变**：新增插件。Session 日志以 `environment/change` 只记录环境 id；首个 turn 记录所属 workspace 的默认环境（或子代理的创建者环境），随后把该环境目录中可用的「其他目录」经 `sandboxPolicy.registerWritableRoot` 申请为 `workspace-write` 写根，并在运行时上下文加入 `session-environment:other-directories`；不改 Session 的主目录/`cwd`，只对本地路径和 live Agent 生效，fork 继承记录（`packages/session/session-environment/README.md:12,58,67,107`）。
- **默认/稳定性**：base 默认挂载（`packages/bundle/base/cordis.patch.yml:283-287`）；普通。**对插件意义（推断）**：多文件夹的「可写范围 + 模型可见目录」不再是自研能力；但目录列表只在首个 turn/fork/compaction 等创建时机与每一步按需刷新，且环境被删后记录仍在、下一 turn 起没有其他目录，工作站若依赖持久授权需考虑这个生命周期。

### 2.4 Workspace v3、原生编辑与身份按 id

- **workspace 存储域 v3 / 多文件夹**：改变并破坏。记录改为 `title`、`defaultEnvironmentId`、`sessionIds`，原 `path` 移入 `environments` 表、环境资源为有序 `{ kind: 'dir', path }` 列表，第一项是主目录；`Workspace.path`、`Workspace.status()` 删除，`attachSession` 不再比较 Session header 的 `cwd`；多个 Workspace 可共享一个主目录；旧版本无法打开 v3 文件与含 `environment/change` 的 Session 日志（`docs/upgrade-guide/v0.4.0-alpha.1/workspace-environment/guide.md:12-14`）。默认由 base 的 workspace registry 承担；普通；是 0.4 多文件夹能力的数据层基础。
- **客户端协议与原生编辑**：新增能力并破坏既有调用。`workspace/follow` 基线/增量携带 `environments`，新增 `workspace/updateEnvironment`、`workspace/checkResources`，`IWorkspaces` 增加 `environments`/`unavailableDirectories`/`updateEnvironment`/`checkResources`；并增加第 4 个目录选择洞 `workspace.dialogs.directoryFlow`，重命名对话框改为 **Edit workspace**（名称 + Folders，Add folder/Set as main folder），上下文菜单归属从 `workspace.rename` 改为 `workspace.edit`（guide `docs/upgrade-guide/v0.4.0-alpha.1/workspace-client-environments/guide.md:12-20`）。UI 由 `ui-workspace` 承载，默认在 web-app（`packages/bundle/web-app/cordis.patch.yml:480`）；普通。**对插件意义（推断）**：本仓自建的 Workspace 重命名/目录管理可退给原生 Edit workspace；自定义目录选择提供者需填第 4 个洞。
- **Session panel 的环境入口**：`ui-session-panel` 新增 `environment` 行（order -10，显示 Workspace 名称，拥有 `workspace/rename` 时带 Edit workspace 按钮）；既有 `project` 行语义改为「Session 创建时的主文件夹」，并折叠显示环境里的其他文件夹（`packages/client/ui-session-panel/README.md:55,57`）。默认 web-app（`packages/bundle/web-app/cordis.patch.yml:533`）；普通。
- **身份按 id**：破坏。定时任务 `schedule` 存储升 v3，`create.workspaceId` 取代用 `create.cwd` 把新 Session 放入 Workspace（二者互斥）；Webhook Session 请求恰好持 `workspaceId` 或 `workspacePath` 之一，同名目录不再任选；`workspace.rename` 允许重名，`workspace/name-conflict` 移除（guide `docs/upgrade-guide/v0.4.0-alpha.1/workspace-identity-by-id/guide.md:12-18`）。默认标准组合；普通。**推断**：本仓调 `schedule_create`/`schedule_edit` 或构造 Webhook 请求时需从目录改为 id，并处理删除 Workspace 后的 `workspace/not-found`。

### 2.5 `client-commands` / `client-input-trigger`

- **client-commands**：拆分。`@deepseek-ai/dsh-client-commands` 提供 `commandUi` 服务定义，`@deepseek-ai/dsh-client-ui-commands` 仍是 provider/命令面板；标准 Web 两行都在，默认挂载（web:498-503）。`ctx.commandUi.register/decorate` 在 0.3 已存在于 `ui-commands`（`dsh-v0.3.0-rc.4:packages/client/ui-commands/src/client/contract.ts:140`）。新限制是 `popupFor(scope)` 只暴露 `dismiss()`，选择器状态留给 provider；自定义 Web 组合缺这一行或顺序不对（须在 ui-commands 前）会加载失败（guide `docs/upgrade-guide/v0.4.0-alpha.2/client-commands/guide.md:12-17`）。普通。**对插件意义（推断）**：注册斜杠命令的代码多数不变，但自定义组合/类型导入要改，这不是新的命令能力。
- **client-input-trigger**：拆分并新增少量实时 API。`@deepseek-ai/dsh-client-input-trigger` 提供 `inputTriggers`，`ui-input-trigger` 只渲染候选菜单；自定义组合需同时挂载，`InputTriggerService`/`InputTriggerController` 值导入迁到新包的 `/client`（guide `docs/upgrade-guide/v0.4.0-alpha.2/input-trigger/guide.md:12-16`；web:490-493）。新增 `request.refreshAfter(delayMs)` 让 source 在本次查询后异步刷新，source 移除与查询/关闭菜单会分别取消，稳定 candidate `value` 保持高亮（`packages/client/input-trigger/README.md:30`；0.3 的 `ui-input-trigger` 源码无 `refreshAfter`）。普通。**推断**：若本仓自建 `@` 引用或 `/` 命令，可改用这两个服务和现有 source，但需接受拆分后的行/导入迁移。

### 2.6 `progress-updates`

- **是什么/新增还是改变**：新增一个只注册 `behavior:progress-updates` system prompt section 的插件，固定注入「先给 1–2 句进度更新，并在自然检查点说明刚发现/完成什么、下一步做什么」，自身不注册其他工具或状态（`packages/context/progress-updates/README.md:26,36,60`；`packages/context/progress-updates/src/index.ts:19`）；0.3 全树检索不到该提示文本。
- **默认/稳定性**：**不在 base，也不在 web-app 根**；web-app 只在两个内置编码 preset 中挂（`packages/bundle/web-app/presets/cordis.patch.yml:17-19`），sdk-preset 同样只在其 preset 中挂，sdk-app 则在 Host 根插入（`packages/bundle/sdk-app/cordis.patch.yml:16-17`），所以 SDK app 的 Agent 由根作用域获得这段提示。普通。其他自有 preset 需要显式加行才会得到它。**对插件意义（推断）**：若本仓已用自写 system prompt 维持进度汇报，可直接挂这一行删掉自有提示，固定代价是每次请求多这段输入且由模型自行决定何时更新。

### 2.7 UI 与服务端插件管理面

- **`ui-code-viewer`**：新包 + 新扩展面，Web 默认挂载（web:370-373）。提供根作用域 Component Factory `code.viewer`，其他 UI 插件只需 type-only 导入并 `renderFactorySlot('code.viewer', ...)`，可获行号、语法高亮、查找、复制、虚拟滚动/行导航与统一 diff 着色（`packages/client/ui-code-viewer/README.md:12,28`）。同时 `newFilePreview` 失效：代码预览一律走只读 CodeMirror，旧设置开关删除，缺 `ui-code-viewer` 的自定义 roster 会退化为纯文本（guide `docs/upgrade-guide/v0.4.0-alpha.1/new-file-preview-removal/guide.md:12-14,28`）。普通。**推断**：本仓若自带代码/文本查看、文件 diff 展示，可删自研 CodeMirror 包装；0.4 中这是默认且可复用的 Factory。
- **`ui-sidebar-right`**：既有包增强，Web 默认（web:344）。新增 per-Session 呈现的即时上报（切换 Session 时在首帧提交该 Session 的 rightbar 布局）、`TabOpenMode`（`foreground`/`background-lazy`/`background-eager`）、`selectIn`/`dockIn`/`isShowingIn`、控制器 `retain` 供后台保留态、`sidebar-right/drop-outside` 拖出事件等（`packages/client/ui-sidebar-right/README.md:50,76,101,105-107`）；这些成员在 0.3 的 `ui-sidebar-right` 源码无对应（`git grep`），`openTabIn` 已存在但 0.4 改为返回 tab id。普通。**推断**：若本仓扩展原生右栏做后台面板，可借 `openMode`/retain 减少自研后台挂载；如维持独立 `ui-sidebar` 面板则影响有限。
- **`ui-plugin-manager` / `plugin-manager`**：既有包增强。插件详情改为 Settings/Overview tab 与 rail，新增两个 root slot：`plugins.bundle.settings`（在 bundle 配置表单后追加设置）与 `plugins.section.detail`（贡献 section 详情页，例如 Connectors），源码 SlotMap 见 `packages/client/ui-plugin-manager/src/client/index.ts:197,203`，README 说明见 `packages/client/ui-plugin-manager/README.md:104,172`；两者在 0.3 的源码中不存在。另有更新检查自动跑、更新点、按需 Official 条目离线可见等交互增强（README diff）。Host 侧新增并导出 `listedInPlugins(bundle, desktop)`，统一 Plugins 列表与推荐目录的可见规则（`packages/boot/plugin-manager/README.md:48`）。默认 web-app/base（web:412；base:16-21），普通。**推断**：本仓若自建设置页/贡献到 Plugins，可直接使用这两个新 slot；这是本组最实际的插件扩展面。
- **插件推荐**：既有包增强。Host 改用 `listedInPlugins` 判定资格（Desktop-only 插件在 Web Host 不推荐，插件默认隐藏但以 cordis.patch.yml 运行的也不再被推荐）；浏览器卡片改为断线后保留已知动作、重连只刷新目录不重放用户操作，并支持离线提示、版本冲突警示等（`packages/extensions/plugin-recommendations/README.md:54`；`packages/client/ui-plugin-recommendations/README.md:12,40`）。默认 web-app（web:474-477），普通。**推断**：只是推荐资格与卡片健壮性修正，不构成新的可调用能力；若本仓有官方插件推荐/引导，需要按同一可见性规则自检。
- **`ui-worktree`**：重点去伪项。它由 `client-ui-forge` 的 Worktree* 组件与测试改名迁出（R080–R100），单独成为可选包，新增 `worktree-ui` 行只在 forge-bundle 中（`packages/experimental/forge-bundle/cordis.patch.yml:5-8`）；README 所述的 New worktree、creation card、archive cleanup 在 0.3 的 forge README 已存在（`dsh-v0.3.0-rc.4:packages/experimental/client-ui-forge/README.md:12,32-36`）。experimental、非默认。**推断**：对借力评估无新增价值，主要影响依赖 `client-ui-forge` worktree UI 的迁移。

### 2.8 Workspace Files、session-stop 与执行主机

- **`api-workspace-files`**：既有包的破坏性改变，同时提供显式宿主坐标。六个 RPC（`read`/`readBytes`/`stat`/`changes`/`list`/`search`）改为 `(sessionId, location: { path, hostId? }, ...)` 且要求绝对路径；`WorkspaceFileScope` 以 `{ host, rootDir }` 的 `roots` 取代 `workspaceRoot`；文件地址可带 `?host=<hostId>`；Office 预览/渲染要求本地 root（guide `docs/upgrade-guide/v0.4.0-alpha.2/explicit-hostid-workspace-files/guide.md:12-22`；`packages/api/workspace-files/README.md:28,43`）。0.3 与 0.4 都是 `api/remotes` 的 workspace 依赖（`packages/api/remotes/package.json` 两个 tag 均列出它），不是本轮新增默认行；普通。**推断**：远程执行主机的文件访问现在有统一 Host 维度，本仓的自有文件桥可以迁移，但所有既有调用签名和相对路径行为都是破坏性的。
- **workspace session-stop**：改变并新增删除时清理。事件参数从 `SessionActivityRequest { sessionId }` 改为 `SessionStopRequest { sessionIds }`；永久删除会以「根会话在前」的顺序一次性派发整个删除集，并在拿写锁前等待最多 `deleteReleaseTimeoutMs`；job registry 的 kill reason 从 `session archived` 改为 `session stopped`（guide `docs/upgrade-guide/v0.4.0-alpha.2/workspace-session-stop-session-ids/guide.md:12-14`）。普通。**推断**：本仓若在归档/删除时释放 Agent/任务句柄，需要改为循环处理多个 id；不处理会导致删除超时。
- **`exec-host-policy`**：**改名**（0.3 的 `tool-exec-host`）加设计变化。旧的 `ctx.toolExecHosts` 与 `allowHostSwitch` 模型改为 `ctx.execHostPolicy` + 每 Session 记录 `plugin:exec-host-policy/allowed-hosts` 的允许主机列表，默认 `switch` 风格在一个 Session 可使用多个主机时才给出 `list_host`/`change_host`；旧的 `allowHostSwitch` 已移除（`packages/experimental/exec-host-policy/README.md:12,28,53,73`；旧名见 `git -C vendor/dsh diff --name-status -M ...` 的 R091）。只由可选的 `client-ui-exec-host` bundle 挂载，**不在 base/web 默认**；experimental。**推断**：多主机/SSH 场景才有直接用武之地；本仓若无远程执行主机需求，暂属观察项。

### 2.9 Cordis 与 Agent API 迁移（都是「改变」，不是新功能）

- **Agent 构造**：`ctx.agentLoop.create()` 移除，改为注入 `agents` 并 `ctx.agents.create({ sessionId, agentOptions, meta })`，返回由调用 context 拥有的 `AgentHandle`，经 `handle.agent` 取 Agent，`await handle.dispose()` 后 registry 查找为空；仍需保留 `dsh-agent-loop` 提供默认 factory（guide `docs/upgrade-guide/v0.4.0-alpha.2/agent-loop-create/guide.md:12`）。
- **Agent 事件目标**：`@deepseek-ai/dsh-agent` 不再导出 `agentCarrier`；`agentEvents(ctx, agent)` 可省第三参，直接 Cordis dispatch 用 `scopeTarget(agent, agent)`（guide `docs/upgrade-guide/v0.4.0-alpha.1/agent-carrier/guide.md:12-16`）。
- **Cordis 事件选项**：`ctx.on/once` 第三参改为 `EventOptions` 对象；布尔 `true` 不再代表 `prepend`，TypeScript 会拒绝（guide `docs/upgrade-guide/v0.4.0-alpha.1/cordis-event-options/guide.md:12`）。
- **Timer 服务**：键从 `timer` 改为 `std:timer`，`ctx.timer` 移除，`ctx.std.timer` 或 `ctx.get('std:timer')` 取代；`ctx.timeout/interval/throttle/debounce` 仍在但调用插件必须注入 `std:timer`（guide `docs/upgrade-guide/v0.4.0-alpha.2/cordis-std-timer/guide.md:12-16`）。
- **Job registry detach**：`JobRegistry` 新增抽象 `detach(id, caller?)`，`JobEvent` 增加 `'detached'`；前台 shell 调用先以 `attached: true` 注册并对 `job.list`/`job_list` 隐藏，`detach()` 后才进入可见后台名单（guide `docs/upgrade-guide/v0.4.0-alpha.1/job-registry-detach/guide.md:12`）。这是行为变化，不只是类型变更。
- **Subagent parent options**：`parentAgentOptionsForDelegation` 移除；从 `parent.model.current()` 读 provider/model/effort，从 `parent.options.maxTokens` 读输出上限，准备本地子 Agent 用 `resolveChildAgentOptions(parent, requested, childDepth)` 与 `resolveChildDepth`（guide `docs/upgrade-guide/v0.4.0-alpha.1/subagent-parent-options/guide.md:12-17`）。
- **Subagent fork 继承点**：本地 fork 现在继承到 `ctx.subagents.startActivation()` 时已记录的全部事件（排除进行中的 step），可包含排队输入但子 Agent 不处理它们；一旦继承到记录 preset 的 `turn/start`（即使尚未首 step），`ctx.agentPresets.select()` 就抛 `agent-preset/locked`；需要自有 preset 应使用 `provider: 'spawn'` + `agentPreset` + 自包含 prompt（guide `docs/upgrade-guide/v0.4.0-alpha.2/subagent-fork-step/guide.md:12-19`）。
- **Team mode 默认**：模型/推理菜单里的 Agent teamwork 开关现在也写入 `agent-team.defaultEnabled`，作为新根 Session 的默认，重启后保留；`TeamService.Config(raw)` 返回 live `defaultEnabled` 引用（guide `docs/upgrade-guide/v0.4.0-alpha.2/team-menu-default/guide.md:12-14`）。`agent-team` 在 base 默认（base:409-411），因此这是默认可见行为变化。
- 以上均为普通稳定性、默认组合一般不涉及新行，但属于破坏性或行为性迁移；本仓 0.4 适配层如已按这些接口改过，后续借力时可以放心使用新签名。

### 2.10 Compaction 与文件权限

- **compaction 压力触发器**：`@deepseek-ai/dsh-compaction-basic` 的新公式不再从 trigger 扣减请求 output cap：`floor(min(W × thresholdRatio, W − headroomTokens))`；默认 `thresholdRatio` 0.8→0.9、`headroomTokens` 65536→32768，默认 DeepSeek 路由从约 727,040 tokens 延后到 943,718 tokens 才压缩；summary `maxTokens` 默认 65536，并新增 `minSummaryTokens` 可行性检查，失败会让该模型自动压缩被跳过或模型切换报 `MODEL_SWITCH_COMPACTION_FAILED`（guide `docs/upgrade-guide/v0.4.0-alpha.1/compaction-pressure-trigger/guide.md:12-19`）。既有包行为变化；base 默认无覆盖（`packages/bundle/base/cordis.patch.yml:397-398`）；普通。**推断**：本仓若依赖旧阈值或显式设了 `headroomTokens`，升级后行为会变；要保留旧触发点需按指南加 output cap 到 `headroomTokens` 并显式设回 `thresholdRatio`/`maxTokens`。
- **新文本文件权限**：POSIX 下 `write`、`apply_patch` 的新文件和经 `ctx.fs.writeText` 创建的文件从 0600 改为 0644，受 umask 约束；替换已有文件保留原权限位（guide `docs/upgrade-guide/v0.4.0-rc.2/new-text-file-permissions/guide.md:12`）。普通、默认工具行为。**推断**：本仓若用 `writeText` 落凭据/私有配置，不能再依赖默认 0600，需用 `umask 077`、私有目录或显式改权限。

### 2.11 默认行为变化：产品分析、会话日志与 workspace 编辑

- **Product analytics 上 Web**：`product-analytics` 默认 `enabled: true`；Desktop 与 Web 都默认上报交互与实时 Session compaction，并带可得的 Host 身份与环境字段；`DSH_TELEMETRY_MODE` 默认 `FEEDBACK,PRODUCT`，`DSH_TELEMETRY_DISABLED` 可在启动时禁用，`enabled` 没有用户可见开关（`packages/client/product-analytics/README.md:12,24,30`；`docs/subsystems/product-telemetry.md:5`）。0.3 的 web-app 行在非 desktop 时 disabled；0.4 改为 desktop 或「web 且存在 `profileContext.runtimeVersion`」时启用（`packages/bundle/web-app/cordis.patch.yml:44-61`）。这是默认行为变化，普通。**推断**：本仓若以 Web 形态跑在用户机器上，需在隐私/合规说明与部署配置中决定是否关掉产品分析，不能只按「Web 不采集」的旧事实推理。
- **`session-log-deepseek`**：包本身 0.4 无代码变化（见 1.3）。但配合 auxiliary-model 的新默认路径，标题/时间线/auto-review 的 DeepSeek 请求可能携带待上传的 Session 事件与环境信息；默认开关仍为 true，Session id 仅在有 live Session 时带上（provider guide:59-61；README:32,75）。**推断**：若需要严格「会话只发主模型提供方」，应关闭该开关或把对应 task 的 model 设为 `primary`。
- **Workspace 原生编辑**：0.4 默认 Web 通过 `ui-workspace` 提供名称+文件夹的 Edit workspace 对话框，`ui-session-panel` 显示 Workspace 环境行与多文件夹展开，详见 2.4；这不是仅文档变化，而是默认 UI 路径替换了旧的重命名对话框。

### 2.12 工具库与文本工具

- **`util-text-detection`**：普通工具库，非插件、无默认挂载；从 `workspace-changes` 与 `client-ui-forge` 的重复逻辑抽出，`isBinary` 采用 Git 的「前 8000 字节含 NUL 即二进制」规则，`decodeText` 只接受完整严格 UTF-8、去 BOM；文档自己注明与 `util-file-operations` 8192 字节判定及 `api-workspace-files` 的 NUL 检查仍有差异（`packages/util/text-detection/README.md:12`）。**推断**：可在本仓的文件预览/diff 中复用，避免重复实现与不一致；不是新用户能力。
- **`util-text-secrets`**：普通工具库，非插件；把 0.3 位于 `ui-secret-mask` 的 `CredentialScanner` 抽成浏览器/Node 共用库，识别前缀令牌、JWT、私钥块、地址口令等，重叠范围合并（0.3 证据 `packages/client/ui-secret-mask/src/client/credential-scanner.ts`；`packages/util/text-secrets/README.md:12`）。**推断**：可用于本仓预览的密钥遮罩，但格式识别不是权限边界，不能替代凭据管理。
- **`typert-generator`**：既有工具库，0.4 新增 `analyzeSources()` 源级分析（`host`/`client`/`remotes`，可按 declaration/member/caller/reference 查询，检查 Client 虚拟声明，`checkDiagnostics` 默认 true、`rejectBuildOutputs` 同时覆盖两种分析）；仍是构建/维护工具，不是 Cordis 插件（`packages/typert/generator/README.md:65-69,97`）。普通。
- **`typert-api-extractor`**：新增内部工具库，不是 Cordis 插件；从 Typert 的 Host/Client 分析构建私有 API map 证据，CLI 产出图与 manifest，记录 commit/dirty，用于结构分析而非运行时能力（`packages/typert/api-extractor/README.md:12,23,28`）。普通工具。**推断**：若本仓将来需要自动比较插件 API 影响面，可借鉴其证据格式；对轻量化本身优先级低。

### 2.13 其余值得知道但非本轮重点的变化

| 变化 | 类型 | 默认/稳定性 | 证据 |
|---|---|---|---|
| 关联服务键改为 `:`（`remote:<ns>`、`connection:authentication`、`uiSession:sessionStatus`），`.` 暂时静默兼容但会被移除 | 破坏性迁移 | 普通 | `docs/upgrade-guide/v0.4.0-alpha.1/cordis-associate-colon/guide.md:12-22` |
| Forge 方法迁入六个子服务（`forge.status/actions/code/review/discussion/viewer`），`findByHead` 由 reject 改为 resolve `ForgeFailure` | 破坏性重构 | experimental | `docs/upgrade-guide/v0.4.0-alpha.2/forge-service-domains/guide.md:12-25` |
| PTC runtime 固定 `scoped-repl`，移除 `executionMode`/`scriptPersistence`/`replScoped` 与 `/configuration`；跨调用状态靠 `stateOwner` | 配置/行为收敛 | 普通 | `docs/upgrade-guide/v0.4.0-alpha.2/ptc-remove-execution-mode/guide.md:12` |
| LLM map 声明从 `@deepseek-ai/dsh-llm` 迁到 `@deepseek-ai/dsh-llm/types` | 仅类型声明路径，运行时不变 | 普通 | `docs/upgrade-guide/v0.4.0-alpha.3/llm-type-map-declarations/guide.md:12-14` |
| pi-ai 1.11 目录删除 57 个聊天模型、30 个模型容量下调、2 个模型少一级推理 | 模型目录数据变化 | 普通 | `docs/upgrade-guide/v0.4.0-alpha.1/pi-ai-1-11-model-catalog/guide.md:12,31` |
| CUA helper 改为构建期产物，`sourceSigning`/`buildTimeoutMs` 被接受但忽略 | 构建/行为变化 | 普通 | `docs/upgrade-guide/v0.4.0-alpha.2/cua-helper-build/guide.md:12-16` |
| Conversation scroll marks 只在 scrollport 自身生效，`data-conversation-composer-overlay` 属性删除 | UI 破坏性迁移 | 普通 | `docs/upgrade-guide/v0.4.0-alpha.2/conversation-scroll-marks/guide.md:12-15` |
| 消息列重置 `--dsh-chat-content-width`/`--dsh-composer-card-max-width`，插件 transcript 样式需改用列宽/百分比 | UI 破坏性迁移 | 普通 | `docs/upgrade-guide/v0.4.0-alpha.2/transcript-width-variables/guide.md:12` |
| workflow/ralph 相关包与默认行移除 | 能力撤出 | 普通 | `git -C vendor/dsh diff --name-status dsh-v0.3.0-rc.4 dsh-v0.4.0-rc.2 -- packages/workflow packages/experimental/ralph-bundle`；base/web bundle diff |

## 3. 最值得后续借力分析关注的 10 项

> 「强候选/观察项」是本稿给下一份借力分析的优先级判断（推断），不是上游承诺。

| # | 项 | 判断 | 理由（对本仓可能的价值） |
|---|---|---|---|
| 1 | `session-search` + `session-search-sqlite` | **强候选** | 默认挂载的流式搜索、独立可删索引、语义字段与高亮；可替换自研会话索引/搜索服务，代价是授权仍需调用方自建 |
| 2 | `auxiliary-model` 四任务槽 | **强候选** | 标题/时间线/翻译/auto-review 的模型选择、默认链和设置 UI 原生化；第三方任务可注册槽 |
| 3 | `session-environment` + workspace v3 多文件夹 | **强候选** | 写根、模型上下文、Workspace 文件夹记录与主目录原生统一；可删自研目录授权/环境展示管线 |
| 4 | `ui-code-viewer` 的 `code.viewer` | **强候选** | 默认 Web 可复用的只读 CodeMirror Factory，省自研查看器与快捷键/高亮维护 |
| 5 | `progress-updates` | **强候选（小收益）** | 一行插件提供统一进度汇报提示；自有 preset 可直接挂，删自写提示 |
| 6 | `client-commands` / `client-input-trigger` 拆分后的命令/输入源服务 | 观察项 | 能力在 0.3 已存在，0.4 只是搬家并新增少量 API；只在自建 composer/命令系统时才涉及 |
| 7 | `ui-session-panel` / `ui-workspace` / `ui-sidebar-right` 的原生 UI 面 | 观察项 | 多文件夹行、Edit workspace、后台 tab/openMode 等减少自研 UI 的机会，但绑定 0.4 较深 |
| 8 | `plugin-manager` 的 `plugins.bundle.settings` / `plugins.section.detail` 与推荐资格规则 | 观察项 | 真正的新贡献 slot，适合把配置/设置页挂到原生 Plugins；推荐规则只是资格修正 |
| 9 | Workspace Files host 坐标、session-stop 删除清理、`exec-host-policy` | 观察项 | 只有需要远程执行主机或严格删除生命周期时才用；exec-host-policy 仍 experimental |
| 10 | `typert-generator` 源分析 / `util-text-*` / `ui-worktree` | 观察项 | 工具或抽取物：API 影响分析、文本/密钥识别、worktree UI 复用价值取决于具体自研面，不是平台级新原语 |

## 4. 方法与不确定性

- 这是**静态双 tag 对比**：未启动 0.4 应用、未运行行为回归、未读取任何 profile 的最终 `cordis.patch.yml`/overlay；「默认挂载」只指随包 bundle 的静态默认，真实部署可能覆盖。
- 稳定性判断来自包目录与 README 表述，不是 DSH 的正式稳定性承诺；`experimental-*` 名称、仓库路径与 README 的 experimental 自述一致时按实验性处理。
- `ui-worktree`、`ui-code-viewer`、`exec-host-policy`、`util-text-detection`/`util-text-secrets` 的「抽取/改名」判定依据 git rename 检出、旧 tag 文件/README 与新包 README 对照；没有验证它们与旧实现的逐项行为等价。
- 13/8 的包名计数排除了测试 fixture 包名（原始含 fixture 是 452→457）；同一名称的包移动路径不会计入新增。`dsh-experimental-session-search` 在 0.3 已存在，因此不算 0.4 新包。
- 文中「对插件意义」「强候选/观察项」均为**推断**；后续若做运行时验证，首要核实点是 session-search 在自定义 workspace 多文件夹下的检索归属、progress-updates 在第三方 preset 中的实际注入范围，以及产品分析在具体启动方式下是否满足 `runtimeVersion` 条件。
