---
topic: 钉住上游 DSH（dsh-v0.2.2-rc.5）原生定制/扩展能力一手清单，与本仓 cabinet-core 七自研域逐域对照
intent: 服务「自研是否过多、哪些自研域有原生等价物可承重、哪些是已证缺口必须自研」的推敲（261210 双包接缝与定制显性化）
opened: 2026-12-10
upstream_pin: dsh-v0.2.2-rc.5 · 9c2670d3bce5275e0d1610272958121af87787bb（vendor/UPSTREAM.md；本次调研开始时 git rev-parse 复核一致，工作树干净）
---

# DSH 原生定制能力地图 × 本仓七域对照

> 方法：只对钉住的 `vendor/dsh/` 做定向 read/grep（未通读子模块树，未改动任何文件或 git 状态）。
> 每条断言标注「✔ 已验证」（给出钉住源码路径与行号）或「推断/未验证」。
> 本仓负知识『任何「原生已经帮我们挡住了」的假设都要先读源码再信』在本材料中逐条执行：
> 下文 §1.13 把本仓既有断言逐一对照钉住源码复核。
> 路径约定：`vendor/dsh/...` 为钉住上游源码；其余为本仓路径。行号为本次调研时读取所见。

## 一、原生定制/扩展能力清单（逐机制 + 引用）

### 1.1 组合层：profile、bundle 与 patch 方言

- ✔ profile 是 `$DSH_HOME/profiles/<name>/` 目录，含 `package.json`（`dsh.profile.bundles` 有序列表）与 **`cordis.patch.yml`（用户自己的 patch 层，在所有 bundle 层之后应用，长驻面热重载）**。组合顺序：空表 → 各 bundle patch（按 `dsh.profile.bundles` 序）→ profile 自身 patch → 启动器 `--patch` overlay。`vendor/dsh/packages/boot/app-boot/src/profile.ts` L5-14、L41-42、L708-709。
- ✔ bundle 是 npm 包，manifest 声明 `"dsh": { "bundle": { "patch": "./cordis.patch.yml" } }`（单文件或有序列表）。`vendor/dsh/packages/boot/app-boot/src/profile.ts` L9-11、L54-60。
- ✔ patch 方言：`insert: [rows]` 追加行（可按 `id` 插入 `group: true` 行的 `config` 内）；带 `id` 无 `insert` 的 patch 定位既有行，**`config` 整体替换、绝不深合并**；行可带 `disabled`（布尔/null/`!!js` 表达式）、`inject`、`intercept`、`isolate`；`!!js` 只在 `config` 与 `disabled` 内求值。`vendor/dsh/packages/preset/agent-preset/skills/dsh-doc/references/composition-reference.md` L7-18；解析与 fail-loud 实现 `vendor/dsh/packages/boot/app-boot/src/index.ts` L525-564、L591-609。
- ✔ 发布闭包：`base`（`vendor/dsh/packages/bundle/base/cordis.patch.yml`）+ `web-app`（`vendor/dsh/packages/bundle/web-app/cordis.patch.yml`，L1-3 注明「web-app 在 base 之后应用，profile patch 与 --patch 更后」）。本仓 `cordis.patch.yml` 的裸 `- id:` 覆盖即作用在这两层之上。
- ✔ 无代码安装通道：`plugin_manager` `install_bundle` 接受「`package.json` + `cordis.patch.yml` 两文件目录」，不需要任何插件 JS。`vendor/dsh/packages/preset/agent-preset/skills/dsh-doc/references/compositions.md` L13-47。

### 1.2 Agent Preset 系统（原生「一个定制 agent」的单位）

- ✔ **preset = 一条声明式 `@deepseek-ai/dsh-agent-preset` 行**，`Config = { id(必填), name?, description?, order?, plugins(必填 Cordis 入口列表) }`；插件本体只做 `ctx.agentPresets.register(config)`。`vendor/dsh/packages/preset/agent-preset/src/index.ts` L9、L16-23、L27-29。
- ✔ registry 立即激活（eagerly activated once，多个选择它的 Agent 共享同一 revision）；重复 id 拒绝；激活失败留在名册上带诊断，不绑定新会话。`vendor/dsh/packages/preset/agent-preset-registry/src/index.ts` L97-138；`.../dsh-doc/references/compositions.md` L73。
- ✔ 每个 preset revision 拥有独立 scope（`createScope`），Agent 经 `bindScopeParent` 加入；**子代理默认加入父的精确 revision**（`composeFrom`），spawn 也可显式选别的 preset（见 §1.9）。`vendor/dsh/packages/preset/agent-preset-registry/src/index.ts` L119-131、L281-327。
- ✔ 会话取得 preset：`agentPresets.presetForSession(session)` 同步读会话日志投影（`agent-preset/selected` 事件）；重启恢复用该 id 的当前定义，定义缺失则拒绝恢复。`vendor/dsh/packages/preset/agent-preset-registry/src/index.ts` L74-78、L89-91；`vendor/dsh/packages/api/session-controller/src/agent.ts` L240-241。
- ✔ `select` 只允许空白会话（首轮开始后 `agent-preset/locked`）；`defaultId = selectedDefault(volatile，用户可改) ?? default(组合声明)`。`vendor/dsh/packages/preset/agent-preset-registry/src/index.ts` L56-59、L82、L364-383。
- ✔ **旧式 `$DSH_HOME/.agent-presets/<id>/`（preset.yml + agent.cordis.yml）目录已死**：钉住源码中无任何读取点（全 `packages/` grep `.agent-presets` 仅命中文档 `compositions.md` L65 的迁移说明）。
- ✔ **终端用户不写插件代码即可新增 persona：可以。** 两条纯文件路径：① 直接编辑 profile 的 `cordis.patch.yml` 插入 `preset-<id>` 行（§1.1，热重载）；② 两文件 bundle 经 `plugin_manager` 安装（§1.1）。preset 的 `plugins:` 可声明 persona（prompt）、tools、skill-filesystem、agent-instructions、compaction、subagent 等任意已安装插件行。**模型路由不在 preset 声明里**（见 §1.5）。
- ✔ 原生「一个定制 agent」的单位 = **preset 定义（一份插件组合声明）+ 会话级绑定**，不是「persona 文件目录」，也不是运行期可变的 agent 对象。

### 1.3 Persona 与 system-prompt

- ✔ `@deepseek-ai/dsh-persona` 是 **scope-only 行**：挂在 preset 内遮蔽部署级 persona；挂全局会与 prompt registry 自身注册冲突而 fail loud。Config：`prefix`（必填，`{{…}}` 严格插值）、`suffix`、`complete`（prefix 即完整系统提示）、`includeRuntimeContext`。`vendor/dsh/packages/preset/persona/src/index.ts` L4-13、L30-54、L62-75。
- ✔ `system-prompt/assemble` 是 scope-filtered waterfall，可改提示段呈现。`vendor/dsh/packages/core/system-prompt/src/index.ts` L31、L685。
- ✔ `agent-instructions` 注入 AGENTS.md/CLAUDE.md 链，Config 有 `projectRootMarkers`（默认含 `.git`）与 `maxBytes`（必填）。`vendor/dsh/packages/context/agent-instructions/src/config.ts` L12、L20-26、L42-43。注意：`skill-filesystem` 自己的项目根探测**只认 `.git`**（`vendor/dsh/packages/skill/skill-filesystem/src/index.ts` L959-969），与 agent-instructions 的可配 markers 是两套逻辑。

