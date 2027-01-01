---
topic: 本仓自研域与 DSH 0.4 原生能力的重叠面、可借力边界与维持自研的缺口
intent: 找出哪些自研能力在 0.4 上可以整体/部分退回原生，哪些只是可以借接口减薄适配层，哪些仍有已证缺口必须自研
---

# 本仓自研能力 × DSH 0.4 原生能力借力边界审计

本稿以 `vendor/dsh` 的 `dsh-v0.4.0-rc.2` 工作树与本仓 0.6.0 现态为准，只做源码/文档静态取证，未启动 0.4 运行态、未跑行为回归。事实句给仓库相对路径与行号；判定句是本稿判断，涉及运行态效果的地方标「推断」。

引用约定：正文与表格内的路径引用均为仓库相对路径；仅文件名（如 `cabinet.yaml`、`routines.json`）不构成路径引用。

一句话结论：**没有发现一个完整的自研域可以整体删掉交回原生**。已经整体借到原生的是若干子面——例程的定时触发、技能目录热刷新、模型文件写入的沙箱底座、交付物呈现、会话召回的 FTS 引擎；真正能明显减薄自研层的是 UI Markdown/基础组件、例程的 source delivery、DREAM 的辅助模型槽。`matters/dispatches`、`brain/dream`、知识目录、成长提案、Lite-IFC、交付核验、受控 `session_recall` 与自定义 host 文件/路由仍是已证缺口。

## 一、自研盘面

| 域 | 大致规模（本仓源码） | 关键文件 |
|---|---|---|
| roster/席位/蓝图/能力裁剪 | 纯核 `packages/dsh-smart-assistant/src/core/roster` 约 8,676 行；`seat-lifecycle` 1,240、`service` 1,516 | `packages/dsh-smart-assistant/src/core/roster/pack.ts`、`packages/dsh-smart-assistant/src/core/roster/capabilities.ts`、`packages/dsh-smart-assistant/src/host/seat-lifecycle.ts`、`packages/dsh-smart-assistant/src/host/tool-policy-hooks.ts` |
| matters/dispatches | `packages/dsh-smart-assistant/src/core/roster/matters.ts` 577、`packages/dsh-smart-assistant/src/core/roster/dispatch-state-kernel.ts` 644；`matter-coordinator` 1,499、`dispatch-coordinator` 1,878 | `packages/dsh-smart-assistant/src/core/roster/matters.ts`、`packages/dsh-smart-assistant/src/core/roster/dispatch-state-kernel.ts`、`packages/dsh-smart-assistant/src/host/matter-coordinator.ts`、`packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts` |
| routines/调度 | `packages/dsh-smart-assistant/src/core/roster/routines.ts` 308；`routine-coordinator` 1,084、`inbox-watcher` 626 | `packages/dsh-smart-assistant/src/core/roster/routines.ts`、`packages/dsh-smart-assistant/src/host/routine-coordinator.ts`、`packages/dsh-smart-assistant/src/host/inbox-watcher.ts`、`packages/dsh-smart-assistant/src/host/schedule-helpers.ts` |
| 记忆/brain/dream | `packages/dsh-smart-assistant/src/core/brain` 约 2,631、`packages/dsh-smart-assistant/src/core/dream` 约 2,019；`dream-coordinator` 1,274 | `packages/dsh-smart-assistant/src/core/brain/*`、`packages/dsh-smart-assistant/src/core/dream/*`、`packages/dsh-smart-assistant/src/host/dream-coordinator.ts`、`packages/dsh-smart-assistant/src/host/memory-write-facade.ts`、`packages/dsh-smart-assistant/src/host/memory-llm-seams.ts` |
| 知识目录/密级/中文检索 | `packages/dsh-smart-assistant/src/core/knowledge` 约 2,182 | `packages/dsh-smart-assistant/src/core/knowledge/catalog.ts`、`packages/dsh-smart-assistant/src/core/knowledge/index-engine.ts`、`packages/dsh-smart-assistant/src/host/tools/kb-search-tool.ts` |
| 成长提案/遥测/睡眠综合 | `packages/dsh-smart-assistant/src/core/growth` 约 1,859；`growth-coordinator` 1,592 | `packages/dsh-smart-assistant/src/core/growth/proposals.ts`、`packages/dsh-smart-assistant/src/core/growth/telemetry.ts`、`packages/dsh-smart-assistant/src/core/growth/sleep.ts`、`packages/dsh-smart-assistant/src/host/growth-coordinator.ts` |
| safety/IFC | `packages/dsh-smart-assistant/src/core/ifc` 约 6,427；`ifc-hooks` 1,145 | `packages/dsh-smart-assistant/src/core/ifc/guard.ts`、`packages/dsh-smart-assistant/src/core/ifc/taint.ts`、`packages/dsh-smart-assistant/src/core/ifc/ssrf.ts`、`packages/dsh-smart-assistant/src/core/ifc/tool-policy.ts`、`packages/dsh-smart-assistant/src/host/ifc-hooks.ts` |
| verify/交付物核验 | `packages/dsh-smart-assistant/src/core/verify` 约 3,217；`verify-tool` 550、`deliverable-routes` 633 | `packages/dsh-smart-assistant/src/core/verify/document-reader.ts`、`packages/dsh-smart-assistant/src/core/verify/verifier.ts`、`packages/dsh-smart-assistant/src/host/tools/verify-deliverable-tool.ts`、`packages/dsh-smart-assistant/src/host/host-fs-gateway.ts` |
| 会话召回 `session_recall` | 工具 498 行 | `packages/dsh-smart-assistant/src/host/tools/session-recall-tool.ts` |
| UI（Action Board/Reader/ambient dock） | `client` 约 16,481；Action Board 1,052、Reader 544、ambient dock 359 | `packages/dsh-smart-assistant/src/client/board/action-board.tsx`、`packages/dsh-smart-assistant/src/client/reader/reader-tab.tsx`、`packages/dsh-smart-assistant/src/client/conversation/ambient-dock.tsx`、`packages/dsh-smart-assistant/src/client/conversation/sidebar-slots.tsx` |
| UI 公共组件/Markdown | `packages/dsh-smart-assistant/src/client/contract/markdown-safe.tsx` 273、`packages/dsh-smart-assistant/src/client/contract/primitives.tsx` 831 | `packages/dsh-smart-assistant/src/client/contract/markdown-safe.tsx`、`packages/dsh-smart-assistant/src/client/contract/primitives.tsx` |
| host 文件网关/自定义路由 | `packages/dsh-smart-assistant/src/host/host-fs-gateway.ts` 1,348；19 条 `/api/cabinet.*` 路由 | `packages/dsh-smart-assistant/src/host/host-fs-gateway.ts`、`packages/dsh-smart-assistant/src/host/cabinet-routes.ts`、`packages/dsh-smart-assistant/src/host/routes/*` |

## 二、逐域判定

### 2.1 roster / 席位 / 蓝图包 / 能力裁剪

