# 数据布局、名册与轮转契约（V2）

## 一、双目录物理布局（Q3）

### 1. 数据根 `<cabinetHome>`（默认 `<dshHome>/cabinet/`，可由 `cabinet-host.dataDir` 覆盖）
- **配置与策略**：
  - `cabinet.yaml`：声明式幕僚名册（含 `revision` 乐观并发锁、`activePack` 与严格字段白名单）；若存在 `advisors/<id>/seat.yaml` 则叠加单席正本，严拒符号链接逃逸与隐式提权。
  - `pack.yaml`、`tool-policies.yaml`、`.pack-lock.json`：蓝图拓扑（`hub-and-spoke` / `groups` / `autoConnectNewSeatsToPrimary`）、本地 `ToolPolicy` 规则（禁用非 `deny` 宽通配符）与 `sha256` 溯源锁（防覆盖、防已删席位复生；已锁 `packId` 与新 `activePack` 不一致时不覆写锁也不二次播种，仅告警；`activePack` 支持未加作用域 npm 伴生包名）。
- **记忆、承诺与整理**：
  - `USER.md`：高管画像、时区与偏好（注入预算 `2,500` 字符）。
  - `shared/MEMORY.md`：跨席共识（硬限 `200` 行 / `25 KB`，覆盖 `write` 与 `edit`；注入预算 `3,000` 字符）。
  - `shared/commitments.md`：显式承诺账本（带原话与来源锚点）。
  - `shared/conflicts.json`：记忆矛盾冻结队列（待人二选一）。
  - `shared/memory-proposals.json`：来源分轨记忆提案与多步独立确认/撤回记录（长期来源载体，不受回执 TTL 影响）；含 `origin`（`user-explicit` 仅逐字原话，引申/归纳为 `model-synthesis` / `reflection`）、`sourceKind`、`attention`（`decision | optional`）、行级逆补丁与 `sourceQuote`/`synthesis`/`scope`/`confidence`/`reviewTrigger`。
  - `shared/dream/`：DREAM 后台整理持久目录（`state.json`、`runs/`、`staging/`、`applies/`、`snapshots/`、`suppressions.json`、`journal.jsonl`），承接首槽补偿与闲置节流、8 断点崩溃恢复、注入预算 `75%` 门限计量与行级回退；模型侧全树禁读禁写。
- **能力成长与溯源账本**：
  - `shared/growth-proposals.json` & `shared/growth-telemetry.json`：指令层（`skill`/避坑补丁/`rule`/`prune`）与资料入库（`knowledge`）待审提案及权威遥测账本（不写入会话插件事件）。提案状态机合法动作集三端单一共享：`pending` 可 `confirm`/`dismiss`，`applied` 仅 `revert`（`knowledge` 不可撤回），终态无动作，未知 kind 仅 `dismiss`，非法迁移返回 HTTP `409`。定制技能更新保留 `title`/`tiers`/`seats` 元数据；规则应用/撤回守 `200` 行 / `25 KB`；非主入口模型直调 `ingest_knowledge` 传 `scope: 'shared'` 返回 HTTP `403`。
  - `shared/session-taint.json`、`shared/verification-receipts.json`、`shared/deliverable-provenance.json`：位于 `<deskDir>` 之外并受 `shared/*.json` 写保护。分别存会话污点、宿主已验证回执（唯一可授 `host-recomputed` 的信任源，逐文件签发并向后兼容旧 `relDir` 键；普通键为 `<relDir>::<fileName>`，含 `:` 的路径或已被 legacy 行占用的键用 NUL 前缀的 `receipt-v2:<JSON tuple>` 避免 `::` 碰撞；持久化 `sourceFingerprints`，正文哈希或引用源变动即失效为 `receiptStale`）、与核验绿标解耦的交付物归属协作台账（记录 1v1/分话题/子代理/核验者及关联 `matterIds`/`sourceSessionIds`）；交付列表缓存随回执、归属、快照与席位版本变化实时失效。
  - `shared/inbox-seen.json`：收件箱已分诊/忽略指纹账本（`SafeBoundaryFs`，LRU `500`，内容哈希指纹），供 `DeskInboxWatcher` 在重启、HMR 与工作台搬家后继续压制已处理文件，同时让未处理文件重新上浮。