### 1.4 ScopedLayers 语义（技能/工具/提示注册表的共同底座）

- ✔ `ScopedLayers.merge`：全局层 + 沿 scope 链的既有 overlay（远祖先到、最近层最后），**同名条目最近层遮蔽（shadow）胜出；没有任何删除通道**。`vendor/dsh/packages/core/scope/src/store.ts` L201-217。
- ✔ 技能注册表同规则：`collectFresh` 先全局后链上 overlay，`merged.set(name, entry)` 同名替换；**rank 只在同一层内决定重名优先级**（runtime 250 < bundled 600 等）。`vendor/dsh/packages/skill/skill/src/index.ts` L551-565、L807-811、L25-28。
- ✔ `skills.registerProvider(create)` 按调用 ctx 的 scope 归档：preset 常备组合挂的 provider 只进该 preset 层；host 行/仓库插件进全局层；fiber 卸载自动撤销并失效缓存。`vendor/dsh/packages/skill/skill/src/index.ts` L379-428。
- ✔ 结论（验证本仓断言）：**子层不能删除上层技能，只能同名遮蔽或增量**；preset 级 `skill-filesystem` 扫到的技能对该 preset 的 agent 永远可见，白名单隔离必须靠「上层不扫 + 作用域化 provider 只供子集」。本仓 note 的这条断言属实：`notes/implemented/architecture/2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md` L10、L44。

### 1.5 工具注册表、restrict、guard 与执行管线

- ✔ `tools.register` 全局或 agent scope；scoped 遮蔽全局；同层重名拒绝。`vendor/dsh/packages/core/tools/src/index.ts` L121-153。
- ✔ **`tools.restrict({allow/deny})` 只过滤 inherited（全局+祖先层）工具， viewing scope 的 own 层注册无条件可见**；必须在 scoped ctx（`agent.ctx`）调用；空 filter/未知名/保留名 `run_code` 均抛错；限制沿 scope 链求交。`vendor/dsh/packages/core/tools/src/index.ts` L155-227（own 豁免在 L219-225）。本仓断言「restrict 只过滤 inherited 不裁 own」属实（`notes/.../2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md` L43）。
- ✔ 执行管线顺序：`tools/pre-execute` waterfall（默认 allow）→ `ask` 经审批 seam 解析 → **allow 后才跑 `ctx.tools.guard`（全局+链上 guard，首个 denial 生效）** → dispatch（`tools/execute` around）→ `tools/post-execute`（accept/block/替换）→ `tools/result`。`vendor/dsh/packages/core/tools/src/pipeline.ts` L191-234、L384-397（index.ts）、L494-533；事件均 scope-filtered（agent-scoped listener 只收该 agent 的调用）。`vendor/dsh/packages/core/tools/src/events.ts` L8-49。
- ✔ **审批 fail-closed（「审批默认拒」的精确含义）**：默认 policy 是 `ask`；`ask` 在 ① 未组合 ApprovalService、② 调用无 agent、③ 无终端 answerer/answerer 抛错、④ 用户 rejected/cancelled/unavailable 时一律降级为 deny（`APPROVAL_UNAVAILABLE`/`APPROVAL_REJECTED`/`APPROVAL_CANCELLED`）。`never` policy 在 waterfall 之前确定性拒绝。审批是一次性的（allowed-once），逐条写会话审计。`vendor/dsh/packages/core/tools/src/pipeline.ts` L428-481；`vendor/dsh/packages/interaction/user-approval/README.md` L12、L32、L36、L78。user-approval 源码中**没有** subagent 专门拒绝逻辑（grep `subagent|origin|parent` 零命中）——子代理场景的「拒」来自 answerer 缺席/不可达的 fail-closed，而非子代理身份本身。
- ✔ 模型路由与推理档位：`agent.model.select(selection)`（provider/model/reasoningEffort）是步骤准备前的唯一合法改路由通道；`agent/request` waterfall 只能改 `LlmCallConfig`（如 maxTokens），**提出与已固定路由/档位不同的 provider/model/reasoningEffort 会抛错**。`vendor/dsh/packages/core/agent/src/runtime-types.ts` L71、L351、L364、L374；`vendor/dsh/packages/core/agent-loop/src/agent.ts` L637-645。
- ✔ 部署默认模型：`agent-default-model` 的 provider/model/reasoningEffort 是 live Config，保存的选择写回 profile patch。`vendor/dsh/packages/core/agent-default-model/README.md` L12、L34-39。

### 1.6 Skill 系统（SKILL.md / 扫描 / 作用域）

- ✔ 格式：目录 bundle `<dir>/SKILL.md` 或扁平 `<name>.md`；YAML frontmatter 必填 `name`（kebab-case）与 `description`，可选 `whenToUse`、`disable-model-invocation`、`user-invocable`（布尔，旧驼峰键拒绝）、`metadata`（**不透明对象，registry 不解释其内容**）。`vendor/dsh/packages/skill/skill-filesystem/src/index.ts` L737-765、L811-854、L1014-1059；`vendor/dsh/packages/skill/skill/src/index.ts` L82-83。
- ✔ 扫描根与 rank（低者胜）：项目 `.dsh/skills`(100) → 项目 `.agents/skills`(200) → `customSkillDirs`(300) → `$DSH_HOME/skills`(400，跳过 `.system`) → `~/.agents/skills`(500) → bundled(600)。`includeDefaultRoots: false` 时只剩 custom + 显式 `bundledSkillDir`。`vendor/dsh/packages/skill/skill-filesystem/src/index.ts` L35-39、L48-88、L251-271、L171-176。
- ✔ 热刷新：chokidar watch + 宿主 `fs/observed`（write/edit 工具 mutation）同步失效。`vendor/dsh/packages/skill/skill-filesystem/src/index.ts` L139-145、L293-615。
- ✔ 模型面：`tool-skill` 提供 `skill` 加载工具与 `<available_skills>` 目录（durable catalog，变更追加替换目录）；用户面 `/name` 调用。`vendor/dsh/packages/skill/tool-skill/README.md` L12、L28-34。
- ✔ 按 agent 作用域化：见 §1.4（provider 按 scope 归档 + 链上遮蔽）。本仓 `packages/dsh-smart-assistant/src/host/skill-provider.ts` 在 `agent/created` 用 `agent.ctx.skills.registerProvider` 按席供子集，正是踩在原生机制上。
- 注意：`workspace-discovery` **不是上游技能**——全 `vendor/dsh` grep 零命中；它是本仓策展技能 `packages/dsh-smart-assistant/presets/assistant/skills/workspace-discovery/SKILL.md`，经原生 skill 机制注入。

### 1.7 插件 Config / Cordis Schema / settings（无代码可配面）

