# 数据布局、名册与轮转契约（V2）

## 一、双目录物理布局（Q3）

- **数据根 `<cabinetHome>`**（默认 `<dshHome>/cabinet/`，可通过 `cabinet-host.dataDir` 覆盖）：
  - `cabinet.yaml`：声明式幕僚名册（含 `revision` 乐观并发锁、`activePack` 与严格字段白名单）；若同时存在 `advisors/<id>/seat.yaml` 则叠加单席声明正本（`loadEffectiveCabinetManifest` / `writeSeatYaml` / `<dshHome>/packs/<id>` 经 `SafeBoundaryFs` 与 `lstat` 严拒符号链接逃逸，拒绝隐式提权）；
  - `pack.yaml`、`tool-policies.yaml` 与 `.pack-lock.json`：蓝图包组织拓扑（`hub-and-spoke` / `groups` / `autoConnectNewSeatsToPrimary`）、Sentinel `ToolPolicy` 本地规则（禁用非 `deny` 宽通配符，纳入 `cabinet:validate` 及 dev 实例复用 mtime 检查）与文件 `sha256` 溯源锁（防覆盖、防已删席位复生；当已有目录锁定的 `packId` 与新 `activePack` 不一致时绝不覆写 `.pack-lock.json` 也不二次播种，仅发 explicit warning；`activePack` 同时支持未加作用域的 npm 伴生包名解析）；
  - `USER.md`：高管画像、时区与偏好；
  - `shared/MEMORY.md`：跨席位共识（硬限 200 行 / 25 KB，同时覆盖 `write` 与 `edit`）；
  - `shared/commitments.md`：显式承诺账本（带原话与来源锚点）；
  - `shared/conflicts.json`：记忆矛盾冻结队列（待人二选一）；
  - `shared/memory-proposals.json`：V3 来源分轨记忆提案与多步独立确认/撤回记录。每条记录携带 `origin`（`user-explicit` 仅用于主人逐字原话；主理人引申与后台归纳分别为 `model-synthesis` / `reflection`）、`sourceKind` / `editedAt`、`attention`（`'decision' | 'optional'`，供 DREAM 双桶调度）及 `linePatch` 行级逆补丁（支持「最近变化」多步独立撤销），以及 `sourceQuote` / `synthesis` / `scope` / `confidence` / `reviewTrigger` 溯源字段；该文件是来源的**长期**载体，面板的「为什么记这个」不受回执 TTL 影响；
  - `shared/dream/`：DREAM 跨会话后台整理持久目录（`state.json`、`runs/`、`staging/`、`applies/`、`snapshots/`、`suppressions.json`、`journal.jsonl`）；承载启动首槽补偿与闲置节流状态机、8 断点崩溃恢复记录、注入预算（`USER.md` `2,500` / `shared/MEMORY.md` `3,000` 字符 75% 门限）计量及行级回退补丁；经 `guard.ts` 对模型侧全树禁读禁写；
  - `shared/growth-proposals.json` & `shared/growth-telemetry.json`：V6 指令层（`skill` / 避坑补丁 / `rule` / `prune`）与资料入库（`knowledge`）待审提案及宿主权威遥测账本（记录标准 `skill`/`kb_search` 工具真实命中、负反馈与离线标杆案例，绝不写入 `ignorable: true` 会话插件事件）。提案状态机强制单调约束，且**合法动作集由纯核 `allowedGrowthActions(status, kind)` 单一给出**（三端同读：服务端 `resolveProposal` 的门、记忆面板的按钮、以及派生测试）：`pending` 可 `confirm`（`skill`/`knowledge`/`prune`/`rule`）与 `dismiss`；`applied` 仅 `revert`（`knowledge` 已入资料库，不可撤回）；终态无动作；未知 kind 只能 `dismiss`；非法迁移返回 HTTP 409；更新定制技能时通过 YAML 合并保留 `title`/`tiers`/`seats` 等扩展元数据，规则提案应用与撤回统一委托 `applyMemoryBullet` / `revertMemoryBullet` 维护 200 行 / 25 KB 上限与精确单行撤回；HTTP 控制面 `ingest-deliverable` / `ingest-inbox` 携带 `principalInitiated: true`，非主入口模型直调 `ingest_knowledge` 传 `scope: 'shared'` 显式返回 HTTP 403；
  - `shared/session-taint.json`、`shared/verification-receipts.json` & `shared/deliverable-provenance.json`：Lite-IFC 会话污点持久化侧文件、宿主复算验证收据与交付物归属协作台账（物理位于 `<deskDir>` 之外，受 `guard.ts` `shared/*.json` 围栏写保护，阻断席位伪造或改后残留绿标；`deliverable-provenance.json` 独立记录 1v1 / 分话题 / 子代理 / 核验者与关联 `matterIds` / `sourceSessionIds`，与 SHA-256 核验绿标彻底解耦，避免定性报告、核验后修改、多席共办与派单超出 50 条淘汰后丢失归属；`deliverable-routes.ts` 列表缓存随回执签名、归属签名、回退快照及席位版本变化实时失效）；
  - `shared/confidential/`：仅高密级席位可读的机密资料区；
  - `shared/knowledge/`：跨席位共享只读知识集合目录（按 `index.yaml` 声明 `classification` / `trust`，可由 `kb_search` 检索；座席 `knowledge: [{ scope: mount }]` 的宿主目录根须过 `assertAllowedExternalRoot`（拒绝文件系统根、`userHome` 及其祖先、`<dshHome>` 与 `sessions/`、`dataDir` 与 `shared/confidential/`、凭据段、`/etc` 等操作系统根、符号链接根），校验期与解析期双重执行，且**蓝图 `pack.yaml` 不得声明 mount**（只有主人自己的 `cabinet.yaml` 能声明挂载）；`advisors/<id>/topics/` 为符号链接时该席不解析该集合；入库统一经 `resolveKnowledgeIngestTarget`（集合根 / `collections[]` 条目 / 多集合无根条目时 400 列候选）与 `deriveIngestTrust`（会话污点 + **作者档位**，单调只升）解析目的地与可信度；`classification` 在集合/条目层单调上升，**可信度按文档登记**：`index.yaml` 的 `untrustedFiles: [<相对路径>]` 记录单独不可信的文档，集合级 `trust` 不再因单篇外源文档被改写，消费侧一律经 `fileTrustForCollection` 判定；落盘文件名由来源决定（`fileSources: { '<相对路径>': '<来源 slug>' }` 登记表）：同名同内容幂等复用、同来源同名的更新版替代旧版、不同来源同名加 `<stem>-<slug>` 限定名，绝不覆盖；被替代的旧文档归档至点开头目录 `.archive/`，自动排除在索引之外）；
  - `dispatches.json`：V3 异步跨席委派持久化队列（进程重启时自动将未完在途单标为 `interrupted`；`deliverableDir` 只在该派单自身的 `childSessionId` / `toSessionId` 上由 `write` / `edit`（`tool/call` 暂存并经非错误 `tool/result` 落盘确认）、`present` / `verify_deliverable` 工具事件与 `deliverables/presented` 落定，绝不从回复散文正则抠，`steps[]` 记录执行期真实里程碑；`/api/cabinet.state` 全量下发有界记录，不截断最后 10 条，消费侧对历史误贴且早于所属事项创建日的路径自动过滤）；
  - `shared/matters.json`：独立专事台账。`status` 六档 `active → waiting_approval → pending_confirm → turned → delivered → archived`：**`delivered` 只在交付文件存在且文件自述已定稿/已交付/已关档作废时成立**（文件显式 `draft`/`for review` 一律落 `pending_confirm`，`deliverableState` 记录该判定，此时仅在存在待决项或原生提问时才进入「等你拍板」提醒；空闲 `turned` 不入「办理中」）；`pendingItems[]` 保存结构化待拍板/待回填项（`id` 按标签稳定哈希、`label` 保留完整决策文本、`source` 记录来源），在未重读交付物时按标签并集保留未答兄弟项，重读活交付物时按最新文件收敛并剔除已删除/截断重复/已关档/已拍板/元信息与说明行，保证 `id` 唯一；`deliverableDirs[]` 只收 desk 内真实存在且归属本事项的交付目录（派单产出归属优先于被动引用，通配符、明显早于专事创建日的历史目录及已归属他事的目录一律剔除）；
  - `shared/routines.json`：常规流程声明。除触发方式与上次结果外，记录 `sourceSessionId` / `sourceQuote`（这条例程出自哪次对话哪句话）与 `lastTrigger`（`{kind, reason, at, files?}`，结构化触发原因）；`desk-inbox` 类例程在 `inbox/` 为空时不唤醒专席，只落「手动试跑（收件箱当前为空）」；
  - `skills/`：用户本地自定义扩展技能目录（按需建立，包升级永不覆盖）；
  - `advisors/<seatId>/{seat.yaml, SOUL.md, MEMORY.md, pending-drafts.md, topics/, skills/, knowledge/}`：各席自包含目录（含外源不可信会话巩固降级产生的隔离草稿 `pending-drafts.md`、席位私有技能 `skills/` 与专属只读知识集合 `knowledge/`；各席 `topics/` 以 `${seat.id}-topics` 命名并在 SQLite Schema v5 索引按 `(collection_id, root_path)` 及 `abs_path` 隔离）；
  - `audit/ifc-approvals.jsonl`：跨密级审批审计流水（含 `allowed-clean-query`、`asked`、`allowed-once`、`denied`、`frozen`）。