- **知识与机密资料**：
  - `shared/confidential/`：仅高密级席位可读。
  - `shared/knowledge/`：跨席只读知识集合（`index.yaml` 声明 `classification`/`trust`，经 `kb_search` 检索）。`scope: mount` 宿主目录须在校验期与解析期双过边界检查（禁文件系统根、`userHome` 及其祖先、`<dshHome>` 与 `sessions/`、`dataDir` 与 `shared/confidential/`、凭据段、OS 根与软链根），蓝图包禁止声明 mount；软链 `advisors/<id>/topics/` 不参与索引。
  - **入库规则**：统一经集合根或 `collections[]` 解析（多集合无根返回 `400` 列候选）；`classification` 在集合/条目层单调上升，可信度按文档登记 `untrustedFiles: [<相对路径>]`（不因单篇外源文档改写集合级 `trust`）；文件名由来源登记 `fileSources` 决定（同内容复用、同源更新替代、异源加 `<stem>-<slug>` 不覆盖），被替旧文档移入 `.archive/` 自动排除出索引。
- **事务队列与审计**：
  - `dispatches.json`：异步跨席委派队列（重启时未完在途单标 `interrupted`）；交付目录仅由该派单自身子会话的成功 `write`/`edit`/`present`/`verify_deliverable` 工具事件落定（不从回复散文正则抠）；下发有界全量记录，过滤早于事项创建日的历史误贴路径。
  - `shared/matters.json`：独立专事台账。`status` 六档 `active → waiting_approval → pending_confirm → turned → delivered → archived`；仅交付文件存在且自述已定稿/已交付/已关档时落 `delivered`（显式草稿落 `pending_confirm`，仅存待决项或原生提问才进「等你拍板」；空闲 `turned` 不入「办理中」）。`pendingItems[]` 以标签稳定哈希保持唯一 `id`（重读活交付物时剔除已删/重复/已拍板/说明行）；`deliverableDirs[]` 仅收 desk 内真实归属本事的目录。记录创建时 `deskDir`、`specialistChildren` 与持久化的 `specialistChildSignatures`（DSH 0.3.0 原生冷恢复续聊的可信签名）；搬家后重开命中 `deskDir` 失配时透明迁到新 desk 的上活会话，旧 `sessionId` 记入 `previousSessionIds` 留痕（通用全文检索仍可命中其正文，但不作为当前事项 `sessionId`；F1=A）。
  - `shared/routines.json`：常规流程声明，另记 `sourceSessionId`、`sourceQuote` 与结构化 `lastTrigger`；`desk-inbox` 例程在 `inbox/` 为空时不唤醒专席。
  - `shared/routine-sessions.json`：每席例行执行会话账本（seatId → sessionId）。例行（desk-inbox / manual / schedule）写入该会话，不占 `seat.currentSessionId` 的 1v1 根会话；该会话归档/失效或工作台搬家时旧例行会话归档，下一次例行执行重建并覆盖映射。
  - `skills/`：用户自定义扩展技能目录（升级永不覆盖）。
  - `advisors/<seatId>/`：含 `seat.yaml`、`SOUL.md`、`MEMORY.md`、`pending-drafts.md`（外源巩固隔离草稿）、`topics/`（以 `${seat.id}-topics` 命名并在 **SQLite Schema v5** 索引按 `(collection_id, root_path)` 与 `abs_path` 隔离）、`skills/`、`knowledge/`。
  - `audit/ifc-approvals.jsonl`：跨密级审批审计流水（`allowed-clean-query`、`asked`、`allowed-once`、`denied`、`frozen`）。

### 2. 干净工作台 `<deskDir>`（默认 `<cabinetHome>/desk/`，无工程 `AGENTS.md`）
- `.cabinet-desk`（指令边界标记，阻断向上爬搜仓库 `AGENTS.md`）、`README.md`、`deliverables/<YYYY-MM-DD>-<slug>/`、`inbox/`（`500ms` 防抖 + `300ms` 两段采样确认 `(size, mtimeMs)` 稳定后才产出 `new`；`rawName === null` 防抖补扫、`fs.watch` 错误指数退避重绑、搬家迁移文件并重绑）。
- 交付包内自带的 `verification.json` 永远是 `seat-declared`（F4=A 单一信任源），仅用于行展示与作者元信息；只有宿主 `verify_deliverable` 通过全部门禁并签发的 `shared/verification-receipts.json` 回执才可授 `host-recomputed`。核验脚本仅校验存在性，宿主永不执行。

## 二、声明式席位、主入口与安全克隆（Q2 / V3）