- ✔ 插件以 schemastery `Config`（`z.object`）声明 schema（如 `vendor/dsh/packages/skill/skill-filesystem/src/index.ts` L75-88）；Loader 按 schema 校验行 `config`。
- ✔ 用户无代码可配：① profile `cordis.patch.yml` 对任意行 `config` 整体替换（§1.1）；② **settings 表单只允许运行态编辑 `volatile` 字段**（`z.string().volatile()` 等），经 `configEditor.edit` 持久化进 profile patch，带 revision 冲突拒绝（`SETTINGS_CONFLICT`）与 secret 脱敏（`role('secret')`）；非 volatile 字段运行态拒写。`vendor/dsh/packages/settings/settings/src/index.ts` L302-341、L348-424（volatile 校验 L386-389、L400-410）。
- ✔ `settings.configure({auto})` 只注册实例级「是否自动生成设置页」策略，不改 Config。`vendor/dsh/packages/settings/settings/src/index.ts` L260-277。钉住版本没有 `settings.register()` API（本仓护栏措辞指向的旧接口不存在于该版本）。
- ✔ preset registry 自身把 `selectedDefault` 声明为 volatile，用户可在 UI 改默认 preset 并写回 profile patch。`vendor/dsh/packages/preset/agent-preset-registry/src/index.ts` L56-59。

### 1.8 记忆 / 知识 / 压缩 / 文档 / 交付物

- ✔ **compaction = 会话内上下文压缩，不是长期记忆**：token 压力把最旧历史浓缩成一条 summary（额外一次模型请求），保留近期消息；不能压系统提示/工具/会话前缀。`vendor/dsh/packages/compaction/compaction-basic/README.md` L12。`compaction-tool-result-pruner` 先裁超大工具输出（本仓 patch 已配 thresholdChars/headChars/tailChars）。
- ✔ **session-query-sqlite = 会话历史 FTS5 派生索引**：`tokenize = 'unicode61'`（**无 CJK n-gram**），字面短语查询（FTS5 语法惰性化），独立派生库不改会话存储；`openAt` 默认 `startup`，但 **base 与 web-app 发布组合都置 `openAt: never` + `path: ':memory:'`（全文检索 opt-in）**。`vendor/dsh/packages/session-query/session-query-sqlite/src/schema.ts` L127-137、L158-168；`src/index.ts` L208、L334-341；`vendor/dsh/packages/bundle/base/cordis.patch.yml` L149-161；`vendor/dsh/packages/bundle/web-app/cordis.patch.yml` L22-30。
- ✔ 模型面跨会话检索工具 `tool-session-query` 是 **experimental**（不在 base/web-app 闭包），跨会话授权 = **cwd 全等**。`vendor/dsh/packages/experimental/session-search/cordis.patch.yml` L13-14；`vendor/dsh/packages/experimental/tool-session-query/src/workspace-access.ts` L81-97（L96-97 `header.cwd === caller.header.cwd`）。
- ✔ **原生长期记忆：不存在。** 全 `vendor/dsh/packages` grep `long-term memory|MEMORY\.md`（*.ts）仅命中 `experimental/tool-ralph/src/index.ts` L157、L180 的提示词文本（「工作区即长期记忆」修辞），无任何记忆读写/巩固/守卫机制。`storage` 组（storage/storage-json/storage-sqlite/storage-domain）是**宿主侧通用类型化记录存储，无模型可见语义**。`vendor/dsh/packages/storage/storage/README.md` L12、L28-32。
- ✔ **原生「只读知识集合 + 密级/可信度标注」：不存在。** 最接近的三块：① skill 的 `references/` 随技能按需读（§1.6）；② `mcp-resources` 远程只读资源（§1.11）；③ session-query 历史检索（上文）。三者都没有 classification/trust 声明、没有目录 catalog、没有读围栏。
- ✔ 文档提取/转换：`office-kit`（LibreOffice 原生引擎或 Node WASM；convert/renderImages/convertTo/recalculate；输出落宿主私有 output store，绝不写工作区）。`vendor/dsh/packages/document/office-kit/README.md` L12、L32-39。`tool-office` 三工具（office_render/office_convert/office_recalculate）**由 Office 技能加载激活**，无技能则 UNKNOWN_TOOL。`vendor/dsh/packages/document/tool-office/README.md` L12、L28-30。注意：本仓文档提到的 `document-reader` 是 **cabinet-core 自己的模块**（`packages/cabinet-core/src/verify/document-reader.ts`），上游无同名包（grep 零命中）。
- ✔ 交付物：`tool-present` 声明最终文件（记录绝对路径，不复制内容）；`deliverable-file-references` 提供共享输出/文件链接提示段；`workspace-changes` 按顶层 turn 用 git 快照+整文件捕获汇总变更文件（**subagent 会话不记录**；无 git 时只列 file-tool 编辑）。`vendor/dsh/packages/deliverables/tool-present/README.md` L12、L28-32；`vendor/dsh/packages/deliverables/workspace-changes/README.md` L12、L44。

### 1.9 schedule / subagent / sessionController（例程与委派原语）

- ✔ schedule：Host 级 `ctx.schedule` + 四工具 `schedule_create/list/view/edit`；目标三态（既有会话 / 复用一新会话 / 每次新会话）；任务持久化 survive 重启，**重启后循环任务只补发最近一次错过**；投递非原子（crash 可重复投递）。`vendor/dsh/packages/schedule/schedule/README.md` L12、L30-39；`vendor/dsh/packages/schedule/AGENTS.md`（targets/delivery 契约）。
- ✔ **schedule 对 subagent 硬拒（双层）**：工具层「A delegated subagent cannot use scheduled tasks.」（即使 preset 暴露了工具）；服务层 `delegationDepthOf(agent) > 0` 或 subagent-origin 目标会话 → `subagent_session` 错误。`vendor/dsh/packages/schedule/tool-schedule/src/index.ts` L292-307；`vendor/dsh/packages/schedule/schedule/src/index.ts` L114、L658、L671。
- ✔ subagent：一服务多 provider（spawn/fork-in-process 可续聊；ACP/SDK/Codex/ClaudeCode 一次性）。spawn 能力 `agentOptions/agentPreset/outputSchema/depthLimit`，`inheritsParentContext = false`。`vendor/dsh/packages/subagent/subagent-spawn-in-process/src/index.ts` L38-46。
- ✔ `tool-subagent` Config 原生暴露 `agentPreset` 与 `allowedAgentPresets`（模型可选子 preset，spawn only）及 `agentOptions.reasoningEffort/maxTokens`。**本仓「禁配 agentPreset」是自家 Gate 4 收紧，不是原生限制**。`vendor/dsh/packages/subagent/tool-subagent/src/index.ts` L91-100、L152、L283；`vendor/dsh/packages/subagent/subagent/README.md` L74。
- ✔ 深度与容量：`maxDepth` 默认 1（0 禁委派）；`maxActiveSubagents` 默认 8/树，容量满 `ACTIVATION_LIMIT_REACHED` 不排队。`vendor/dsh/packages/subagent/subagent/README.md` L49-57。
- ✔ **依赖父会话存活的精确语义**：子代理续聊/浏览器 prompt 要求**树根（顶层父会话）活着**（`subagent tree root is not live` → `CONTINUATION_UNAVAILABLE`）；直接创建者可以离线；运行中的后代不会因父处置自动死，宿主须 `drainDescendants([root])`；归档经 archive admission 联停运行中后代。`vendor/dsh/packages/subagent/subagent/src/manager.ts` L503-522、L611-616；`vendor/dsh/packages/subagent/subagent/README.md` L78、L82；`vendor/dsh/packages/api/session-controller/src/archived-session-gate.ts` L3-6、L53。
- ✔ **subagent 侧栏隐藏（原生，零 DOM hack）**：workspace 会话树 `sessionVisible` 对 `origin === 'subagent'` 直接返回 false（「Subagent children use their parent header catalog」）。`vendor/dsh/packages/client/ui-workspace/src/client/tree.ts` L223-235。
- ✔ sessionController：create（preset-aware、空白会话复用）/fork/resume/prompt/rename/queue/model/archive；**subagent-origin 会话被通用路由拒绝**（`ApiSessionSubagentOwnership`，须走 subagent delivery）；归档会话及其 subagent 后代在 `agent/pre-step` 被 gate 拒绝跑模型步。`vendor/dsh/packages/api/session-controller/README.md` L38、L50、L81；`src/agent.ts` L94-111。