判定：**只借接口或机制**。规模见上表；蓝图包与名册数据住 `packages/dsh-smart-assistant/src/core/roster/pack.ts`（`packages/dsh-smart-assistant/src/core/roster/pack.ts:1`），能力裁剪住 `packages/dsh-smart-assistant/src/core/roster/capabilities.ts`（该文件 `:1-10`）。

- 原生候选已经用了四处：`agent-preset-registry` 的默认预设与选择锁（`vendor/dsh/packages/preset/agent-preset-registry/src/index.ts:98`、`:419-426`；`vendor/dsh/packages/preset/agent-preset-registry/src/session.ts:36-58` 的 `agentPresetSelectable` 投影）；`sessionController.create({ workspaceId, agentPreset })`（`vendor/dsh/packages/api/session-controller/src/types.ts:247-256`，本仓调用在 `packages/dsh-smart-assistant/src/host/seat-lifecycle.ts:613-618`）；每 Agent 的 `tools.restrict`（`vendor/dsh/packages/core/tools/src/index.ts:267-289`，本仓在 `packages/dsh-smart-assistant/src/host/tool-policy-hooks.ts:249-302`）。子代理也已是原生 `startActivation({ provider: 'spawn', agentPreset, ... })`（`packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts:1237-1250`）。
- 不能整体退回：原生 preset 是**组合模板**，不是可变席位记录；它表达不了本仓的 `routing`、`clearance`、`canDispatch`/`canConsult`、`authorizedDirs`、知识集合与逐席记忆，也表达不了用户运行中改 `cabinet.yaml` 的席位。蓝图包 `.pack-lock.json` 防覆盖/防复生也没有原生等价物。
- `agent-team` 不是 roster 等价物：它给同一子代理树共享任务板与共享文件系统（`vendor/dsh/packages/team/tool-agent-team/src/index.ts:27-47`），与本仓隔离专事、逐席密级和污点模型冲突；其 `defaultEnabled` 默认 false（`vendor/dsh/packages/team/agent-team/src/index.ts:54`、`:74-86`），但 0.4 起菜单开关会把选择写回 `agent-team.defaultEnabled`，影响以后所有新根会话（`vendor/dsh/packages/client/ui-agent-team/src/client/mount.ts:49`；`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.2/team-menu-default/guide.md:12`）。本仓已把 `ui-agent-team` 关闭（`packages/dsh-smart-assistant/patches/executive-shell.patch.yml:75-76`），不要用 Team 补 roster。
- 0.4 的 `ctx.agents.create()` 只是 Agent 工厂返回 `AgentHandle` 的迁移（`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.2/agent-loop-create/guide.md:17`），不改变组合语义；本仓用 `sessionController.create` 建根会话，不受影响。`subagent fork step` 让 fork 继承更多事件并可能锁死 preset（`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.2/subagent-fork-step/guide.md:14`），因此隔离子代理继续走 `spawn`，不要改走 fork。
- 风险：用户 Settings 的 `selectedDefault` 优先级高于补丁默认（`vendor/dsh/packages/preset/agent-preset-registry/src/index.ts:98`）；预设一旦在 `turn/start` 下被记录就锁定（`vendor/dsh/packages/preset/agent-preset-registry/src/session.ts:36-58`）；若把 Team 菜单重新放开，单会话开关会变成全局默认，属于默认姿态风险。

### 2.2 matters / dispatches 的会话隔离与派单

判定：**维持自研（缺口）**。matters 台账在 `packages/dsh-smart-assistant/src/core/roster/matters.ts:1-24`，派单状态核在 `packages/dsh-smart-assistant/src/core/roster/dispatch-state-kernel.ts:1`，宿主编排在 `packages/dsh-smart-assistant/src/host/matter-coordinator.ts:1`、`packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts:1`。

- 原生候选逐个排除：`sessionController.fork`/`forkSession` 会把源会话到切点的完整事件前缀复制给子会话（`vendor/dsh/packages/api/session-controller/src/index.ts:289-307`；`vendor/dsh/packages/api/session-controller/README.md:73-85`），而 matters 的设计是**新会话 + 干净 brief + 污点继承**（本仓 `packages/dsh-smart-assistant/src/host/matter-coordinator.ts:1152-1161`），fork 会把源会话历史与密级上下文一并带入，不能当隔离。
- `subagent` 的 `spawn` 已用，且是正确底座（`packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts:1237-1250`）；`fork` 在 0.4 继承更多事件，可能把排队输入和已记录 preset 带进子代理（`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.2/subagent-fork-step/guide.md:14`），更不适合做事项续接。
- `progress-updates` 只是 system prompt 里的一句进度指导（`vendor/dsh/packages/context/progress-updates/src/index.ts:15-20`），没有工具、没有持久状态，不能替代本仓的派单账本、ambient dock 或事项状态；`workspaceFiles` 只读且不做密级（`vendor/dsh/packages/api/workspace-files/README.md:12`、`:43`）；原生 `schedule` 的目标是会话/新建会话，不是带污点与回传语义的派单（`vendor/dsh/packages/schedule/schedule/src/types.ts:344-401`）。
- 原生 `agent-team` 的共享文件系统/共享任务板与「跨事项同专席真并行、同事项同专席续聊、隐藏子代理」的隔离目标相反（`vendor/dsh/packages/team/tool-agent-team/src/index.ts:27-47`），不借。
- 风险：若未来为了「保留上下文」给事项用 session fork，会同时继承机密/污点历史并可能锁 preset；这会把安全分类绕开，属于不可接受的捷径。

### 2.3 routines / 例程与调度

判定：**可部分借力**。例程声明在 `packages/dsh-smart-assistant/src/core/roster/routines.ts:1-28`，调度投影/回滚在 `packages/dsh-smart-assistant/src/host/routine-coordinator.ts:313-321`、`:323-470`，收件箱监听在 `packages/dsh-smart-assistant/src/host/inbox-watcher.ts:126`、`:366`。

- 已借原生：`ctx.schedule` 的定时触发与 cron 规范化（`packages/dsh-smart-assistant/src/host/routine-coordinator.ts:328-329`；`vendor/dsh/packages/schedule/schedule/src/types.ts:318-342` 的七种 timing），以及 `/routine` 通过原生 `ctx.commands` 注册（`packages/dsh-smart-assistant/src/roster.ts:58`、`:107`）。
- 仍自研：`routines.json` 声明、`manual`/`desk-inbox`/`schedule` 三种 trigger 语义、收件箱文件防抖/指纹去重、每席例行会话映射（`packages/dsh-smart-assistant/src/host/routine-coordinator.ts:1038-1057` 的自定义 `followup` 消息与 `lastTrigger` 状态）、执行归因、失败回滚与例程 UI。原生 schedule 不知道「例行」这个对象，也不会更新 `routines.json` 的 `lastStatus`。
- 可继续借的候选：原生 schedule 的 `new_once`/`new` 目标与 `create.workspaceId`（`vendor/dsh/packages/schedule/schedule/src/types.ts:344-401`）可以让宿主自己建例行会话，减少 `routine-sessions.json` 的会话创建/映射；`ctx.schedule.submit(id, candidate)` 的 source delivery（`vendor/dsh/packages/schedule/schedule/src/index.ts:428`；`vendor/dsh/packages/schedule/schedule/README.md:190-192`）可承接 `desk-inbox` 的「新文件到达」事件，替代自写 `followup` 的一部分；`run()` 可承接手动立即执行（`vendor/dsh/packages/schedule/schedule/src/index.ts:584`）。
- 代价与风险（推断）：原生 source delivery 会把候选文本以 `source_input_json` 包装并追加固定提示（`vendor/dsh/packages/schedule/schedule/README.md:302-314`），与本仓例行消息前缀/归因协议不同；原生任务会出现在原生 schedule 目录，和 Routines 面板可能形成两个可见入口；采用前需验证 `lastTrigger`、运行态锁与「不占 1v1 根会话」的语义不被破坏。
- 默认姿态：`desk-inbox` 默认不预启用（`docs/contracts/product.md:29-30`），因此不能为了借 source delivery 而默认加一个原生定时任务。