- **干净工作台 `<deskDir>`**（默认 `<cabinetHome>/desk/`，无工程 `AGENTS.md`，可通过配置或面板随时更换）：
  - `.cabinet-desk`（工作台指令边界标记，阻断向上爬搜仓库 `AGENTS.md`）、`README.md`、`deliverables/<YYYY-MM-DD>-<slug>/`、`inbox/`（由 `DeskInboxWatcher` 实时监听 500ms 防抖，搬家迁移文件并重绑句柄）。
  - 交付包内可自带 `verification.json`（席位自写的核验记录）与核验脚本：前者只是**自报材料**，宿主用 `crossCheckDeclaredNumbers` 逐条回溯正文后才给 `host-recomputed`，否则降级 `seat-declared`；后者只校验存在性，宿主从不执行席位提供的脚本。

## 二、声明式席位、主入口与安全克隆（Q2 / V3）

- 每个席位由声明字段驱动：`id`、`displayName`、`roleSummary`、`routing`（`{ whenToConsult, cannotHandle, typicalOutputs }`）、`preset`（`cabinet-general` / `cabinet-external` / `cabinet-sealed`）、`clearance`（`internal` / `confidential`）、`primary`（可选布尔，最多 1 席且须为 `cabinet-general`）、`canDispatch`、`canConsult`、`capabilities`（`tools` / `skills` / `modelProfile`）、`knowledge`、`authorizedDirs`（支持 `classification` / `trust`）、`skills`、`starters`（可选引导卡覆盖）、`currentSessionId`；完整字段与校验以 [`schema/seat.schema.json`](../../packages/dsh-smart-assistant/schema/seat.schema.json) 为准。
- **主入口解析与 V2 兼容**：`resolvePrimarySeat(manifest)` 优先取显式 `primary: true` 席位；对无 `primary` 字段的 V2 旧 `cabinet.yaml` 自动回退首个启用的 `canDispatch: true` 席位（再回退首个启用席位）。默认仅 `primary` 席置顶，其余专席按需懒创建不霸占左栏置顶位。
- **安全克隆、导入与原生选择器锁定红线**：克隆席位只复制 `SOUL.md`、`preset`、`skills`、`roleSummary` 与建议节律，**强制剥离** `primary`、`canDispatch`、`canConsult`、`currentSessionId`、私有 `MEMORY.md`/`topics/`、`authorizedDirs`、凭据与活跃日程；`importSeat` 自动连接主席时经 `writeSeatYaml` 保留主席内嵌 `routines`；席位编辑器切换隔离档位时自动按目标档位物理天花板裁剪不兼容 `capabilities.tools`（如 `calc`、`sessionRecall` 及非目标档位专属 `disableNativeTools`）；已绑定活跃席位、专事、`primary-topic` 会话及宿主绑定的专席子代理通过 `cabinet-roster` 守卫阻断顶栏原生 `agentPresets.select` 越权跨档切换（仅放行 `ephemeral` 临时会话及同预设同步，保留原型反射签名并随 HMR 完整还原）。
- **幂等蓝图与防复生安全**：首次缺席时从 `packs/executive-cabinet/`（可由 `cabinet-host.activePack` 选择）编出起步结构并写入 `.pack-lock.json`，**包升级永不覆盖已有用户文件，用户删除的示范席位重启永不复生**。