### 1.10 guard / sandbox / fs / web（原生强制面的真实边界）

- ✔ **fs-sandbox 不拦读**：`SandboxedFileSystem` 只对五个 mutation（writeText/editText/patchText/deleteFile/moveFile）加 mode 围栏；「Reads pass through untouched: every mode permits reading」。`read-only` 拒一切写；`workspace-write` 只允许 workspace/额外授权根/平台 temp；`danger-full-access` 不设防。是**可信代码内的策略围栏，不是内核边界**（接受收窄后的 TOCTOU）。`vendor/dsh/packages/fs/fs-sandbox/src/index.ts` L1-27、L80-178；README L12、L52、L125。
- ✔ **sandbox-local 不断网（全平台）**：bwrap profile = `--ro-bind / / --dev /dev --unshare-pid --proc /proc --die-with-parent`（**无 `--unshare-net`**）；Seatbelt = `(allow default)` + `(deny file-write*)` + 写白名单（**网络默认放行**）；Landlock 只授文件访问；Windows ACL 只管写且 reads unconfined（partial）。`vendor/dsh/packages/sandbox/sandbox-local/src/profiles.ts` L16-23、L30-36、L53-59；README L83、L134。
- ✔ sandbox-policy：每会话 mode 解析（默认 `read-only`）+ 显式升级审批（一次一调用更宽 mode）+ 模型可见当前策略；fs 围栏与 bash runner 共享同一 `writableRoots`。`vendor/dsh/packages/sandbox/sandbox-policy/README.md` L12、L36-49；`vendor/dsh/packages/fs/fs-sandbox/README.md` L48、L52。
- ✔ fs-local：**原子写**（私有 sibling 目录 staging + rename 发布）与版本守卫（`FS_STALE_VERSION`、read-match-write edit 临界区）是原生能力；但 **`config.cwd` 只是解析默认，不是围栏——绝对路径与 `..` 不受限**。`vendor/dsh/packages/fs/fs-local/src/fsio.ts` L4、L664-667；README L12、L32、L53-57。
- ✔ `fs-observation-policy`：read-before-edit + 读后变更拒写（观察不持久化，恢复会话须重读）。`vendor/dsh/packages/fs/fs-observation-policy/README.md` L12。
- ✔ `tool-fs` Config `applyPatch` 默认 false（true 才挂 apply_patch 工具）。`vendor/dsh/packages/fs/tool-fs/src/index.ts` L37、L53、L97-101。
- ✔ guard 组是**_loop 卫生_，不是安全守卫**：repeat-tool-reminder 劝告式防重复调用（3/5/8 次提醒，绝不阻断）；timeout-policy 协作式工具超时（不能硬停下游）。`vendor/dsh/packages/guard/repeat-tool-reminder/README.md` L12；`vendor/dsh/packages/guard/timeout-policy/README.md` L12。
- ✔ **web-fetch-http 不做目的地限制**：「It does not restrict destination addresses, so it reaches loopback and private-network hosts」；Known Limitations 明说回环/私网/云元数据照抓，要挡需自设 `tools/pre-execute` 策略、网络禁闭或不挂 fetch 工具。有 URL 校验、同源 redirect、字节/字符上限、无凭据。`vendor/dsh/packages/web/web-fetch-http/README.md` L12、L135；`src/provider.ts` L36-44、L64-104。

### 1.11 MCP（远程工具与知识接入）

- ✔ `mcp-client`：一 server 一行 Config（`serverName` + `transport: stdio|streamable-http` + command/args/env 或 url/headers），工具名 `mcp__<server>__<tool>`；默认无 server；`${credential:REF}` 模板；自动重连预算。**纯配置即可接入，无需代码**。`vendor/dsh/packages/mcp/mcp-client/README.md` L12、L28-70。
- ✔ `mcp-resources`：三个共享工具 `list_mcp_resources` / `list_mcp_resource_templates` / `read_mcp_resource`，按调用 agent scope 解析 server；base 闭包已挂。`vendor/dsh/packages/mcp/mcp-resources/README.md` L12、L38、L50-57；`vendor/dsh/packages/bundle/base/cordis.patch.yml` L510-511。
- ✔ `mcp-manager`：运行期 server 舰队管理，`config.servers` 可经 Settings 编辑，插件也可注册自有 server；逐条目挂一个 mcp-client 实例。`vendor/dsh/packages/mcp/mcp-manager/README.md` L12。

### 1.12 UI 扩展（原生槽位，无 DOM 魔改）

- ✔ 机制：`ctx.slots.register({name, children?, store?, inject?}, Component)` 声明父拥有的扩展位；`ctx.slots.registerFactory()` 可复用组件工厂；**`ctx.slots.inject(name, () => register(...))` 向别的包声明的槽位贡献**（等声明、随声明collapse撤销、随 fiber 离开）。五种槽位 kind：single/list/keyed/chain/hoc；声明即渲染授权，未声明槽位注册在 load 时抛错。`vendor/dsh/packages/client/ui-slots/README.md` L28、L32、L48；`vendor/dsh/packages/client/AGENTS.md`（Slot and props discipline §1-2、New plugin package checklist §4）。
- ✔ 本仓用到的三个槽位都是原生声明：`sidebar.workspaces`（ui-sidebar 声明 single/root，`vendor/dsh/packages/client/ui-sidebar/src/client/index.ts` L101；ui-workspace 经 inject 注册，`.../ui-workspace/src/client/index.ts` L366-368）；`conversation.chat.turnTail`（ui-chat 声明 list/session，`.../ui-chat/src/client/chat/register-node-renderers.ts` L94；ui-schedule/ui-plan/ui-deliverables 均往里注册）；`tool.call.toolview`（ui-tool 声明 keyed/session，`.../ui-tool/src/client/apply.ts` L42）。
- ✔ 客户端插件装载：`dsh.client` manifest（platform: 'web'、`./client` export）+ web-app bundle 的 browser roster 行 + modules 扫描进 `window.__DSH_BOOT__`。`vendor/dsh/packages/bundle/web-app/cordis.patch.yml` L34-35；`vendor/dsh/packages/client/AGENTS.md`（New plugin package checklist §2-3）。
- ✔ 原生还有「Creator」自助定制入口：`ui-entry-customization` 在三处 More 菜单提供 Browse plugins / Create your plugin（开 Creator preset 空白会话起草插件请求）。`vendor/dsh/packages/client/ui-entry-customization/README.md` L14、L31-33。本仓 patch 显式禁用了它。