### 2.4 记忆 / brain / dream

判定：**维持自研（缺口）**。纯核在 `packages/dsh-smart-assistant/src/core/brain/*`、`packages/dsh-smart-assistant/src/core/dream/*`，宿主在 `packages/dsh-smart-assistant/src/host/dream-coordinator.ts:1`、`packages/dsh-smart-assistant/src/host/memory-llm-seams.ts:1-20`。

- 0.4 没有长期记忆等价物：原生 `compaction-basic` 只是按 token 压力把历史替换成一个会话内摘要，且明确不能压缩 system prompt（`vendor/dsh/packages/compaction/compaction-basic/README.md:12`）；`agent-instructions` 只加载 AGENTS.md/CLAUDE.md 链，不处理 USER.md/MEMORY.md 的来源、冲突、撤回与注入预算（`vendor/dsh/packages/context/agent-instructions/README.md:12`）；`sessionSearch` 只检索会话原文（`vendor/dsh/packages/session-search/session-search/src/types.ts:81-93`）。
- `auxiliary-model` 是**模型路由槽**，不是记忆：`AuxiliaryModel.bindSlot` 让插件声明一个任务并让用户选 primary/auxiliary（`vendor/dsh/packages/llm/auxiliary-model/README.md:62`；`vendor/dsh/packages/llm/auxiliary-model/src/index.ts:132`）。本仓 DREAM 目前自己解析 live primary/default 路由（`packages/dsh-smart-assistant/src/host/dream-coordinator.ts:1173-1212`）并直接 `prepareCall`（`packages/dsh-smart-assistant/src/host/memory-llm-seams.ts:86`）。若借槽，必须用 `defaultModel: 'primary'`，否则共享默认 `automatic` 会优先 DeepSeek Flash（`vendor/dsh/packages/llm/auxiliary-model/README.md:12`），与本仓「默认不外送记忆、不改变主路由计费」的姿态冲突；本仓 D1 已把标题固定 primary（`packages/dsh-smart-assistant/patches/cabinet-core.patch.yml:309-311`）。
- 不能退回的原因：记忆需要 `USER.md`/`shared/MEMORY.md` 的预算、`origin` 来源诚实、冲突冻结、DREAM staging/回滚与 Prompt Cache 前缀稳定（`docs/contracts/presets.md:30-45`、`docs/contracts/security.md:52-71`）；这些都是原生没有的语义。把 `session_search` 命中原文当记忆，会把未确认、未分类的对话直接注入，安全姿态更差。
- 风险：原生 compaction 是「摘要替换」而非「持久知识」，不能拿它当记忆的降级；`session-search-sqlite` 默认索引 thinking（`vendor/dsh/packages/session-search/session-search-sqlite/src/index.ts:179`、`:184`），若用它做记忆检索会产生额外敏感副本。

### 2.5 知识目录 / 密级 / 中文检索

判定：**维持自研（缺口）**。`packages/dsh-smart-assistant/src/core/knowledge/catalog.ts`、`packages/dsh-smart-assistant/src/core/knowledge/index-engine.ts:1-12`；本仓 FTS5 使用 `unicode61` 并自建 CJK 2-gram/unigram 索引流（`packages/dsh-smart-assistant/src/core/knowledge/index-engine.ts:338-353`、`:560-565`）。

- 原生 `skill references` 不是知识目录：它只是把技能资源基目录/URL/描述写进 `<skill_resources>`，提示模型按需加载（`vendor/dsh/packages/skill/skill/src/index.ts:216-233`），没有跨技能目录、密级、trust、FTS 或文档级 `untrustedFiles`。
- 原生 MCP resources 是外部 server 的资源读取工具（`list_mcp_resources`/`read_mcp_resource` 等，`vendor/dsh/packages/mcp/mcp-resources/src/tools.ts:55`），本仓 `cabinet-sealed` 物理禁用 MCP，且它没有本仓的 `public/internal/confidential` 与 `curated/external-untrusted` 分级（`docs/contracts/security.md:35-50`）。
- `sessionSearch` 只搜会话日志，不搜知识文件；它按 `cwd` 做 workspace scope（`vendor/dsh/packages/session-search/session-search/src/types.ts:117-120`），不是按知识集合根/密级过滤。它不能替代 `kb_search`。
- 可借的只有底层方法：FTS5/中文分词思路可对照（原生 session-search 用 trigram + CJK bigram，`vendor/dsh/packages/session-search/session-search-sqlite/src/text.ts:171-191`），但这不是可直接调用的知识检索服务；本仓中文查询的 unigram 兜底与 24 项预算（`packages/dsh-smart-assistant/src/core/knowledge/index-engine.ts:341-381`）仍有自研价值。
- 风险：把知识库塞进会话日志来借 sessionSearch，会让知识进入会话索引的 thinking/缓存域，破坏密级与信任边界，不要做。

### 2.6 成长提案 / 遥测 / 睡眠综合

判定：**维持自研（缺口）**。`packages/dsh-smart-assistant/src/core/growth/proposals.ts`、`packages/dsh-smart-assistant/src/core/growth/telemetry.ts`、`packages/dsh-smart-assistant/src/core/growth/sleep.ts`；宿主 `packages/dsh-smart-assistant/src/host/growth-coordinator.ts:1-20`。