## 三、6 步幂等会话轮转与换目录协议

用于「开启新篇章」或更换 `<deskDir>` 时无损迁移活跃根会话与定时日程（工作台搬家前同步协调并校验 `matters.json` 全部未归档在办专事，包括进程重启后尚未加载进内存的冷态活跃专事，存在未归档专事时拒绝搬家）：
1. `workspaceRegistry.create(targetDeskDir)` 获取 `workspaceId` → `sessionController.create({ workspaceId, agentPreset })` → 立即 `sessionController.rename({ sessionId: newId, title: seat.displayName })`；
2. `workspaceRegistry.pinSession(newId)` 置顶；
3. `ctx.schedule.list({ sessionId: oldId })` 读取活跃日程，camelCase → snake_case 转换（透传非空 `title`，临界过期一次性提醒夹逼至 `now + 5s`）并重建到 `newId`（此时保留旧会话日程不动）；
4. 基于最新清单乐观锁 + 原子写更新 `cabinet.yaml`（遇无关并发 revision 递增自动重试；若最终失败则回滚新会话日程与孤儿会话，绝不误删旧会话日程）；
5. 清单提交成功后逐条 `ctx.schedule.delete({ sessionId: oldId, id })` 清空旧会话日程；
6. `workspaceRegistry.archiveSession(oldId)` 归档旧会话（历史全文仍留存于 `session-query-sqlite`）。