### 1.13 本仓既有断言复核表（逐条对照钉住源码）

| 断言（出处） | 复核 | 钉住源码证据 |
|---|---|---|
| ScopedLayers 子层只能覆盖/增量、不能删除上层技能（2026-12-05 note L10/L44） | ✔ 属实 | `vendor/dsh/packages/core/scope/src/store.ts` L208-217；`vendor/dsh/packages/skill/skill/src/index.ts` L551-565 |
| `tools.restrict` 只过滤 inherited 不裁 own（2026-12-05 note L43） | ✔ 属实 | `vendor/dsh/packages/core/tools/src/index.ts` L199-227（own 无条件可见 L219-225） |
| fs-sandbox 不拦读（docs/contracts/security.md 隐含；2026-12-06 note） | ✔ 属实 | `vendor/dsh/packages/fs/fs-sandbox/src/index.ts` L7-8、L80-178 |
| sandbox-local 全平台不断网（docs/contracts/security.md L9） | ✔ 属实 | `vendor/dsh/packages/sandbox/sandbox-local/src/profiles.ts` L17、L30-36、L54 |
| web_fetch 原生不挡回环/私网/元数据，需自设 pre-execute 围栏（2026-12-06 note L11） | ✔ 属实 | `vendor/dsh/packages/web/web-fetch-http/README.md` L12、L135 |
| subagent 侧栏原生隐藏（matter-threads note L20/L30） | ✔ 属实 | `vendor/dsh/packages/client/ui-workspace/src/client/tree.ts` L229-235 |
| schedule 对 subagent 硬拒（presets.md 矩阵；matter-threads note） | ✔ 属实（工具+服务双层） | `vendor/dsh/packages/schedule/tool-schedule/src/index.ts` L292-307；`vendor/dsh/packages/schedule/schedule/src/index.ts` L658、L671 |
| 审批默认拒（security.md「原生 SHA-256 审批卡」语境） | ✔ 机制属实，需精确化：默认 policy 是 `ask`，**fail-closed 降级拒**（无服务/无 agent/无 answerer/拒/取消）；「SHA-256」是本仓 `cabinet-core/src/ifc/taint.ts` L309-360 自算并写进 ask reason 的，不是原生卡片内置 | `vendor/dsh/packages/core/tools/src/pipeline.ts` L440-481；`vendor/dsh/packages/interaction/user-approval/README.md` L12、L32、L36 |
| 子代理依赖父会话存活（matter-threads note 语境） | ✔ 属实，需精确化：续聊/prompt 要求**树根**活着（直接创建者可离线）；运行中后代不自动随父死，归档联停经 archive admission | `vendor/dsh/packages/subagent/subagent/src/manager.ts` L611-616；`vendor/dsh/packages/subagent/subagent/README.md` L78、L82 |
| 跨会话检索授权只看 cwd 全等；全文索引默认关；FTS5 unicode61 对连续中文基本无效（matter-threads note L40） | ✔ 前两条属实；第三条：tokenizer 确为 `unicode61`（无 CJK n-gram），「连续中文基本无效」是该 tokenizer 的已知行为推断（未在本机跑中文检索实验） | `vendor/dsh/packages/experimental/tool-session-query/src/workspace-access.ts` L96-97；`vendor/dsh/packages/bundle/base/cordis.patch.yml` L149-161；`vendor/dsh/packages/session-query/session-query-sqlite/src/schema.ts` L135 |
| 「原生 SHA-256 审批卡」措辞（security.md L14） | 部分归属本仓：审批卡/一次性放行/审计是原生；SHA-256 载荷哈希与双语文案是本仓 taint.ts 构造 | `packages/cabinet-core/src/ifc/taint.ts` L309-360；`vendor/dsh/packages/interaction/user-approval/README.md` L12 |

## 二、原生「新增一个 persona」基线路径（普通用户，零插件代码）

对照本仓 pack 系统的基线。以下步骤全部只用原生机制，已在钉住源码验证各环节存在：

1. **选载体**：直接编辑 `$DSH_HOME/profiles/<profile>/cordis.patch.yml`（用户 patch 层，热重载；`vendor/dsh/packages/boot/app-boot/src/profile.ts` L5-14、L41-42），或写一个两文件 bundle（`package.json` 声明 `dsh.bundle.patch` + `cordis.patch.yml`）经 `plugin_manager install_bundle` 安装（`.../dsh-doc/references/compositions.md` L13-47）。
2. **插入 preset 声明行**（`insert:` 一个 `id: preset-<id>`、`name: '@deepseek-ai/dsh-agent-preset'` 行），`config.plugins:` 里组合：
   - `@deepseek-ai/dsh-persona`（`prefix:` 自己的角色提示；可选 `suffix/complete/includeRuntimeContext`）——身份；
   - 工具行（`tool-fs`/`tool-web`/`tool-bash`/`tool-schedule`/`tool-subagent`…按需取舍）——能力面；
   - `@deepseek-ai/dsh-skill-filesystem`（`customSkillDirs:` 指向自己的技能目录，或 `includeDefaultRoots: false` 只扫显式根）——技能面；
   - `@deepseek-ai/dsh-agent-instructions`（`projectRootMarkers`/`maxBytes`）——工作区指令；
   - compaction 组等 policies。
   格式与字段：`vendor/dsh/packages/preset/agent-preset/src/index.ts` L16-23；模板：`.../dsh-doc/references/compositions.md` L29-45。
3. **放技能文件**：`<skill-dir>/<name>/SKILL.md`（frontmatter `name`/`description` 必填，`metadata` 自由）。默认根 `$DSH_HOME/skills`（rank 400）或项目 `.dsh/skills`/`.agents/skills`；`customSkillDirs` rank 300。`vendor/dsh/packages/skill/skill-filesystem/src/index.ts` L35-39、L251-271、L811-854。
4. **选模型**：preset 声明**不含模型路由**。部署默认经 `agent-default-model` Config（provider/model/reasoningEffort，live 可改、写回 profile patch；`vendor/dsh/packages/core/agent-default-model/README.md` L12、L34-39）；每会话经 UI/`selectModel`/`agent.model.select()`（`vendor/dsh/packages/core/agent/src/runtime-types.ts` L71）。
5. **让会话用上**：新会话在 UI preset 名册选择（`ui-agent-preset`），或 `session.create` 带 `agentPreset`，或改 `agent-preset-registry` 的 `default`/`selectedDefault`（后者 volatile，Settings 可改）。**首轮开始后锁定**（`agent-preset/locked`）。`vendor/dsh/packages/preset/agent-preset-registry/src/index.ts` L56-59、L364-383；`vendor/dsh/packages/api/session-controller/README.md` L50。