- 已借原生：技能目录热刷新通过原生 `agent.ctx.skills.registerProvider` + `control.invalidate()`（`packages/dsh-smart-assistant/src/host/skill-provider.ts:4-15`、`:213-220`），提案生效后调用本仓 invalidator（`packages/dsh-smart-assistant/src/host/growth-coordinator.ts:1066`、`:1078`、`:1167`；`packages/dsh-smart-assistant/src/host/service.ts:1410`）。这部分无需再造。
- 原生 `plugin-manager` 不是成长提案的等价物：它管理 profile 的 bundle/row，安装的 Host 代码在进程内执行，每个工具动作都要 `danger-full-access` 或审批（`vendor/dsh/packages/boot/plugin-manager/README.md:31`）；本仓成长提案是技能/规则/知识的静态 Linter + 人工确认 + 遥测 + 睡眠综合，不是装插件。推荐链（`action-cards`/`creation-recommendations`/`plugin-recommendations`）本仓已全部关闭（`docs/contracts/product.md:90-95`），不能拿它当成长入口。
- `sessionSearch` 只能搜原始会话，不能代替权威遥测（本仓用工具结果事件而非会话插件事件，`docs/contracts/data-model.md:30-31`）与 sleep 的来源分轨/预算/回滚（`docs/contracts/security.md:52-71`）。
- 风险：若把 `propose_skill` 改成调 plugin-manager 安装 bundle，会把「技能提案」升级成 Host 代码安装，审批/供应链/默认隐私姿态都不同；不要混用。

### 2.7 safety / IFC

判定：**维持自研（缺口）**。`packages/dsh-smart-assistant/src/core/ifc/guard.ts`、`packages/dsh-smart-assistant/src/core/ifc/taint.ts`、`packages/dsh-smart-assistant/src/core/ifc/ssrf.ts`、`packages/dsh-smart-assistant/src/core/ifc/tool-policy.ts`、`packages/dsh-smart-assistant/src/core/ifc/write-approver.ts`，宿主 `packages/dsh-smart-assistant/src/host/ifc-hooks.ts:1-20`。

- 原生 `fs-sandbox` 是**每会话 sandbox mode**：read-only 全拒写、workspace-write 只允许 workspace 根/额外可写根/平台临时目录、danger-full-access 放行（`vendor/dsh/packages/fs/fs-sandbox/README.md:12`、`:48`、`:52`）。本仓 base 组合已经挂它（`vendor/dsh/packages/bundle/base/cordis.patch.yml:578-579`），它是有用的底座，但不含逐席 clearance、taint、凭据目录、SSRF、审批与 5 条件写审批；它允许 `/tmp`，也不能替代本仓的路径围栏。
- `exec-host-policy` 是 experimental 的执行主机路由/选择（`vendor/dsh/packages/experimental/exec-host-policy/README.md:12`、`:55`），不是文件/Shell 权限策略，本仓三档预设未采用；不要拿它当 IFC。
- `text-secrets` 是纯库：按公开格式识别 provider key/JWT/私钥块/地址口令，且明确不识别 `password=…` 这类命名赋值（`vendor/dsh/packages/util/text-secrets/README.md:12`、`:79`）；`text-detection` 只是 NUL/UTF-8 文本判定（`vendor/dsh/packages/util/text-detection/README.md:12`）。二者可以作为检测库借力，不能当权限门。本仓目前用单条正则做外发载荷检测（`packages/dsh-smart-assistant/src/core/ifc/taint.ts:439-446`），可评估用 `CredentialScanner` 扩充格式覆盖；但本仓 `packages/dsh-smart-assistant/src/core/` 要求零 `@deepseek-ai/*`（`docs/architecture.md:5`、`:35`），只能在 host 适配层引入并保持核心纯核。
- 0.4 新文本文件权限是反向变化：POSIX 下 `write`/`apply_patch`/`ctx.fs.writeText` 新文件从 0600 改为 0644（`vendor/dsh/docs/upgrade-guide/v0.4.0-rc.2/new-text-file-permissions/guide.md:12`）。本仓机器状态文件仍用 0600 原子写（`packages/dsh-smart-assistant/src/core/safety/atomic-write.ts:18-24`），但不能假设模型经原生 `write` 落下的敏感交付物是 owner-only；这是安全姿态风险，不是可借能力。
- 仍需自研：`matchesCredentialPath` 的路径段/凭据目录围栏（`packages/dsh-smart-assistant/src/core/ifc/guard.ts:204`、`:644`）、SSRF 两层 DNS/代理判定（`packages/dsh-smart-assistant/src/core/ifc/ssrf.ts:295`）、`detectSensitiveBriefPayload`（`packages/dsh-smart-assistant/src/core/ifc/taint.ts:446`）、`WriteApproverState` 五条件（`packages/dsh-smart-assistant/src/core/ifc/write-approver.ts:55`）、Sentinel ToolPolicy 三源单调合并与 MCP 四面围堵（`docs/contracts/security.md:76-91`）。上游 `HttpFetchProvider` 的 DNS TOCTOU 剩余边界也仍在（`docs/contracts/security.md:11-12`）。

### 2.8 verify / 交付物核验

判定：**维持自研（缺口）**。`packages/dsh-smart-assistant/src/core/verify/document-reader.ts:7-19`、`packages/dsh-smart-assistant/src/core/verify/verifier.ts:58`、`packages/dsh-smart-assistant/src/host/tools/verify-deliverable-tool.ts:1`、`packages/dsh-smart-assistant/src/host/host-fs-gateway.ts:64-167`、`:689-707`。

- 原生 `present` 只记录交付路径/描述，不读内容、不核验（`vendor/dsh/packages/deliverables/tool-present/README.md:12`、`:30`），且父会话必须自己调 `present` 才能声明子代理产物（同文 `:46`）。本仓把它当呈现层，继续用；核验层不能退。
- 原生 `workspace-changes` 是每 turn 的 Git 快照 + 文件工具捕获，摘要/对比只在 Host 存活，重开或重启后没有卡片（`vendor/dsh/packages/deliverables/workspace-changes/README.md:12`、`:48`）；它不是交付回执，不能替代本仓按文件签发的 `verification-receipts.json`、正文/引用源指纹与 `receiptStale`。
- 原生 `workspaceFiles` 只读、无写、无密级（`vendor/dsh/packages/api/workspace-files/README.md:12`、`:43`）；`office-kit` 是 LibreOffice/Poppler 的渲染/转换/重算服务，需要原生引擎与 subprocess（`vendor/dsh/packages/document/office-kit/README.md:12`、`:43`），它不核验声明数字/引用/来源，也不产生本仓的宿主回执；本仓已让原生 office-kit 预览继续工作（`packages/dsh-smart-assistant/patches/cabinet-core.patch.yml:354-356`），但 `verify_deliverable` 仍用纯 JS ZIP/XML/PDF 读取（`packages/dsh-smart-assistant/src/core/verify/document-reader.ts:7-9`），这对 `cabinet-sealed` 的无 Shell 姿态更合适。
- 风险：把 `workspace-changes` 或 `tool-present` 当核验证据，会在 Host 重启/跨会话后失去可复算依据；把 `office-kit` 当核验器会引入外部引擎依赖，且不能证明数字/引用正确。

### 2.9 会话召回 `session_recall`

判定：**维持自研（缺口）**，但搜索底座已借原生 `sessionQuery`。工具在 `packages/dsh-smart-assistant/src/host/tools/session-recall-tool.ts:3`、`:293-295`、`:315-316`、`:470-471`。