## 四、卸载、升级与历史会话数据契约

- **包升级与安装**：安装或升级 tarball 仅写入依赖与插件包，**永不触碰或覆盖已有 `<cabinetHome>/` 与 `<deskDir>/`**（幂等种子只补缺失文件）。
- **卸载与清理**：`dsh plugin --profile <name> remove dsh-smart-assistant` 只卸载插件组合行，完整保留 `<cabinetHome>/`；若确认彻底清除幕僚档案与工作台，需人工显式删除 `<cabinetHome>/`（默认 `<DSH_HOME>/cabinet/`）。
- **历史会话可重开性**：所有由 `cabinet-host` 注入的自定义消息源（`系统通知`、`cabinet-consult`、`派单回传`）均通过 v4 `MessageSourceMap` 交叉 `& ContextFormed` 注册，卸载本包后旧会话在 DSH 原生会话列表中仍可安全打开与阅读。`kind` 值同时是 Web 端上下文行的生产者标签（原生 `ui-chat` 对未知 kind 按原样渲染），故取主人可读中文，由 `src/core` 的 `roster/sources.ts` 常量统一出口（改值必须全消费点引用常量，严禁重写字面量）；历史日志中的旧值（`cabinet-memory-notice`、`cabinet-dispatch-result`）按未知 kind 原样显示，不受影响。

## 五、关键决策（唯一正本在 `notes/`）

- **知识层信任粒度与入库接缝正本**：[知识层的信任粒度与入库接缝](../../notes/implemented/architecture/2026-12-14-knowledge-collection-trust-and-ingest-seams.md)
- **数据结构与拓扑正本**：[桌面记忆体验重构与 DREAM 可恢复跨会话整理](../../notes/implemented/feature/2026-12-15-memory-experience-and-dream-consolidation.md) · [幕僚显性蓝图包、DSH 原生能力裁剪与一等知识库架构](../../notes/implemented/architecture/2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md) · [幕僚能力增长与「对话即养成」（A+ 极薄双轨 · DSH-Native）](../../notes/implemented/feature/2026-12-06-conversational-capability-growth.md) · [结构化委派轨与声明式 Routines](../../notes/implemented/feature/2026-11-29-grokbot-ux-and-native-routines.md) · [多事项 `matters.json` 与隔离子代理预绑定](../../notes/implemented/feature/2026-11-29-matter-threads-and-native-subagents.md)