基线能做到的：自定义 prompt + 工具取舍 + 技能目录 + 工作区指令 + 压缩策略 + 默认模型。
基线做不到的（与本仓 pack 系统的差集）：
- 不能删除继承的技能/工具（只能遮蔽技能、restrict 继承工具；own 层工具裁不掉）——§1.4/§1.5；
- 没有读围栏/密级/污点/断网（fs-sandbox 只管写、sandbox-local 不管网、web-fetch 不挡私网）——§1.10；
- 没有「席位组织/路由契约/蓝图包锁/事项状态机」——preset 是单会话能力组合，不是多 agent 组织（team 是单树内任务板，§4）；
- 没有长期记忆与知识分级——§1.8；
- 模型路由不能按 preset 钉死（是部署默认+会话选择）。

## 三、七域逐域对照（三态 + 证据）

三态定义：**原生等价** = 原生机制可整域承重；**部分等价** = 部分子面原生可承重、其余已证缺口；**已证缺口** = 核心语义在钉住源码中无等价物（引用源码或本仓实机证伪记录）。

| 域 | 判定 | 原生可承重子面 | 已证缺口子面 |
|---|---|---|---|
| safety | **部分等价** | 原子写、版本守卫、写围栏、read-before-edit | 读围栏/敏感路径硬拒、branded paths、严格解析、5 态 ReadResult |
| roster | **部分等价** | 会话生命周期、委派树、例程投递、能力组合声明 | 席位名册/路由契约、pack 蓝图锁与 3-way 升级、两层能力钳制、matters/dispatches 状态机、安全移植 |
| knowledge | **已证缺口**（核心）；远程接入子面原生等价（本仓已用） | mcp-resources 远程只读资源、skill references 轻量口径 | 密级/可信度 catalog、中文 2-gram FTS5 索引、只读知识禁写 |
| growth | **已证缺口** | skill 注册/热刷新（提案的落地载体） | 成长提案状态机、技能安全 Linter、宿主遥测、睡眠综合 |
| brain | **已证缺口** | agent-instructions 文件注入（只读）、compaction（会话内） | 文件脑长期记忆、2-gram 召回、200 行守卫、来源分轨、冻结快照 |
| ifc | **部分等价** | pre-execute/guard 钩子、审批 fail-closed、sandbox-policy 升级 | 污点追踪/密级门控、SSRF 双层围栏、5 条件 WriteApprover、写预算、离线 calc |
| verify | **部分等价** | 文档提取/转换（office-kit）、交付声明（present）、turn 变更汇总 | 算术/引用/备忘录核验、host-recomputed 可信度分级、脏源追踪 |

### 3.1 safety —— 部分等价

- 原生等价子面：`fs-local` 原子写（staging+rename，`vendor/dsh/packages/fs/fs-local/src/fsio.ts` L4、L664-667）与版本守卫/edit 临界区（README L53-57）；`fs-sandbox` 五 mutation 围栏（`src/index.ts` L80-178）；`sandbox-policy` 每会话 mode+升级（README L12）；`fs-observation-policy` read-before-edit（README L12）。本仓 `atomicWriteFileSync`（`packages/cabinet-core/src/safety/atomic-write.ts` L51）与原生 fs-local 原子写**功能重叠**——但 cabinet-core 零 DSH 依赖、纯 Node 可测，且宿主写门面走自己的 gateway，这是分层选择而非重复造轮子的必然。
- 已证缺口子面：**读围栏**。fs-local「absolute paths and parent traversal remain unrestricted」「cwd is a resolution default, not a containment boundary」（README L12、L32）；fs-sandbox「every mode permits reading」（src/index.ts L7-8）；Seatbelt allow-default（profiles.ts L54）。本仓 `SafeBoundaryFs`（`packages/cabinet-core/src/safety/fs.ts` L28）、branded paths（`safety/paths.ts` L13-16）、5 态 `ReadResult`（`safety/result.ts` L48）、严格解析（`safety/parse.ts`）在原生无等价物。实机证伪记录：`notes/implemented/architecture/2026-12-06-dsh-022-migration-and-boundaries.md` L11（SSRF 边界外移）与 `docs/contracts/security.md` L7-10（硬拒敏感面）。

### 3.2 roster —— 部分等价

- 原生等价子面：1 席 = 1 原生根会话的底座是 `sessionController`（create/fork/resume/rename/archive，`vendor/dsh/packages/api/session-controller/README.md` L38、L50、L81）；委派底座是 subagent 树（§1.9）；例程投递底座是 `ctx.schedule`（§1.9，本仓 `rotation.ts` L222 的 6 步轮转直接消费原生 schedule 原地改绑）；单会话能力组合声明底座是 preset（§1.2）。
- 已证缺口子面：**组织层**。preset 是「一份插件组合」，没有席位名册、`whenToConsult/cannotHandle` 路由契约、分组拓扑、`canConsult` 授权图；`agent-team` 是**单一 subagent 树内**的共享任务板（CAS 任务所有权），不创建隔离工作目录、不跨进程、不自动释放 owner（`vendor/dsh/packages/team/agent-team/README.md` L12、L38），与「多根会话席位编队」结构不同构。pack 蓝图锁（`packages/cabinet-core/src/roster/pack.ts` L76、L125 sha256 锁）、3-way 升级（`roster/portability.ts` L418-437）、两层能力钳制（`roster/capabilities.ts` L212-213 `resolveEffectiveCapabilities`；宿主侧 `packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts` L170 `clampCapabilitiesForPreset`）、matters/dispatches/routines 状态机（`roster/matters.ts`、`roster/dispatches.ts`、`roster/routines.ts` L97-170）均无原生等价。原生 `plan/`（logged planning）、`todo/`（todo_write）、`goal/`（session goals）是会话内任务板/目标，无跨会话持久事项、交付契约与席位路由，亦不构成等价（L9 显式排除）。实机证伪记录：`notes/implemented/feature/2026-11-29-matter-threads-and-native-subagents.md` L7-12（Problem 段四重缺陷正典清单：fork 串台、单长会话排队、污点传染、左栏噪音）；L28-44 是被否备选。

### 3.3 knowledge —— 已证缺口（核心语义）