- 原生 `sessionQuery` 仍是本仓所用：`searchSessions` 返回 `SessionRecord` 带 `header`，并带 `bestMatch`（`vendor/dsh/packages/session-query/session-query/src/types.ts:44`、`:304`）；本仓用 `header.agentPreset`/`header.origin` 做预设/污点分类，用 `bestMatch.snippet`/`seq` 输出（`packages/dsh-smart-assistant/src/host/tools/session-recall-tool.ts:315`、`:470-471`）。
- 0.4 新 `sessionSearch` 的命中是 `SessionSearchSessionHit { sessionId, title?, cwd?, createdAt, parentSession?, match }`，`match` 有 `field/seq/time/snippet/highlights`（`vendor/dsh/packages/session-search/session-search/src/types.ts:70-93`）。它**可以替代 `bestMatch` 的 `seq/snippet` 形状**，但命中里没有 `header`，因此没有 `agentPreset`/`origin`；`origins` 只是查询过滤器，不返回分类（同文件 `:117-120`）。服务本身是 Host 信任能力，无调用方授权（`vendor/dsh/packages/session-search/session-search/README.md:85`）。所以迁移会迫使重新读会话或投影来补分类，正是迁移 Note 拒绝迁移的理由（`notes/implemented/architecture/2027-01-01-dsh-040-migration-and-boundaries.md:23`、`:45`）。
- `session-search-sqlite` 在 base 以 `warmup: false` 挂载、web-app 覆盖为 `warmup: true`（`vendor/dsh/packages/bundle/base/cordis.patch.yml:182-186`；`vendor/dsh/packages/bundle/web-app/cordis.patch.yml:31-33`）；本仓默认关闭它（`packages/dsh-smart-assistant/patches/cabinet-core.patch.yml:304-305`），保持 `session_recall` 走 `sessionQuery` 的 `openAt: first-search`（同文件 `:293-301`）。其 tokenizer 是 FTS5 trigram + CJK 字符 bigram（`vendor/dsh/packages/session-search/session-search-sqlite/src/index.ts:2`、`:174-184`；`vendor/dsh/packages/session-search/session-search-sqlite/src/text.ts:171-191`），默认索引 thinking、默认不索引 tool-result。若未来为人类搜索 UI 启用它，仍需补授权/分类；不要用它替换安全召回。
- 风险：启用第二套索引会产生额外敏感副本（含 thinking）与磁盘/CPU 成本，且默认无 UI 消费者（`notes/implemented/architecture/2027-01-01-cabinet-040-default-boundaries.md:15`、`:30-31`）。

### 2.10 UI：Action Board / Reader / ambient dock / 自定义界面

判定：**只借接口或机制**。规模见上表（`client` 约 16,481 行；Action Board 1,052、Reader 544、ambient dock 359）；本仓已经大量用原生槽，产品性表面仍自研。

- 已用槽/服务：`sidebar.workspaces` 与 `sidebar.footer.action`（`packages/dsh-smart-assistant/src/client/board/action-board.tsx:1049-1050`）；右栏 Reader 通过 `sidebarRightTabs.register` 与 `sidebar.right.pane.tab`/`.title`/`sidebar.right.tab.guide`（`packages/dsh-smart-assistant/src/client/reader/reader-tab.tsx:500-538`）；ambient dock 用 `conversation.input.dock`（`packages/dsh-smart-assistant/src/client/conversation/ambient-dock.tsx:356-357`）；成长槽用 `conversation.chat.turnTail`/`deliverables.file.actions`（`packages/dsh-smart-assistant/src/client/conversation/growth-slots.tsx:300-301`）；事项/派单卡用 `tool.call.toolview`（`packages/dsh-smart-assistant/src/client/conversation/matter-cards.tsx:503-505`）；另有 `sidebar.session.row.leading/hover`、`conversation.hero.options`、`conversation.session.header.actions/utilities` 等（`packages/dsh-smart-assistant/src/client/conversation/sidebar-slots.tsx:1025-1028`）。右栏导航用原生 `ctx.sidebarRight.openResource`（`packages/dsh-smart-assistant/src/client/contract/navigation.ts:74-90`），斜杠弹窗用原生 `ctx.commandUi`（`packages/dsh-smart-assistant/src/client/conversation/composer-controls.tsx:397-403`）。
- 0.4 新增/变化：`ui-sidebar-right` 继续是右栏宿主（`vendor/dsh/packages/client/ui-sidebar-right/README.md:12`），本仓已按它的 Tab 协议接入；`ui-session-panel` 提供 `sessionPanelActivities` 等活动区（`vendor/dsh/packages/client/ui-session-panel/README.md:12`），但本仓为保持清爽默认关闭它（`packages/dsh-smart-assistant/patches/executive-shell.patch.yml:81-83`），当前也没有使用该服务；`ui-code-viewer` 提供只读 `code.viewer` Factory（`vendor/dsh/packages/client/ui-code-viewer/README.md:12`、`:28`），本仓未用，Reader 仍用自写 `CodePre`；`client-commands`/`input-trigger` 是服务拆分，本仓用 `commandUi` 已足够，未用 input trigger（`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.2/client-commands/guide.md:12-17`、`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.2/input-trigger/guide.md:12-16`）。
- 不能整体退回：Action Board 是 `sidebar.workspaces` 的自定义占位者，承载事项/席位/归档/拖拽语义；Reader 是带密级与引用行号的右栏 Tab；ambient dock 是输入坞里的派单/记忆回执。原生 `ui-session-panel` 是会话级活动面板，不等于事项看板；原生 WorkspaceBrowser 被本仓替换是产品决定（`notes/implemented/architecture/2027-01-01-cabinet-040-default-boundaries.md:13-18`）。可考虑的是 `sessionPanelActivities` 做「在途派单」的辅助视图，但这与默认关闭/安静客厅冲突，只能作为 power-user 选项。
- 风险：重新启用 `ui-session-panel`/`ui-agent-team` 会重新引入开发者/团队 UI，且 0.4 的 Team 开关还会写全局默认；`ui-code-viewer` 若直接替代 Reader 的 `CodePre`，要保留逐行证据高亮与 `data-*` 测试锚点（推断）。

### 2.11 UI 公共组件 / Markdown

判定：**可部分借力**。本仓 `packages/dsh-smart-assistant/src/client/contract/markdown-safe.tsx` 273 行，`packages/dsh-smart-assistant/src/client/contract/primitives.tsx` 831 行；Reader 的 fallback Markdown 通过 `packages/dsh-smart-assistant/src/client/reader/source-linked-reader.tsx:199-211` 使用 `MarkdownSafe`，citation 回调在 `packages/dsh-smart-assistant/src/client/contract/markdown-safe.tsx:102-152`。