- **席位字段**：`id`、`displayName`、`roleSummary`、`routing`（`whenToConsult` / `cannotHandle` / `typicalOutputs`）、`preset`（`cabinet-general` / `cabinet-external` / `cabinet-sealed`）、`clearance`（`internal` / `confidential`）、`primary`（最多 `1` 席且须为 `cabinet-general`）、`canDispatch`、`canConsult`、`capabilities`（`tools` / `skills` / `modelProfile`）、`knowledge`、`authorizedDirs`、`skills`、`starters`、`currentSessionId`；完整校验见 [`schema/seat.schema.json`](../../packages/dsh-smart-assistant/schema/seat.schema.json)。
- **主入口解析**：优先显式 `primary: true`，兼容旧 `cabinet.yaml` 回退首个启用 `canDispatch: true`（再回退首个启用席位）；默认仅主入口席置顶，其余专席懒创建。
- **安全克隆与预设锁定**：克隆仅复制 `SOUL.md`、`preset`、`skills`、`roleSummary` 与建议节律，强制剥离 `primary`、`canDispatch`、`canConsult`、`currentSessionId`、私有 `MEMORY.md`/`topics/`、`authorizedDirs`、凭据与活跃日程；导入自动连接主席时保留内嵌 `routines`；切换隔离档位时自动按目标天花板裁剪不兼容能力；已绑定活跃席位、专事、分话题及子代理禁止经顶栏选择器越权跨档切换（仅放行 `ephemeral` 会话与同预设同步）。
- **幂等蓝图防复生**：首次缺席从 `packs/executive-cabinet/`（或 `activePack`）播种并写入 `.pack-lock.json`；升级不覆盖已有文件，已删席位重启不复生。

## 三、6 步幂等会话轮转与换目录协议

用于「开启新篇章」或更换 `<deskDir>`（搬家前校验 `matters.json` 含冷态在内无未归档在办专事、在途派单与活跃主题会话，否则拒绝搬家；搬家期间持 `manifest:all` → `matters:all`，并发 `ensureSeatSession` 被拒绝；归档事项搬家后重开按上文 F1=A 透明迁新）：
1. 在目标 `<deskDir>` 创建工作区与新会话并命名为 `seat.displayName`；
2. 置顶新会话；
3. 读取旧会话活跃日程（camelCase → snake_case，透传非空 `title`，临界过期一次性提醒夹逼至 `now + 5s`）并重建到新会话（此时保留旧日程）；
4. 乐观锁 + 原子写更新 `cabinet.yaml`（并发冲突自动重试；失败则回滚新日程与孤儿会话，不删旧日程）；
5. 提交成功后逐条删除旧会话日程；
6. 归档旧会话（历史全文仍留存于 `session-query-sqlite`）。

## 四、卸载、升级与历史会话数据契约

- **包升级**：仅更新依赖与插件包，永不覆盖 `<cabinetHome>/` 与 `<deskDir>/`（幂等种子只补缺）。
- **卸载**：移除插件组合行后完整保留 `<cabinetHome>/`；彻底清除须人工显式删除。
- **历史会话可重开性**：自定义消息源（`系统通知`、`cabinet-consult`、`派单回传`）经 v4 `MessageSourceMap` `& ContextFormed` 注册，卸载后旧会话仍可安全打开；`kind` 取主人可读中文并由单一常量出口维护，历史旧值（`cabinet-memory-notice`、`cabinet-dispatch-result`）按未知 kind 原样显示。

## 五、关键决策（唯一正本在 `notes/`）

- **知识层信任粒度与入库接缝正本**：[知识层的信任粒度与入库接缝](../../notes/implemented/architecture/2026-12-14-knowledge-collection-trust-and-ingest-seams.md)
- **数据结构与拓扑正本**：[桌面记忆体验重构与 DREAM 可恢复跨会话整理](../../notes/implemented/feature/2026-12-15-memory-experience-and-dream-consolidation.md) · [幕僚显性蓝图包、DSH 原生能力裁剪与一等知识库架构](../../notes/implemented/architecture/2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md) · [幕僚能力增长与「对话即养成」（A+ 极薄双轨 · DSH-Native）](../../notes/implemented/feature/2026-12-06-conversational-capability-growth.md) · [结构化委派轨与声明式 Routines](../../notes/implemented/feature/2026-11-29-grokbot-ux-and-native-routines.md) · [多事项 `matters.json` 与隔离子代理预绑定](../../notes/implemented/feature/2026-11-29-matter-threads-and-native-subagents.md)