- 核心缺口：密级/可信度声明 catalog（`packages/cabinet-core/src/knowledge/catalog.ts` L6-7、L125-135：`classification: public|internal|confidential`、`trust: curated|external-untrusted`，external 席硬拒 confidential）与中文 2-gram FTS5 索引（`knowledge/index-engine.ts` L281-283 CJK 2-gram 流、L433 `kb_chunks_fts`）在钉住源码无等价物：原生 FTS5 只有 `unicode61`（`vendor/dsh/packages/session-query/session-query-sqlite/src/schema.ts` L135），且索引对象是会话历史不是策展知识；storage 是宿主侧通用记录（README L12）；mcp-resources 无分级语义。证据类别：cwd 全等授权与全文索引默认关为钉住源码已验证（§1.8/§1.13）；「unicode61 对连续中文基本无效」是 matter-threads note L40 的断言 + tokenizer 行为推断（未本机跑中文检索实验，见 §1.13 第 10 行诚实标注）。
- 原生等价子面（本仓已正确利用）：远程企业知识库走 `mcp-client` + `mcp-resources`（§1.11；`docs/guides/customization.md` L61 已声明复用）；轻量口径/SOP 随 skill `references/`（§1.6）。**这两块不需要自研连接器，本仓也没有自研。**

### 3.4 growth —— 已证缺口

- 原生 skill 系统是**静态注册 + 热刷新**（§1.4/§1.6），没有「提案 → 审批 → 落地 → 遥测 → 综合」的成长闭环；`tool-cordis` 是只读运行时 API 发现（`vendor/dsh/packages/extensions/tool-cordis/README.md` L12、L28），持久变更归 plugin-manager（人工批准安装）；`creation-recommendations`/`plugin-recommendations` 是 experimental 推荐面，不是技能成长状态机。
- 本仓 `growth/proposals.ts`（提案状态机 + 安全/预算 Linter）、`growth/telemetry.ts`（宿主权威遥测）、`growth/sleep.ts`（事件驱动睡眠综合/脱敏导出）无原生等价。落地载体（SKILL.md 写入 + 注册表热刷新）是原生的——本仓 `propose_skill`/`ingest_knowledge` 正是把提案落到原生 skill/knowledge 载体上，接缝选择正确。

### 3.5 brain —— 已证缺口

- 原生长期记忆不存在（§1.8 grep 证据：全 packages 仅 tool-ralph 提示词修辞）。compaction summary 是会话内上下文管理（README L12），不跨会话、无来源分轨、无容量守卫、无冲突冻结。agent-instructions 只读注入 AGENTS.md 链（§1.3），无写回/巩固语义。
- 本仓 `brain/memory-guard.ts` L13-14（200 行/25 KB 硬上限）、`brain/recall.ts` L37/L60（CJK 2-gram）、`brain/snapshot.ts` L72（`buildFrozenPromptSnapshot` 首轮冻结保 KV cache）、`brain/conflicts.ts`（冲突冻结）、`brain/consolidate.ts`（巩固）、`brain/proposals.ts`（来源分轨提案）均无原生等价。实机证伪记录：`notes/implemented/architecture/2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md` L11（记忆与知识混为一谈的误报问题）。

### 3.6 ifc —— 部分等价

- 原生等价子面（本仓已承重）：`tools/pre-execute` waterfall + `ctx.tools.guard` 双挂载点（§1.5；本仓 `packages/dsh-smart-assistant/src/host/ifc-hooks.ts` L225-229 prepend 前端、L462-465 guard 兜底）；审批 fail-closed 一次性放行 + 审计（§1.5）；sandbox-policy 升级审批（§1.10）。**钩子面是原生的，本仓没有自造执行管线。**
- 已证缺口子面：污点追踪与密级门控（`packages/cabinet-core/src/ifc/taint.ts` L309-360 动态 confidentialRead/untrustedInput + SHA-256 ask）、SSRF 双层围栏（`ifc/ssrf.ts`；原生 web-fetch-http 明确不挡，README L135）、5 条件 WriteApprover（`ifc/write-approver.ts` L2、L38）、写预算（`ifc/budget.ts`）、离线零网 calc（`ifc/calc.ts` L5、L499：fresh node:vm realm + Worker 硬禁闭；原生无离线计算器工具，sealed 档无 bash，office_recalculate 需 office-kit+shell 搬运）。实机证伪记录：`notes/implemented/architecture/2026-12-06-dsh-022-migration-and-boundaries.md` L11、L27-29（上游 SSRF 边界外移 + 代理 Fake-IP 误杀）。

### 3.7 verify —— 部分等价

- 原生等价子面：办公文档提取/转换/渲染（office-kit，§1.8）；交付声明与文件卡（tool-present + deliverable-file-references）；turn 级变更汇总（workspace-changes，**但 subagent 会话不记录**，README L44——席位子代理交付拿不到原生 turn diff）。本仓 `read_document` 自注册而非用 tool-office，因为 tool-office 三工具由 Office 技能激活且面向渲染/转换，不是「按行窗口只读提取」（`packages/cabinet-core/src/verify/document-reader.ts` L16 起；`verify/reader.ts`）。
- 已证缺口子面：算术核验（`verify/arithmetic-gate.ts` L77 纯解析器求值，无 eval）、引用核验（`verify/citations.ts`）、备忘录门（`verify/memo-gate.ts`）、host-recomputed 可信度分级（`verify/verification-trust.ts` L112 `crossCheckDeclaredNumbers`）、脏源追踪（`verify/freshness.ts` L42-52 mtime+sha256 指纹）。原生没有任何「把席位自报数字回溯到正文复算」的机制；workspace-changes 只汇总改了哪些文件，不核验内容。实机证伪记录：`docs/contracts/security.md` L19-20（核验不执行席位代码、自报≠已复核）。

## 四、未被利用的原生能力与机会

按「是否值得收编」排序，均为钉住源码已验证存在、本仓当前未用或显式禁用的面：

1. **`fs-observation-policy`（read-before-edit + 读后变更拒写）**：本仓保留上游默认关闭（2026-12-06 note L18）。可作 safety 写门面的补充护栏（原生版本守卫已覆盖 edit，但 write 覆盖前未读的场景它管）。代价：观察不持久化，恢复会话须重读（README L12）。**机会：低成本补强，与 checkHardGuardSync 不冲突。**
2. **settings volatile 表单**：本仓 `cabinet-host` Config 目前全走 patch 文件。把少数用户常调字段（如 `activePack`）声明为 volatile，即可让用户在原生 Settings 页无代码改配置并自动写回 profile patch（§1.7）。**机会：定制显性化的一条原生通道；注意护栏「配置用 Cordis Schema」仍满足（volatile 是 Schema 的一部分）。**
3. **sandbox-policy 的每会话 mode + 一次一调用升级**：本仓读围栏是自研纯同步守卫，写侧若对齐原生 mode（read-only/workspace-write），模型可见的 `[sandbox: …]` 标记与升级提示可与原生 bash/fs 家族一致（§1.10）。**机会：统一模型面拒绝文案；但原生不拦读，读围栏仍须自研，不能整域交出去。**
4. **`agent-team`（共享任务板 + CAS 所有权）**：本仓显式禁用 `ui-agent-team`/`tool-agent-team`（2026-12-06 note L12、L31-32，理由：与「事项+隔离专席子代理」重叠的第二套编排开关）。它是单树内任务板，不替代 matters；但若未来要在**一个专事内部**做多子代理分工，原生 team 比自研 dispatches 子面更省。**机会：限定在单树内分工场景再评估；当前禁用理由仍成立。**
5. **`workflow`（脚本化 fan-out）与 `goal-round-driver`（自动续轮）**：本仓 delegation 组 isolate 了 workflowEngine，goal 工具收起（presets.md L12）。原生 workflow 适合「一次审计多文件」类批处理；goal 适合长目标自动续轮。**机会：专事内批处理可评估 workflow；但两者都引入模型可见编排面，与「零混淆桌面 UX」取舍需人拍板。**
6. **`mcp-manager` Settings 可编辑 server 列表**：本仓保留启用（2026-12-06 note L31）。远程知识库接入已正确走原生（§1.11），**无需自研连接器——这条是「已利用」的确认，不是缺口。**
7. **`ui-entry-customization` / Creator preset**：原生「让 agent 帮你写插件」的自助定制入口，本仓禁用。若目标用户是「不写代码的桌面主人」，Creator 起草 + plugin_manager 安装是原生定制闭环；但它引入插件市场心智，与当前「pack 声明式定制」路线竞争。**机会：作为 pack 之外的第二条定制通道评估，非必须。**
8. **`compaction-image-offload`**：compaction 组还有图片离载包，本仓 patch 未挂。长对话含图时可省 token。**机会：小成本按需挂载。**
9. **`storage-sqlite` 后端**：base 已挂 storage+storage-json+storage-domain；本仓知识索引用自己的 `node:sqlite` 缓存（零 DSH 依赖纯核约束）。**不建议收编**：cabinet-core 零 `@deepseek-ai/*` 是 Gate 01 硬约束，storage 是 DSH 服务，收编会破坏纯核可测性；此处列出仅为说明「原生有持久化底座，但分层约束优先」。