| 组件 | 0.4 原生候选 | 本仓现态 | 判定/约束 |
|---|---|---|---|
| Markdown 渲染 | `MarkdownText` + `MarkdownDelegateProvider`（`vendor/dsh/packages/client/ui-primitives/README.md:83`；导出 `vendor/dsh/packages/client/ui-primitives/src/client/index.ts:124-133`） | `MarkdownSafe` 自写有限 GFM（`packages/dsh-smart-assistant/src/client/contract/markdown-safe.tsx:175-272`），citation 点击 `onOpenCitation` | **可部分替代解析/排版**；citation 解析器、证据行号映射与信任前置保留 |
| 代码/围栏 | `CodeBlock`/`FenceCodeBlock`（`vendor/dsh/packages/client/ui-primitives/README.md:83`） | `CodePre` 逐行行号 + 证据高亮 | 静态代码可借；逐行高亮/测试锚点不保证可借 |
| 长文档 | `DetailDocument`（`vendor/dsh/packages/client/ui-primitives/README.md:84`） | Reader 的 evidence 正文 | 不适合 citation 证据；只适合无引用的长说明 |
| 错误/重试 | `FailureNotice`（`vendor/dsh/packages/client/ui-primitives/README.md:78`） | 各面板自写错误态 | 可借；无 citation 约束，低风险 |
| 设置表单 | `SettingsForm`/`SettingsValueField`/`SettingsSecretField`（`vendor/dsh/packages/client/ui-primitives/README.md:80-81`） | 本仓席位/例程/记忆表单（`cabinet.yaml`、`routines.json`） | 不直接借：原生绑定 DSH settings scope，本仓是自有配置与乐观锁 |
| 文本/引用芯片 | `UserTextRun`/`ReferenceChip`（`vendor/dsh/packages/client/ui-primitives/README.md:87`） | citation 按钮/行内文本 | 可借视觉；点击语义、`data-dsha-md-cite` 与行号目标须保留 |
| 弹窗/菜单/行内编辑/差异 | `Modal`/`Menu`/`InlineEditor`/`DiffBlock` 等 | `NModal`/`NMenu`/`NInlineEditor`/`NDiffBlock` 等包装 | 已经是原生桥接（`packages/dsh-smart-assistant/src/client/contract/primitives.tsx:2`、`:26-35`、`:116`、`:328`、`:456`、`:484`、`:522`、`:612`、`:674`）；可删 fallback，不是新借力 |

- `MarkdownSafe` 的现状：只渲染标题 1–3、引用、列表、表格、围栏、粗体/行内代码/链接（`packages/dsh-smart-assistant/src/client/contract/markdown-safe.tsx:175-272`）；`stripUnsafeHtml` 会剥掉脚本/危险标签并保留代码围栏里的尖括号（同文件 `:11-21`、`:76-100`）。它不渲染图片、数学、嵌套列表，citation 只认 `LOCAL_RE` 的本地路径/行号形态（同文件 `:102-152`）。这些正是 Reader 需要的窄语义。
- 原生 `MarkdownText` 的能力更强：未信任 GFM + TeX、owner 委托的 HTTP(S) 导航/围栏、代码高亮（`vendor/dsh/packages/client/ui-primitives/README.md:83`）；`fileMentions` 能解析行内代码 token（`vendor/dsh/packages/client/ui-primitives/src/client/markdown/render.tsx:200-213`），`openFile` 能给出 path 与首个行号（`vendor/dsh/packages/client/ui-primitives/src/client/markdown/MarkdownDelegate.tsx:50-56`），所以 citation 点击可以由本仓 resolver 提供，行号/证据目标不必丢。
- 必须保留/先解决的约束：原生 `MarkdownText` 会按绝对 HTTP(S) 加载图片（`vendor/dsh/packages/client/ui-primitives/src/client/markdown/render.tsx:98-115`、`:387-389`），而 `MarkdownSafe` 不渲染图片；如果 Reader 的源文档可能含远程图片，直接替换会在打开证据时发起外网请求，必须预处理剔除或确认文档不含图片。原生对原始 HTML 默认按字面文本渲染，`omitHtml` 可整体丢弃（`vendor/dsh/packages/client/ui-primitives/src/client/markdown/render.tsx:364-367`），与 `stripUnsafeHtml` 的「剥标签保文字」不完全等价。`MarkdownText` 要求完整本地化 `labels`（`vendor/dsh/packages/client/ui-primitives/README.md:148`；`MarkdownLabels` 在 `vendor/dsh/packages/client/ui-primitives/src/client/markdown/render.tsx:44-47`），并引入 KaTeX/Shiki 的客户端运行时（推断：比自写轻量渲染器重）。因此建议是「原生解析器 + 本仓 citation/信任适配器」的混合，而不是直接删掉 `packages/dsh-smart-assistant/src/client/contract/markdown-safe.tsx`。
- `packages/dsh-smart-assistant/src/client/contract/primitives.tsx` 的大部分不是重复造轮子，而是 `primComp` 动态探测原生导出并带缺件 fallback（`packages/dsh-smart-assistant/src/client/contract/primitives.tsx:26-35`、`:116`、`:328`、`:365`、`:456`、`:484`、`:522`、`:612`、`:674`）。0.4 已把 `Button`/`Input`/`Switch`/`Tag`/`StateDot`/`TextShimmer`/`FileTypeIcon`/`InlineEditor`/`DiffBlock`/`Menu`/`Modal`/`RiskConfirmation` 等放在 `@deepseek-ai/dsh-client-ui-primitives/client`（`vendor/dsh/packages/client/ui-primitives/src/client/index.ts:19-150` 的导出面），本仓已在使用。直接 import 能删 fallback，但会失去 host 组件缺失时的降级与 props 适配；在 0.4 已钉死的前提下可作为低优先级清理，不是当前减薄主战场。
- 风险：`MarkdownText` 的 `fileMentions` 只对行内代码 token 生效，Markdown 链接由 `openFile` 处理；本仓的 `[label](local.md#L3)` 与行内代码 `local.md:L3` 两种形态需分别验证（推断：现有 `LOCAL_RE` 的 `.ext:L3` 形态与原生 `#L3`/`:L3` 解析可能不完全一致）。此外原生渲染器会保留普通 HTTP(S) 链接的导航行为，Reader 若要禁用外链需用 delegate 的 `openExternalLink` 自行决定（`vendor/dsh/packages/client/ui-primitives/src/client/markdown/MarkdownDelegate.tsx:49-56`）。

### 2.12 host-fs-gateway / 自定义路由 / Workspace 身份

判定：**维持自研（缺口）**。网关在 `packages/dsh-smart-assistant/src/host/host-fs-gateway.ts:64-167`、`:689-707`；路由清单在 `packages/dsh-smart-assistant/src/host/cabinet-routes.ts:41-59`（19 条 `/api/cabinet.*`，与 `packages/dsh-smart-assistant/src/shared/cabinet-routes-contract.ts` 的端到端契约对应）。

- 原生 `workspaceFiles` 是只读文件预览/搜索服务：六类 RPC 都按 Session 的 `workspaceFileScope` 授权，文件操作不施加 workspace containment，只有 list/search/目录 changes 做根围栏；它不写、不做密级/污点（`vendor/dsh/packages/api/workspace-files/README.md:12`、`:43`；`vendor/dsh/packages/api/workspace-files/src/index.ts:59-60`、`:240`）。本仓网关还承担知识入库、记忆写、核验收据、deliverable 归属与受控读取，不能退。
- 自定义路由是领域 API，不是文件预览的重复：状态/席位/记忆/DREAM/成长/收件箱/派单/例程/事项/承诺/交付物/来源读取各有自己的密级与校验（`packages/dsh-smart-assistant/src/host/cabinet-routes.ts:41-59`）。原生没有这些域路由，也没有本仓的 `authorizedDirs`/`deskDir` 边界。
- Workspace v3 的变化：原生按 `workspaceId` 识别，不再以目录识别（`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.1/workspace-identity-by-id/guide.md:12`）；`workspaceRegistry.create(path)` 返回第一个主目录等于 path 的 Workspace（`vendor/dsh/packages/workspace/workspace/src/index.ts:458`、`:1007`）。本仓仍在多处用 `workspaceRegistry.create(host.deskDir, '私人幕僚台')` 取/建（`packages/dsh-smart-assistant/src/host/seat-lifecycle.ts:578`、`packages/dsh-smart-assistant/src/host/matter-coordinator.ts:405`、`:1152`），未持久化 Workspace id。若用户用 0.4 原生「Edit workspace」改走主目录，下一次本仓调用会新建同名 Workspace；旧会话/文件不丢但分组可能分裂（`notes/implemented/architecture/2027-01-01-dsh-040-migration-and-boundaries.md:34`、`:58`）。因此不能先打开原生 Workspace 编辑/多文件夹，再谈借 `workspaceFiles`；必须先固化 id。
- `session-environment` 本仓默认关闭（`packages/dsh-smart-assistant/patches/cabinet-core.patch.yml:383-384`），因为附加文件夹会被注册为全席位可写根并进入模型上下文（`docs/contracts/security.md:106`、`docs/contracts/product.md:86`）；这不是可借能力，而是默认安全边界。`workspaceFiles` 的 host 坐标（`WorkspaceLocation { path, hostId? }`、`roots`，`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.2/explicit-hostid-workspace-files/guide.md:14-15`）只在未来支持远程执行主机时才有意义，本仓当前无此需求。
- 风险：把 `workspaceFiles` 当 `host-fs-gateway` 的替代会丢掉 clearance/taint、写审批、知识入库与收据；单文件读不受 workspace 围栏，更不能当安全门（`vendor/dsh/packages/api/workspace-files/README.md:43`）。把 Workspace 身份按目录继续用，会把原生编辑变成「同名双 Workspace」的运维问题。

## 三、0.4 新 API 是否解开了旧「不能借」的理由

| API | 0.4 实际能力（源码） | 是否解决旧理由 |
|---|---|---|
| `ctx.sessionSearch` | 命中 `{ sessionId, title?, cwd?, createdAt, parentSession?, match }`，`match` 有 `seq/snippet/highlights`；无 `header`/`agentPreset`/`origin`（`vendor/dsh/packages/session-search/session-search/src/types.ts:70-93`）；Host 信任、无调用方授权（`vendor/dsh/packages/session-search/session-search/README.md:85`） | **没有**。`bestMatch` 的 `seq/snippet` 可由 `match` 替代，但安全分类所需的 `header` 仍缺；不能直接替换 `session_recall` |
| `session-search-sqlite` | base `warmup: false`，web-app `warmup: true`；FTS5 trigram + CJK bigram；默认 `indexThinking: true`、`indexToolResults: false`、默认字段含 thinking（`vendor/dsh/packages/session-search/session-search-sqlite/src/index.ts:179-184`、`vendor/dsh/packages/session-search/session-search-sqlite/src/text.ts:171-191`；bundle 行见上） | **没有**。它是独立派生索引，能省索引维护，但不提供密级/污点；默认被本仓关闭（`packages/dsh-smart-assistant/patches/cabinet-core.patch.yml:304-305`） |
| `api-workspace-files` | Session 授权 `{host, rootDir}` 的 `roots`，绝对路径，只读；单文件操作不受 workspace containment（`vendor/dsh/packages/api/workspace-files/README.md:12`、`:43`；`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.2/explicit-hostid-workspace-files/guide.md:14-15`） | **部分**。解决了「按 Session 授权读工作区文件」的接口，但没有写、没有 clearance/taint，且单文件读不受根围栏；不能替代 host-fs-gateway |
| `progress-updates` | 只注册 `behavior:progress-updates` system prompt section（`vendor/dsh/packages/context/progress-updates/src/index.ts:15-20`） | **没有**。它是行为提示，不是工具/事件/持久状态；不能替代 ambient dock、派单状态或例行运行记录 |
| `auxiliary-model` | 共享模型服务 + `bindSlot` 任务槽，支持 `defaultModel: 'primary' | 'auxiliary'`（`vendor/dsh/packages/llm/auxiliary-model/README.md:62`；`vendor/dsh/packages/llm/auxiliary-model/src/index.ts:132`） | **部分**。可替 DREAM/巩固的模型路由与设置入口；默认 `automatic` 优先 DeepSeek Flash（`vendor/dsh/packages/llm/auxiliary-model/README.md:12`），与本仓隐私/计费姿态冲突，只能显式 `primary` 并验证设置页 |
| `text-secrets` / `text-detection` | 前者按公开格式扫凭据（`vendor/dsh/packages/util/text-secrets/README.md:12`、`:79`）；后者 NUL/UTF-8 文本判定（`vendor/dsh/packages/util/text-detection/README.md:12`） | **没有**（作为策略）。只能作为库增强检测/解码；不提供路径、密级、污点、审批或 SSRF |

结论：0.4 的新 API 主要解决的是「接口/模型/索引/工作区」的通用底座问题，没有解决本仓过去不能借的核心原因——**默认隐私姿态、按席位密级/污点分类、宿主权威回执与受控写/外发**。因此不能用「新 API 有了」推导「安全域可以退回」。

## 四、借力优先级矩阵

按（收益 × 把握）从高到低；每项只写一个最小验证动作，是研究方向，不是实施计划。