## 五、已证缺口清单（必须自研，附钉住源码/实机证伪证据）

每条 = 原生没有 + 证据 + 本仓承重模块。这些是「自研过多」怀疑的**反证**：以下域不是重复造轮子，而是原生边界外的必要自研。

1. **读围栏与敏感路径硬拒**（safety/ifc）：fs-sandbox 每 mode 允许读（`vendor/dsh/packages/fs/fs-sandbox/src/index.ts` L7-8）；fs-local 绝对路径/`..` 不受限（README L32）；Seatbelt allow-default（`sandbox-local/src/profiles.ts` L54）。承重：`cabinet-core/src/safety/fs.ts` L28、`ifc/guard.ts` L180。
2. **网络禁闭与 SSRF 围栏**（ifc）：sandbox-local 三平台 profile 均无网络隔离（`profiles.ts` L17/L30-36/L54）；web-fetch-http 明确可达回环/私网/云元数据（README L135）。承重：`ifc/ssrf.ts` + 宿主 Layer 2 DNS（`docs/contracts/security.md` L7；2026-12-06 note L27-29）。
3. **污点追踪 / 密级门控 / 跨席转移审批**（ifc/knowledge）：原生审批是一次性人工放行，无污点状态机（`user-approval/README.md` L12）；无 classification/trust 概念（§1.8 grep）。承重：`ifc/taint.ts` L309-360、`knowledge/catalog.ts` L125-135。
4. **长期记忆 / 文件脑**（brain）：全 packages 无记忆机制（grep 仅 tool-ralph 提示词，`experimental/tool-ralph/src/index.ts` L157/L180）；compaction 会话内（README L12）。承重：`brain/memory-guard.ts` L13-14、`brain/recall.ts` L37/L60、`brain/snapshot.ts` L72、`brain/conflicts.ts`、`brain/consolidate.ts`。
5. **知识分级 catalog 与中文检索**（knowledge）：原生 FTS5 仅 unicode61（`session-query-sqlite/src/schema.ts` L135）；索引对象是会话历史非策展知识；跨会话授权 cwd 全等（`experimental/tool-session-query/src/workspace-access.ts` L96-97）。承重：`knowledge/catalog.ts`、`knowledge/index-engine.ts` L281-283/L433。证据：cwd 全等/默认关源码已验证；中文检索效果为 matter-threads note L40 断言 + tokenizer 推断（未跑实验）。
6. **技能成长闭环**（growth）：skill 注册表静态（§1.4）；tool-cordis 只读（README L12）。承重：`growth/proposals.ts`、`growth/telemetry.ts`、`growth/sleep.ts`。
7. **席位组织 / 蓝图包 / 事项状态机**（roster）：preset 是单会话组合（§1.2）；team 是单树任务板（README L12/L38）；无 pack/lock/3-way/路由契约。承重：`roster/pack.ts` L76/L125、`roster/portability.ts` L418-437、`roster/capabilities.ts` L212-213、`roster/matters.ts`、`roster/dispatches.ts`、`roster/routines.ts`。实机证伪：matter-threads note L7-12/L28-44。
8. **交付核验与可信度分级**（verify）：原生只汇总变更文件（workspace-changes README L12，且 subagent 不记录 L44），无算术/引用/备忘录复算。承重：`verify/arithmetic-gate.ts` L77、`verify/verification-trust.ts` L112、`verify/citations.ts`、`verify/freshness.ts` L42-52。
9. **技能向下删除 / own 层工具裁剪**（roster/safety 的裁剪子面）：ScopedLayers 无删除通道（`core/scope/src/store.ts` L208-217）；restrict own 豁免（`core/tools/src/index.ts` L219-225）。承重：本仓「preset 级 skill-filesystem 只扫用户扩展目录 + agent/created 作用域化 provider + system-prompt/assemble 摘段 + checkHardGuardSync 拒执行」四层协同（2026-12-05 note L26-27；`dsh-smart-assistant/src/host/skill-provider.ts`）。**这是原生机制的已知边界，本仓绕行方案正确且必要。**
10. **离线确定性核算**（ifc/verify）：原生无离线计算器工具；sealed 档物理无 bash（presets.md L11）；office_recalculate 需 office-kit + shell 搬运（tool-office README L53）。承重：`ifc/calc.ts` L5/L499（fresh node:vm + Worker 硬禁闭，BUG-137/176/177 加固）。

## 附：总体判断

- **本仓对原生能力的利用是充分的，不是「自研过多」**：执行管线、审批、作用域注册表、preset/skill/schedule/subagent/sessionController/MCP/UI 槽位全部踩在原生机制上（§1.13 复核表：10 条属实/精确化后属实，1 条 unicode61 中文检索效果为已标注推断）。
- **七域中 4 域（safety/roster/ifc/verify）是部分等价**——原生承重「机制/钩子/载体」子面，本仓自研「策略/组织/核验」子面；**3 域（knowledge/growth/brain）核心语义是已证缺口**。
- **真正的重复风险点只有一处**：safety 的原子写与 fs-local 原子写功能重叠（§3.1），但这是零 DSH 依赖纯核的分层代价，属设计选择而非失控自研。
- **可收编的原生增量**（§4）：fs-observation-policy、settings volatile 表单、sandbox-policy mode 对齐、compaction-image-offload 是低成本补强；team/workflow/Creator 是需人拍板的路线级选项。
- 未验证项（诚实标注）：unicode61 对连续中文的检索效果是 tokenizer 行为推断，未在本机跑中文检索实验；其余全部断言均有钉住源码行号或本仓实机证伪 note 支撑。