| 优先级 | 借力项 | 收益/把握 | 最小验证动作 |
|---|---|---|---|
| 1 | `MarkdownText` + `MarkdownDelegateProvider` 替换 Reader 的 Markdown 解析/排版（保留 citation resolver） | 高/中高 | 用含 `file.md:L3`、`#L3`、原始 HTML、远程图片、代码围栏的 fixture 渲染，核对 citation 回调/行号、是否发起图片请求、是否与现有 `data-dsha-md-cite` 断言兼容 |
| 2 | `code.viewer` Factory 接管 Reader 的静态代码/脚本显示 | 中/高 | 用带行号与高亮行的源文件渲染，核对 `revealLine`、复制内容、无网络请求，以及证据行高亮是否仍需自写 |
| 3 | 原生 schedule 的 `new_once` + `submit` source delivery 承接例程的会话/收件箱触发 | 中高/中 | 建一个带 source 的原生任务，投递候选文本，核对 `source_input_json` 包装、`lastTrigger` 归因、例行会话映射与是否出现双入口 |
| 4 | `auxiliary-model` 槽接管 DREAM/巩固的模型路由 | 中/中低 | 以 `defaultModel: 'primary'` 绑定任务，验证默认请求仍走会话主路由、不出现辅助模型设置页泄露、无外部 provider 请求 |
| 5 | `text-secrets` 的 `CredentialScanner` 扩充外发载荷检测 | 中低/高 | 用本仓现有 secret 正则语料 + 公开格式样本对比误报/漏报；确认只能在 host 适配层引入，不破坏 `packages/dsh-smart-assistant/src/core/` 零 `@deepseek-ai/*` |
| 6 | `progress-updates` 作为 preset 级进度提示 | 低/高 | 在自有 preset 加一行，测提示词 token 成本与模型是否按「1–2 句、自然检查点」汇报；确认它不被当成状态来源 |
| 7 | `sessionPanelActivities` 做在途派单的辅助视图 | 中低/低 | 注册一个只读 activity，核对与 Action Board/ambient dock 的信息重复度；确认默认关闭 `ui-session-panel` 是否仍成立 |
| 8 | `workspaceFiles.scopeOf` 对齐 host-fs-gateway 的授权根 | 低/低 | 比较 `scope.roots` 与本仓 `deskDir`/`authorizedDirs` 的差集；验证单文件读取无围栏的缺口是否会被误用 |

已经借到、无需再评估的底座：原生 `schedule` 定时、原生 `skill` provider/invalidate、原生 `fs-sandbox`、原生 `present`、原生 `sessionQuery`、原生 `tools.restrict`、原生 `commandUi`/`commands`。它们应被视为「已借」，不是待办。

## 五、不要借力的坑

- **用 `sessionSearch` 替换 `session_recall`**：命中无 `header`/`agentPreset`/`origin`，会丢安全分类；服务无调用方授权（`vendor/dsh/packages/session-search/session-search/README.md:85`）。`match` 能替 `bestMatch` 的片段，不等于能替分类。
- **用 `sessionController.fork` 或 subagent fork 做事项续接**：fork 复制源会话事件前缀（`vendor/dsh/packages/api/session-controller/README.md:73-85`），0.4 还会继承到更多事件并可能锁 preset（`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.2/subagent-fork-step/guide.md:14`）；这与干净 brief/污点隔离相反。
- **用 `agent-team` 做席位协作**：共享文件系统/任务板与逐席密级冲突；Team 开关还会把单会话选择写成全局 `defaultEnabled`（`vendor/dsh/docs/upgrade-guide/v0.4.0-alpha.2/team-menu-default/guide.md:12`）。本仓 UI 已关闭它。
- **把 `progress-updates` 当进度状态**：它只有一句 system prompt（`vendor/dsh/packages/context/progress-updates/src/index.ts:15-20`），没有事件、工具或持久化。
- **把 `workspaceFiles` 当文件权限门**：只读、单文件读不受 workspace containment、无 clearance/taint（`vendor/dsh/packages/api/workspace-files/README.md:12`、`:43`）。
- **把 `fs-sandbox` 当 IFC**：它只按会话 sandbox mode 约束写（`vendor/dsh/packages/fs/fs-sandbox/README.md:12`、`:48`），不含密级/污点/SSRF/审批；`exec-host-policy` 是 experimental 的执行主机路由，也不是安全策略（`vendor/dsh/packages/experimental/exec-host-policy/README.md:12`）。
- **把 `text-secrets` 当策略**：只识别公开格式，不识别 `password=…`（`vendor/dsh/packages/util/text-secrets/README.md:79`）；可用作检测库，不能作门。
- **把 `office-kit` 当核验器或 sealed 依赖**：它依赖 LibreOffice/Poppler 与 subprocess（`vendor/dsh/packages/document/office-kit/README.md:12`、`:43`），做渲染/转换/重算，不核验声明数字/引用；sealed 档无 Shell 姿态下更不宜依赖。
- **把 `workspace-changes` 当交付回执**：摘要/对比只在 Host 存活，重启后无卡片（`vendor/dsh/packages/deliverables/workspace-changes/README.md:12`、`:48`）；本仓回执还带正文/引用源指纹与 `receiptStale`。
- **用 `plugin-manager` 做成长提案**：它管理 bundle/row，安装的 Host 代码在进程内执行，每个动作需 `danger-full-access`/审批（`vendor/dsh/packages/boot/plugin-manager/README.md:31`）；本仓成长是技能/规则/知识提案，不是装插件。推荐链本仓已关（`docs/contracts/product.md:90-95`）。
- **默认启用 `ui-session-panel`/`ui-agent-team`**：本仓为安静客厅已关闭（`packages/dsh-smart-assistant/patches/executive-shell.patch.yml:75-83`），且 `ui-session-panel` 是会话活动面板，不是事项看板；重新打开是产品转向，不是升级顺手项。
- **无保护地拿 `MarkdownText` 替 Reader**：它会按绝对 HTTP(S) 加载图片（`vendor/dsh/packages/client/ui-primitives/src/client/markdown/render.tsx:98-115`），且原始 HTML 默认按字面渲染（`vendor/dsh/packages/client/ui-primitives/src/client/markdown/render.tsx:364-367`）；citation 行号/`data-*` 断言也要重验。
- **把 `auxiliary-model` 默认 `automatic` 用于记忆整理**：共享默认会优先 DeepSeek Flash（`vendor/dsh/packages/llm/auxiliary-model/README.md:12`），与本仓默认不外送记忆/不改变主路由计费冲突；必须显式 primary 并验证。
- **拿 `SettingsForm` 改本仓自有配置**：原生表单绑定 DSH settings scope（`vendor/dsh/packages/client/ui-primitives/README.md:80-81`），本仓是 `cabinet.yaml`/`routines.json` 的自有乐观锁与审计语义；不要直接套。

## 六、拿不准与未验证

- 本稿是静态审计，没有启动 0.4 运行态；所有「可减薄」的收益都是源码层判断，实际 UI 行为/性能需运行验证（推断）。
- `MarkdownText` 的 `fileMentions`/`openFile` 是否覆盖本仓全部 citation 形态（`file.md:L3`、`#L3-L5`、带中文/括号/百分号转义的路径）尚未跑 fixture；远程图片是否能在不预处理的情况下关闭也未找到开关。
- 原生 `schedule.submit` 与例行归因/`lastStatus`/会话映射的兼容性、以及它是否会与原生 schedule 目录形成双入口，需要运行验证（推断）。
- `auxiliary-model` 槽在 D1=`primary` 下的默认路由、设置页隐藏规则与「不外送记忆」的保证需要运行验证；本稿只确认 API 存在与默认策略。
- Workspace v3 的「原生 Edit workspace 改主目录后本仓新建同名 Workspace」来自迁移 Note 的已记录限制（`notes/implemented/architecture/2027-01-01-dsh-040-migration-and-boundaries.md:34`），本稿未在当前运行态复现；持久化 Workspace id 的迁移成本未评估。
- `session-search-sqlite` 若未来重新启用，trigram/CJK bigram 在知识库场景（非会话日志）的可比性未验证；本稿不建议用它替代知识检索。
