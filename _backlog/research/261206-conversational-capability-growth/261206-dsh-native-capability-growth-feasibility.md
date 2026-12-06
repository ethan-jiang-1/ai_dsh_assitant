---
topic: 幕僚能力增长（记忆、知识、技能、规矩）的「对话即养成」机制与 DSH 原生可行性评估
intent: 对标业界一手范式，实查 vendor/dsh 原生原语与本仓代码/安全/门禁边界，回答「A. 对话即养成」是否可行、硬瓶颈在哪里、以及「A 为主干 + 极薄 B 工作台兜底」的最优 DSH-Native 工程方案
---

# 幕僚能力增长与「对话即养成」可行性研究（DSH-Native 实证版）

> 调研日期：2026-12-06（经二阶源码交叉评审修订，逐条核销 P0/P1/P2 契约偏差）
> 证据来源：① `vendor/dsh/packages/` 实码查证（`skill/`、`attachment/`、`deliverables/`、`feedback/`、`core/`、`compaction/`、`client/`、`interaction/`、`mcp/`）；② 本仓 `packages/cabinet-core/`、`packages/dsh-smart-assistant/` 与 `checks/gates/` 实码与精确计数；③ 外部一手设计范式（Anthropic Agent Skills、`Letta/MemGPT` Sleep-Time Compute、Cursor Rules & Memories、ChatGPT Memory/Projects 体验陷阱、Hermes/ExpeL 技能蒸馏与投毒防护、PageIndex + SQLite FTS5 无向量分层检索）。

---

## 一、核心结论（Executive Verdict）

| 路线 | 可行性判定 | 一句话理由 |
|---|---|---|
| **纯 A（100% 隐式对话、零审阅/零兜底面板）** | **不可行（高风险 + 体验黑盒）** | 存在 5 条硬天花板：① 技能/`SOUL.md` 属指令层，静默写入会制造持久化间接提示注入与能力漂移；② DSH 原生 `user-approval`/`user-questions` 均不支持编辑预览且会劫持输入框；③ `ambient-dock` 单行 32 字芯片装不下多步打法全文与 diff；④ 知识库投喂后缺乏「即时试搜自证」与按席管理；⑤ 记忆腐化与过时清理靠纯对话效率极低。 |
| **重 B（另建独立重型「能力 IDE / 后台 CMS」）** | **越界（违背产品定位与 Gate 7b 预算）** | 既背离高管「不进配置页、自然带人」的初心，也直接撞穿 Gate 7b 门禁（当前客户端 TS 已占 **304,428 / 340,000** 非空白字符，余量仅 **35,572 字符**；CSS `!important` 已达 **20/20** 封顶）。 |
| **推荐方案：A+ 极薄双轨（85% 对话流自然养成 + 15% 极薄资产抽屉兜底，100% 跑在 DSH 原生原语上）** | **高度可行（推荐定案）** | **底层 DSH 原生原语天然契合「对话即养成」**（`dsh-skill` `agent/pre-step` 热更新不破 Prompt Cache、`AttachmentStore` 原生接管拖入文件、`deliverables.file.actions` 事件坐标反查一键反哺、`conversation.chat.turnTail` + `useChat` 投影不折叠卡片与工具级确定性溯源、`compaction/summary` + `ownEvents()` 实现事件驱动睡眠蒸馏）。只需先修 4 处已立卡底座缺陷（`BUG-441`–`BUG-444`），复用现有「记忆与成果」面板保留全部既有页签并做极薄增量（先与 `cabinet-panel.ts` 技能配置去重腾出 8–10k 字符，0 新增 `!important`），即可交付「老板说话就养大、随时看得见/验得出/撤得回」的极致体验。 |

---

## 二、业界一手范式与反面教训（必须吸纳的 5 条铁律）

1. **Anthropic Agent Skills（`SKILL.md` 渐进披露）**：
   - 三层按需加载：L1 仅暴露极短 `name` + `description`（决定触发率的核心）；L2 命中后读 `SKILL.md` 正文；L3 按需读 `references/` / `scripts/`。
   - 启示：**打法（Skill）的成败 70% 在 `description` 触发条件**（特别注意：DSH `tool-skill` 根本不向模型发布 `whenToUse`，详见 §3.1），而非堆砌万字长文；且对受限席位（无自由读盘权限），用户养成的 Skill 应默认单文件自包含。
2. **Letta / MemGPT（双速分工：Active Test-Time vs Sleep-Time Compute）**：
   - 对话中只做轻快战术记录（不拖慢响应）；空闲期 / 压缩期 / 归档期由后台反思线程对长对话做跨回合蒸馏、去重、合并与冲突冻结，对抗「记忆腐化（Memory Rot）」。
   - 启示：我们的 45s 空闲整理 + 6 步轮转前整理已有雏形，可借助 DSH `compaction/summary` 与事项归档事件扩展为**真正的「经验→记忆/打法/规矩」多目标睡眠蒸馏**。
3. **Cursor（Rules vs Memories 分层与晋升通道）**：
   - 把确定性边界（Rules，长期受控）与日常纠偏习得（Memories，低摩擦捕获）物理分开；在用户纠偏后生成**待审草案（Proposed Draft）**而非静默改系统提示词，并提供「个人经验 → 团队/长期规矩」的显式晋升路径。
4. **ChatGPT Memory / Projects 的三大体验反面教材（必须规避）**：
   - **「口头答应幻觉（Acknowledgment Illusion）」**：模型嘴上说「好的我永久记住了」，底层实际未落盘，下次照错不误，信任瞬间崩塌 → **本仓铁律：凡承诺记住/学成，必须走宿主托管工具并出确定性 UI 状态卡，绝不靠嘴说**。
   - **「我去哪改？（Where Do I Fix This? Maze）」**：Custom Instructions / Memory / Projects 三层分散且互相覆盖，出问题时用户找不到是谁生效了 → **本仓铁律：每轮回答带轻量溯源脚标（本次用了哪些记忆/资料/打法），点击直达对应条目纠偏或关闭**。
   - **「黑盒漂移与删不干净」**：后台静默改写画像导致旧状态回退、不可回滚 → **本仓铁律：所有落盘可溯源、可 1-click 撤销、冲突冻结二选一**。
5. **Hermes / ExpeL 技能自蒸馏的安全警钟（「沉睡后门 / Sleeper Memory」）**：
   - 一旦允许外源不可信网页、邮件、PDF 通过后台反思自动写入 `SKILL.md` 或 `MEMORY.md`，一次性间接提示注入就会升级为**跨会话持久化后门**。
   - 启示：**数据面与指令面绝对隔离 + 确定性安全闸（Lite-IFC 污点标记 + `write_approval` 强制人审 + 静态注入扫描）**，绝不能把安全寄托在模型自己「记得防注入」。
6. **PageIndex + SQLite FTS5 无向量分层检索**：
   - 在企业财报、制度、合同等严肃文档场景，传统定长切片 + 余弦相似度向量检索常把「语义像但逻辑错」的片段拼进来，且缺乏精确溯源；相反，**「文档结构目录树（L0/L1 ToC）+ SQLite FTS5/BM25 关键词初筛 + Agent 自主按章节钻取精读」** 零外置基础设施、可解释性极强、且完全契合本仓 Gate 8 零重型第三方包宪法。

---

## 三、`vendor/dsh` 原生机制逐项可行性实查（一手源码证据）

> 所有路径均经 `vendor/dsh/packages/` 实码核验；遵守铁律一，绝不修改 `vendor/dsh` 任何文件。

### 3.1 技能热生长：`dsh-skill` + `tool-skill`（**原生大红利！**）
- **实码事实**：
  - `vendor/dsh/packages/skill/skill/src/index.ts`：`SkillRegistry` 采用 `ScopedLayers<SkillLayer>`；`collect()` 按 `{ cwd, scopes, revision }` 缓存，调用 `control.invalidate()` 即推进 `revision` 清缓存并发出 `'skills/change'`。
  - `vendor/dsh/packages/skill/tool-skill/src/index.ts`：`<available_skills>` **不在 `system/message` 里**！`tool-skill` 在每个 **`agent/pre-step`** 计算 `entries` 的 SHA-256 摘要，仅当摘要变化时追加一条 `user/message`（`source: { kind: 'skill-catalog', form: 'catalog' }`）。
- **结论**：**当前正在聊的会话，批准一个新打法后，下一轮模型立刻就能看到并调用，而且零破坏 KV Prompt Cache！**
- **4 个原生硬约束（经实码逐条核验，必须在适配层严守）**：
  1. **`tool-skill` 不向模型发布 `whenToUse`，且非法 `name` 会令整席 Provider 团灭**：`vendor/dsh/packages/skill/tool-skill/src/index.ts:51-59` 的 `catalogSourceEntries` 与 `digestCatalogEntries` **只读 `[skill.name, skill.description]`**（默认截断 500 字符），完全忽略 `whenToUse`；同时 `vendor/dsh/packages/skill/skill/src/index.ts:21` 强制 `SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/`，若 `provider.list()` 返回哪怕 1 个含中文/大写/下划线的 `name`，`validateCandidate` 抛错会导致整席 `cabinet-seat-skills:<seatId>` provider 被跳过！→ **铁律**：`propose_skill` 必须把「何时触发 + 核心作用」合并写进 `description`（`<= 500` chars）；`name` 由宿主生成严格 ASCII kebab-case slug，人话中文标题存入 `metadata.title`；`parseSkillFrontmatterMeta` 校验 `SKILL_NAME` 并单条跳过非法项。
  2. `tool-skill` 的 `renderSkillContent()` 只返回 `SKILL.md` 正文 + `Base directory` 路径提示，**不自动读取 `references/`**；受限席位（如无目录读权限的 `cabinet-sealed`/`cabinet-external`）无法靠 `read` 读附加文件 → **策略**：用户对话养成的 Skill 强制单文件自包含，把关键模板/口径直接写进 `SKILL.md` 正文。
  3. `skills/change` 事件不透传浏览器，`ui-skill` 的 `/` 弹窗会陈旧直到刷新 → **好消息**：本仓原本就 `disabled: true` 隐藏了开发者向 `ui-skill`（[cordis.patch.yml](../../../packages/dsh-smart-assistant/cordis.patch.yml)），新打法靠模型自动匹配 + 面板人话卡片呈现，天然规避此限制。
  4. 本仓 [skill-provider.ts](../../../packages/dsh-smart-assistant/src/host/skill-provider.ts) 目前丢弃了 `control.invalidate` 且闭包冻结了初始 `seat`，需修复才能让 `advisors/<id>/skills/` 享受活会话热更新（见第四节，已立 `BUG-442`）。

### 3.2 对话内拖文件喂知识：`dsh-attachment` + `file-upload`（**原生可用！**）
- **实码事实**：
  - Web 端拖入任意文件（PDF/DOCX/MD/CSV），`FileUploads`（`vendor/dsh/packages/client/file-upload/src/index.ts`）即刻流式上传到 `LocalAttachmentStore`（`<dshHome>/attachments/v1/files/<sha256[0:2]>/<sha256>/<sanitized-name>`，只读 `0o400` 不可变副本）。
  - `user/message` 持久化为结构化 `FileBlock`（`{ type: 'file', attachment: { attachmentId, name, bytes } }`），宿主钩子可直接用 `ctx.attachments.fileHostPath(ref)` / `readFileStream(ref)` 读取原文。
- **4 个原生与安全硬约束**：
  1. **读围栏精确放行（严禁放开整棵附件树）**：`dsh-llm` 的 `projectFilesToText()` 把 `FileBlock` 转成 `<dshHome>/attachments/v1/files/...` 路径，在 `cabinet-external` / `internal` 席位上不在 `guard.ts:351-360` 的 `allowedExternal` 白名单内。**绝不能放开整个 `<dshHome>/attachments/` 目录**（否则可跨会话偷读其他机密会话附件），只能按当前会话 `ownEvents()` 中真实出现的 `FileBlock` `attachmentId` 精确放行对应只读文件，并由宿主托管的 `ingest_knowledge` / `read_document` 工具按 `attachmentId` 安全读取归档。
  2. **防外源附件免审投毒**：目前 `ifc-hooks.ts:471-535` 仅对公网工具与 `external-untrusted` 知识库置位 `untrustedInput`；若用户在干净会话拖入一份含隐藏注入的外部 PDF 并让主理人「记住口径」，读取附件不会置位 `untrustedInput`，会绕过 `pending` 直接落盘！**必须补齐**：凡读取未经主人定级为 `curated` 的拖入附件或 `inbox/` 新文件，一律置位 `untrustedInput`（或强制同回合记忆/技能写入走 `pending` 1-click 人审）。
  3. `vendor/dsh/packages/document/office-to-pdf` 仅调用 LibreOffice 转 PDF 做右栏预览，**不提供文本提取** → 知识索引仍依赖本仓 `cabinet-core/src/verify/document-reader.ts`（并直接复用其不截断预览窗口的 `extractDocumentLines` 导出，见 §4 缺口 3）。
  4. 桌面客户端（Electron）拖文件可能走 `@path` 文本引用而非 `FileAttachmentRef`，宿主入库工具应同时支持 `attachmentId` 与安全校验后的工作台路径。

### 3.3 批改交付反哺能力：`dsh-deliverables` + `dsh-message-feedback`（**有子槽位，但无行内批注**）
- **实码事实与硬约束**：
  - `ui-deliverables` 在每个交付卡片行暴露了原生扩展子槽位 **`deliverables.file.actions`** 与审查页 **`deliverables.review.file.actions`**，**但该槽位 `owner` 不向客户端传 `filePath`**（`vendor/dsh/packages/client/ui-deliverables/src/client/file-actions.ts:8-25` 仅传 `{ actionUrl, available, pending, onAction }`，其中 `actionUrl` 为 `api/present.open?sessionId=<sid>&seq=<seq>&index=<idx>` 或 `api/changes.open?...`，且无系统桌面环境时 `available === false`）。
  - `deliverables/presented` 与 `workspace/changes` 作为标准 `session/event` 落盘，宿主可直接监听；`dsh-message-feedback` 仅提供消息级赞/踩 + 简短备注（`feedback/message-put`）；`ReviewTab` 是只读 diff 查看器，**无文档划词批注/红线修订原语**。
- **最优解法（完全符合 A+ 且更安全）**：
  - 批改反馈走最自然的**对话追问**（用户说「这份口径不对，以后毛利一律按扣非算」→ 触发纠偏蒸馏）；
  - 改到满意定稿时，在原生 **`deliverables.file.actions`** 槽位挂极轻按钮：**「沉淀 ▾」**（`收入资料库` / `提炼成打法`，**不受 `available` 桌面打开能力门控限制**），客户端只解析 `actionUrl` 里的 `{ surface, sessionId, seq, index }` 发给 `/api/cabinet.*`，由服务端从对应 `Session` 的 `deliverables/presented` 事件反查声明路径并经 `resolveAndReadFencedDeliverableTarget` 安全读取（天然杜绝前端伪造任意路径）。

### 3.4 后台反思与压缩期蒸馏：`session/event` + `compaction/summary` + `agent.runMaintenance`（**原生闭环！**）
- **实码事实**：
  - `vendor/dsh` 无 `agent/turn-end` / `compaction/before` Cordis 钩子，但提供三个极好用的原生抓手：
    1. `ctx.on('session/event')` 监听 `'turn/end'`、`'deliverables/presented'`、`'compaction/summary'`；
    2. 收到 `'compaction/summary'` 时，被压缩折叠的原始事件全部仍可通过公有 **`session.ownEvents()`** 按 `shadowedRange` / `shadowedSeqs` 完整读回（注意：不要绑定已标 `@deprecated` 的 `session.eventAt(seq)`）→ **零篡改 `compaction-basic` 即可在每次上下文压缩时触发一次高质量经验蒸馏！**
    3. `agent/status` → `'idle'` 与 `agent.runMaintenance(task)` 可做非阻塞/独占空闲整理。

### 3.5 对话内提案与「用了啥」溯源：原生 UI 槽位精确选型（**避开 `compact` 折叠与假溯源两大坑！**）
- **实码核验**：
  - **回答底部溯源脚标（Attribution Footer）—— 直接从本轮标准工具事件派生，绝不误用 `appendPluginRecord`！**
    - 上游契约（`cordis-plugin-development/references/practices.md:21`）与本仓 [observability.ts](../../../packages/dsh-smart-assistant/src/host/observability.ts) 明文禁止把权威业务状态写入 `ignorable: true` 的 `plugin:*` 事件；且在 `turn/end` 后异步追加 `plugin:*` 事件会落在 `TurnLocation` 之外。
    - 更关键的是：**本轮调用了哪个 `skill`、命中了哪些 `kb_search` 章节，原本就已经作为标准 `tool/call` + `tool/result` 事件住在当前 Turn 内！** 客户端在原生 **`conversation.chat.turnTail`** 槽位直接通过 `useChat` 扫描本轮 `skill` 与 `kb_search` 节点（与现有 `matter-cards.ts:148-169` `createMatterTurnTail` 同范式）即可 **100% 确定性还原，零新增事件、天然兼容历史回放**！
    - **诚实面对「记忆溯源」边界**：`USER.md` / `MEMORY.md` 是整块冻结进首轮 `cabinet:brain` 的，宿主无法确定性知道 LLM 究竟参考了冻结头里的哪几条。因此脚标只把 **本轮实际触发的 `skill` / `kb_search` 命中 / 本轮经 B8 刚同步的新习惯** 标为确定性引用；其余习惯仅诚实标注为「相关生效习惯（词法关联 · 点击纠偏）」，**绝不制造「假溯源幻觉」**！长期命中与「这次不该用」负反馈计数独立存于 `<cabinetHome>/shared/growth-telemetry.json` 宿主权威账本。
  - **对话内提案卡片 —— `transcriptView: compact` 下必须投影到 `conversation.chat.turnTail`！**
    - 本仓 [cordis.patch.yml](../../../packages/dsh-smart-assistant/cordis.patch.yml) 默认开启 `ui-chat: transcriptView: compact`，该模式下**所有 `tool.call.toolview` 都会在回合结束后被折叠进「已完成 N 步」过程组**！若长提案卡（`propose_skill`、`ingest_knowledge`、冲突二选一）只挂 `tool.call.toolview`，用户根本看不见。
    - 同样不可用 `dsh-user-approval`（仅二元放行）或 `dsh-user-questions`（劫持输入框并把回复打回 LLM 多跑一轮）。
    - **正确原生组合**：短提案（记忆/快速确认）走 `conversation.input.dock`（现有 62 行 [ambient-dock.ts](../../../packages/dsh-smart-assistant/src/client/ambient-dock.ts)）；长提案（新打法 `SKILL.md` / `SOUL.md` 修订 / 知识入库体检）采用 **`conversation.chat.turnTail`（常驻不折叠投影，同 `createMatterTurnTail`）+ `tool.call.toolview`（展开步骤时的紧凑行）双挂模式**，确认直接走 `/api/cabinet.*` 原子落盘，零浪费 LLM 回合、零劫持输入框！

### 3.6 `dsh-mcp-resources` 定位
- `vendor/dsh/packages/mcp/mcp-resources/` 仅向系统提示词注入 server 名称列表，提供纯拉取式 `list/read` 工具，**没有全文/语义检索与变更推送**。因此它适合作为**外部企业系统（Notion/Confluence/飞书）的只读外接层**，而本地资料库检索仍应以本仓增强版 `kb_search` + L0/L1 目录导航为主。

---

## 四、本仓代码实查：落地前必须补齐的 4 个真实硬缺口

通过逐文件审计 `packages/cabinet-core/`、`packages/dsh-smart-assistant/` 与 `checks/gates/`，发现 4 处若不先修就会导致「养不活、查不准、有漏洞」的真实缺陷：

### 缺口 1（P0 安全红线，已立 `BUG-441`）：`guard.ts` 漏保护技能目录与空知识库目录
- **实码证据**：[guard.ts](../../../packages/cabinet-core/src/ifc/guard.ts) 的 `hostOwned` 列表保护了 `SOUL.md`/`MEMORY.md`/`seat.yaml`/`cabinet.yaml`，但**未包含 `<cabinetHome>/skills/` 与 `advisors/<id>/skills/`**；且 [catalog.ts](../../../packages/cabinet-core/src/knowledge/catalog.ts) 在空知识库目录无 `index.yaml` 且 `docCount === 0` 时返回空集合，导致 `matchedKnowledge.matched === false`，模型首次对空知识库目录写文件未被 `checkHardGuardSync` 硬拦截。
- **必须修复**：在引入任何对话式能力写入前，将 `<cabinetHome>/skills/**`、`advisors/*/skills/**`、`shared/knowledge/**`、`advisors/*/knowledge/**` 全部纳入 `hostOwned` 硬禁写，强制所有能力增长统一经过宿主托管工具 + Lite-IFC 污点闸门 + 人工确认（且遵循 Gate 2 `hostFsGatewayProblems`，所有宿主持久写统一经 `cabinet-core` 原子写或 `host-fs-gateway.ts`）。

### 缺口 2（P0 技能热重载与越权漏筛，已立 `BUG-442`）：`skill-provider.ts`、`capabilities.ts` 与 `skill-filesystem` 三重断层
- **实码证据**：
  1. [skill-provider.ts](../../../packages/dsh-smart-assistant/src/host/skill-provider.ts) 注册 `agent.ctx.skills.registerProvider(() => provider)` 时**丢弃了 `control` 参数**且闭包冻结了初始 `seat`，导致向 `advisors/<id>/skills/` 写入新打法或修改 `seat.skills` 后，**活会话完全感知不到**（`SkillRegistry.collect()` 一直命中旧缓存）。
  2. [capabilities.ts](../../../packages/cabinet-core/src/roster/capabilities.ts) `parseSkillFrontmatterMeta` 未校验上游 `SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/`，单个非法自建技能可令整席 `cabinet-seat-skills:<seatId>` provider 被上游 `listLayerCandidates` 整块跳过。
  3. [cordis.patch.yml](../../../packages/dsh-smart-assistant/cordis.patch.yml) 三档预设上的 `skill-filesystem` 直接扫描 `<dshHome>/cabinet/skills/`，**绕过了 `capabilities.skills.mode`（`scoped`）、`metadata.tiers` 与 `metadata.requires-tools`**，导致任何共享自建打法无差别注入全席（包括 `cabinet-sealed`/`cabinet-external`），且不跟随自定义 `cabinetHost.config.dataDir`。
- **必须修复**：在 `skill-provider.ts` 中持有每个活 Agent 的 `control.invalidate` 句柄、动态读取最新 `SeatSpec`、暴露 `host.invalidateSkillCatalog()`；在 `parseSkillFrontmatterMeta` 校验 `SKILL_NAME`；将 `<dataDir>/skills/` 收口进 `cabinet-seat-skills` 统一过滤，**并同步更新 `tools/dev/overlays/profile-patch-headless.yml` 守住 Gate 8 Headless 同源校验**。

### 缺口 3（P0 知识检索智力天花板，已立 `BUG-443`）：`index-engine.ts` TF 丢失 + 无分块 + 64KB 截断 + 中文 PDF 盲区
- **实码证据**：
  1. **词频（TF）被 `Set` 去重归零**：`index-engine.ts:111-113` 调用 `tokenizeLexical(text).join(' ')`，而 `recall.ts:37` 的 `tokenizeLexical` 返回 `Set` 去重后的唯一词列表！导致 FTS5 里每个词在整篇文档只出现 1 次，BM25 词频权重完全失效。
  2. **整文件 1 行索引 + 仅返回 1 个 4 行窗口**：长报告多处相关段落无法分别命中，且 `buildFtsMatchQuery` 把最多 24 个词用纯 `OR` 拼接，长中文问句极易漂移。
  3. **64KB / 1,000 行静默截断（已有零副作用捷径！）**：`index-engine.ts` 调了带预览钳位（`1000 行 / 64000 字符`）的 `extractDocumentText`，但 [document-reader.ts](../../../packages/cabinet-core/src/verify/document-reader.ts) 第 450 行**已经导出了不截断预览窗口的 `extractDocumentLines(canonicalPath)`**（受 `MAX_FILE_BYTES` 与 20MB `InflateBudget` 保护）！`index-engine.ts` 直接改调 `extractDocumentLines` 做章节分块即可无副作用解决，无需放大 `read_document` 单次返回上限。
  4. **中文 PDF 提取盲区**：`document-reader.ts:273-348` 轻量正则仅解简单 `FlateDecode` ASCII/Latin1 `Tj/TJ`，无法提取常见 ToUnicode/CID/Identity-H 中文字体 PDF。
- **升级路线（零重型外部包）**：
  - 立刻修复 TF 保留（允许重复词进入 FTS5 索引）、改调 `extractDocumentLines` 升级为 **按 Markdown 标题 / 段落自然边界分块（Section Chunking，带行号与父级标题路径）+ 0-Token L1 结构大纲（PageIndex 思路）**；
  - 对中文 PDF：在「入库体检」里**诚实提示该 PDF 无法提取中文文本并建议转存 Markdown/DOCX**（绝不静默吞掉让用户以为喂进去了！）。

### 缺口 4（P1 反思盲区与 V5 子代理 B8 断链，已立 `BUG-444`）：后台归纳只看 `user/message`，且专事内专席子代理永远收不到 B8 增量
- **实码证据**：
  - [brain-hooks.ts](../../../packages/dsh-smart-assistant/src/host/brain-hooks.ts) 第 144 行的 `bindPreStepDelta` 写了 `if (agent.session?.header?.origin === 'subagent') return`——虽然第 455 行特批给 V5 `cabinet_ask` 专席子代理（`getSubagentSeatBinding(sid) !== undefined`）注入了首轮 `cabinet:brain`，却将其挡在 `bindPreStepDelta` 之外，导致**同专事内续聊的财务/调研/法务专席永远收不到后续 B8 记忆与规矩更新**！
  - `extractTranscriptExcerpt` 只读 `user/message`，有意排除助手回复与交付物（防投毒）；但也导致「一次漂亮完成的交付过程」与「用户纠偏上下文」无法提炼成打法（Skill）。
  - 另外，`remember_preference` 当前仅挂 `primary` 席根会话；若新增 `propose_skill` / `ingest_knowledge`，**须挂在全部非 `ephemeral` 根会话**（非 `primary` 席默认限定目标作用域为 `advisors/<self>/`），并挂载在通用 `cabinet-host`（`src/index.ts`）而非 `cabinet-roster` 上，以同时覆盖「1v1 专席直连」与 Headless `checks/eval/` 评测。
- **安全破局法**：
  - Slice 1 先打通 `bindPreStepDelta` 对 `getSubagentSeatBinding(sid) !== undefined` 的放行；
  - 区分**「低风险自动归档轨」**（仅消费干净 `user/message` 原话，维持现有反投毒高标准）与**「人审提案蒸馏轨」**（在事项归档 / 上下文压缩 / 用户点击「沉淀打法」时，带安全隔离框审视「用户纠偏 + 已核验交付结构 + 使用工具轨迹」，**只产出 `pending` 草案，绝不自动写入**，由人审阅后决定落到哪个席位；且后台协调器独立单责带 `dispose()`，绝不塞进 `roster-bridge.ts`）。

### 门禁预算现实（Gate 7b 精确基线）
- `packages/dsh-smart-assistant/src/client/` 当前共 25 个 `.ts` 文件（不含 `theme-styles.ts`）：
  - **非空白字符**：**304,428 / 340,000**（硬余量 **35,572 字符**，距 90% 预警线 `306,000` 仅差 **1,572 字符**）；
  - **超长行（>220 字符）**：**404 / 426**（余量 22 行）；
  - **CSS `!important`**：**20 / 20**（**余量 0**）；
  - **宿主选择器 `[class*=...]`**：**22 / 23**（余量 1）。
- **结论**：轨道 B 的 UI 必须是**复用现有面板与组件的极薄增量**（控制在 ~12–18k 字符内，0 新增 `!important`，必要时先小幅整理既有 client 冗余），绝不能另建重型独立工作台。

---

## 五、推荐架构蓝图：DSH-Native「A+ 极薄双轨」统一能力养成系统

### 5.1 面向高管的统一心智模型（去技术术语）

普通用户不需要理解 `USER.md` / `kb_search` / `SKILL.md` / `SOUL.md`，只面对 4 种人话资产：

| 用户自然动作（轨道 A） | 人话资产名 | 底层真实落点 | 生效与安全策略 |
|---|---|---|---|
| 「以后汇报先给结论再给数据」「别叫我先生」 | **我的习惯 / 共识**（Memory） | `USER.md` / `shared/MEMORY.md` / `advisors/<id>/MEMORY.md` | 干净对话自动生效 + 1-click 撤销；外源污染或冲突冻结为 `pending` 人审 |
| 拖进文件 / 扔进 `inbox/` / 点交付卡「收入资料库」 | **资料库**（Knowledge） | `shared/knowledge/` / `advisors/<id>/knowledge/` + `index.yaml` | 宿主安全拷贝 + 自动识别密级/可信度 + 校验文本可读性 + FTS5 分块即刻可搜 + B8 Delta 通知活会话 |
| 「刚才这套测算拆解很棒，以后都这么干」/ 交付定稿点「沉淀打法」 | **幕僚打法**（Skills） | `<cabinetHome>/skills/<slug>/SKILL.md` 或 `advisors/<id>/skills/<slug>/SKILL.md` | **一律先出 `pending` 草案卡片（人话步骤 + 触发时机 + 适用席位）→ 1-click 确认落盘 → `control.invalidate()` 下一轮热生效**（绝不静默写入） |
| 「财务以后没核验完数字不许出结论」「每周一早上汇总现金流」 | **规矩与例程**（SOUL / Routine） | `advisors/<id>/SOUL.md` / `shared/routines.json` | 草案预览（diff）→ 1-click 确认；`SOUL.md` 完整正文在新会话/轮转生效，活会话仅同步 `<= 140` 字符的精简条款 Delta（遵守 B8 `395 chars` 总预算） |

### 5.2 四大核心机制（全部建立在 DSH 原生能力之上）

1. **统一成长提案引擎（Unified Growth Proposal Engine，`cabinet-core/src/growth/`）**：
   - 将现有 `memory-proposals.json` 扩展或并行建统一 `growth-proposals.json`（保留旧文件完全向后兼容），支持 `kind: 'memory' | 'knowledge' | 'skill' | 'rule'`；
   - 每条提案强制携带：`origin`（`user-explicit` / `deliverable-distill` / `correction-distill` / `compaction-reflection`）、`taintFlags`（`untrustedInput` / `confidentialRead`）、`targetScope`（全局 / 指定席位）、`safetyCheck`（静态注入扫描 + `tiers`/`requires-tools` 校验 + 密级防泄漏校验）、`preview`（人话摘要 + 原文/diff）与 `undoToken`。
2. **三条零摩擦触发通道（Track A）**：
   - **通道 1：对话中即时教（通用 `cabinet-host` 托管工具，覆盖主理人 + 1v1 专席直连）**
     - 保留 `remember_preference`（轻量偏好），在通用 `cabinet-host`（`src/index.ts`，确保 Headless 评测可用）对全部非 `ephemeral` 根会话新增 `propose_skill`（强制 ASCII kebab-case `name` + 触发时机写入 `description <= 500` chars + 人话标题存 `metadata.title`，支持新建与对旧打法打补丁）与 `ingest_knowledge`（按会话 `FileBlock` `attachmentId` 安全读取，非 `primary` 席默认限定 `advisors/<self>/`，强制检查 PDF 可读性并回报真实索引块数）。
   - **通道 2：交付卡一键反哺（原生 `deliverables.file.actions` 槽位）**
     - 在每个交付物行末挂极轻操作：**「收入资料库」** / **「沉淀为打法」**（不依赖桌面 `available` 门控，仅传 `actionUrl` 中的 `{ surface, sessionId, seq, index }` 给服务端反查验证路径）。
   - **通道 3：压缩期 / 归档期「睡眠蒸馏」（事件驱动，零 `ctx.schedule` 空转）**
     - 当专事归档（`delivered → archived`）或长会话发生 `compaction/summary`（经公有 `session.ownEvents()` 读回原事件）时，由独立单责协调器（带 `dispose()`，不塞进 `roster-bridge.ts`）后台只读复盘；有高价值发现才汇入待审队列并在客厅 `ambient-dock` 合并呈报 1 张轻卡片，**无干货则 0 弹窗、0 卡片**。
3. **每轮可见的「成长与引用溯源」（原生 `conversation.chat.turnTail` + `useChat` 确定性派生）**：
   - 客户端在 `conversation.chat.turnTail` 直接经 `useChat` 扫描本轮标准 `skill` 与 `kb_search` 工具节点（零 `appendPluginRecord` 依赖、天然兼容历史回放），渲染一行极淡可点击脚标（如 `本次调用：✨ 现金流压力测算打法 · 📚 《2026预算口径》第 3 节`）；记忆部分仅确定性展示「本轮经 B8 刚同步的新习惯」，其余诚实标为「相关生效习惯（点击纠偏）」。
   - 长期命中次数与「这次不该用」负反馈独立记录在 `<cabinetHome>/shared/growth-telemetry.json` 权威账本。
4. **极薄 Track B 兜底面（复用现有 `memory-hub-panel.ts`，先去重再增量，严守 Gate 7b 预算）**：
   - **保留既有全部功能（绝不吞掉「承诺」与「成果」页签）**：在现有 `memory-hub-panel.ts` 顶部演进为精简页签条（`全部 / 记忆 / 资料 / 打法 / 承诺与成果`），并在动 UI 前先合并 `cabinet-panel.ts` 中冗余的逗号技能文本框以腾出 ~8–10k 字符空间，全量补齐 `en-US` 双语且 0 新增 `!important`：
     - **记忆页**：补齐**按席切换查看**（`USER.md` / 共识 / 各席私有记忆与 `topics/`）+ 基于 `growth-telemetry.json` 的「长期未用/疑似过时」体检清理；
     - **资料库页**：列出共享与各席资料集合（含文档数、密级/可信度标、可读性告警），支持一键挂目录/删文件 + **内置一行 4ms 纯本地「试搜验证」输入框**（直接调宿主 `kb_search`，0 LLM 成本即时自证！）；
     - **打法库页**：以人话卡片列出每席可用打法（读 `metadata.title`，告别英文 slug），支持按席启停开关、点击预览/微调正文、一键撤回/禁用；**不在浏览器内建昂贵的双路实时 LLM A/B 试跑 UI**，标杆回归收口至 `checks/eval/` 与 `cabinet-cli.mjs`，浏览器内靠「步骤预览 + 下一轮 `turnTail` 真实亮出打法触发」零摩擦验货。

---

## 六、进阶增强：从「单点养成」升级为「复利式睡眠进化与主动治理」（V6.2 增强设计）

单点完成「记住偏好 / 存入文件 / 沉淀一个打法」只能达到 80 分；真正决定幕僚团用 3 个月后**越养越聪明、还是越养越臃肿互相打架**的，是以下 4 项复利机制（全部坚守 DSH-Native、零重包、防反模式原则）：

### 6.1 睡眠引擎升级：事件驱动「复盘会（Sleep-Time Synthesis）」与两段演进
传统 Agent 长期养成有三大已知反模式：**补丁膨胀（Patchwork Bloat）**、**拒绝删除（Deletion Avoidance）** 与 **跨席口径漂移**。**完全采用事件驱动（专事归档 + `compaction/summary` 经 `ownEvents()` 读回原事件），不引入 `ctx.schedule` 定时轮询**（零空转 Token、天然兼容 Headless），将后台只读发现合并成 **1 张「30 秒客厅进修汇报」批处理卡**（无干货 0 弹出），并按误报风险拆为两段落地：

- **主干（Slice 3a，低误报、高确定性）**：
  1. **跨事项经验晋升阶梯（Escalation Ladder）**：横向扫近 14 天已归档事项的用户纠偏轨迹与 `growth-telemetry.json` 命中账本，按 `1 次随口说（Memory）→ 重复纠偏 ≥2 次（晋升为 Skill）→ 高频刚性底线（固化进 SOUL / Routine）` 提出显式晋升草案，附齐涉及的历史事项锚点。
  2. **踩坑免疫补丁（Anti-Pattern Patching，带精炼预算防膨胀）**：从用户纠偏与 `verify_deliverable` 标红返工里提炼「绝不能再犯的坑」，优先给已有 `SKILL.md` 产出 **`+ Known Failure Mode` 精准 Diff 补丁**而非新建重复打法；同时给每个自建打法设行数预算（如 `<= 120` 行），超预算须先合并精简旧条款再添新条款。
  3. **主动瘦身与安全遗忘（Active Pruning，根治 Deletion Avoidance）**：依托 `<cabinetHome>/shared/growth-telemetry.json` 真实命中与负反馈计数，将 **60–90 天零命中** 或 **被点过 ≥2 次「这次不该用」** 的旧记忆/旧打法打包为「瘦身建议」（移入可恢复归档，随时撤回）。
- **实验演进项（Slice 3b，先在 `checks/eval/` 验证无干货会话 0 误报后再接 UI）**：
  4. **跨席口径一致性对齐（Cross-Seat Alignment）**：扫 `USER.md` + `shared/MEMORY.md` + 各席 `MEMORY.md` + 自建 `SKILL.md` 摘要，揪出高置信跨席口径矛盾（避免把不同业务语境的合理差异误报成冲突）。

### 6.2 主动知识治理（Active KB Intelligence，零向量库）
1. **新旧版本自动替代（Supersede → `.archive/`，绝不用 `_archive/`）**：
   - `ingest_knowledge` 入库时比对目标库已有文件名与规范化标题（如 `2026预算口径 v1.docx` vs `v2.docx`），检测到疑似升级版时在入库确认卡默认勾选 **「自动归档旧版至 `.archive/`，仅留新版生效」**——使用点开头目录 `.archive/` 天然被 `catalog.ts:205` 与 `index-engine.ts:87`（`entry.name.startsWith('.')`）自动忽略，绝不会被重新索引出来打架。
2. **L1 章节骨架树（PageIndex 思路，0 Token 确定性解析）**：
   - 索引阶段改调不截断的 `extractDocumentLines`，按 Markdown `#/##/###`、DOCX 标题样式与 XLSX Sheet+表头确定性提取文档结构树，存入 `<dshCache>/cabinet/` 派生缓存；
   - `kb_search` 命中章节块时附带**章节树路径与相邻节标题**，模型再按需 `read_document(startLine, endLine)` 精读整节上下文，大幅减少 4 行碎片断章取义。
3. **知识盲区主动举手（Slice 3b 实验演进项）**：
   - 轻量汇总交付物中反复出现的 `[待补数据]` 与连续零命中 `kb_search` 查询，经 `checks/eval/` 验证低噪声阈值后在资料库页温柔提醒补齐。

### 6.3 个人标杆考卷（CLI / Eval 侧）与能力安全传承
1. **用老板自己的满意定稿当离线标杆考卷（不把双路 LLM 塞进浏览器）**：
   - 任意定稿交付可一键标为「标杆案例」落盘保存；真正的「冷启动 vs 装打法后」双路对比回归放在 `checks/eval/` 与 `cabinet-cli.mjs` 离线执行（不拖慢浏览器、不爆 Gate 7b 预算）；浏览器内靠「打法预览 + 下一轮 `turnTail` 真实亮出 `✨ 本次触发打法` + 4ms 本地资料试搜」完成零摩擦日常验货。
2. **养熟幕僚的安全打包传承**：
   - 直接复用已落地的 [portability.ts](../../../packages/cabinet-core/src/roster/portability.ts)（`cloneSeatSafe` 强制剥离 `MEMORY.md`、`topics/`、`authorizedDirs` 与机密知识库），支持一键「打包这位养熟的幕僚」——带走 3 个月攒出来的自建打法、避坑补丁与脱敏口径模板，Lite-IFC 机械确保 0 机密泄漏。

---

## 七、分阶段实施路线建议（先修地基，再通闭环，最后做极薄兜底与睡眠复利）

| 阶段 | 核心交付 | 价值与验证标准 |
|---|---|---|
| **Slice 1：安全与底座修补（清偿 `BUG-441`–`BUG-444`，零 UI 膨胀）** | ① `guard.ts` 把 `skills/` 与空 `knowledge/` 纳入 `hostOwned`，并按当前会话 `ownEvents()` 精确放行 `FileBlock` 读围栏 + 补齐外源附件 `untrustedInput` 染污；② `skill-provider.ts` 接入 `control.invalidate()`、校验 `SKILL_NAME`、收口 `<dataDir>/skills/` 档位过滤并同步 `profile-patch-headless.yml`（Gate 8）；③ `index-engine.ts` 保留 TF 词频、改调 `extractDocumentLines` 做章节分块与 0-Token L1 骨架 + 扫描 PDF 诚实告警；④ `brain-hooks.ts` 打通 V5 `cabinet_ask` 专席子代理的 `bindPreStepDelta`。 | 单元/不变量测试全绿；写一个新 `advisors/<id>/skills/` 文件，活会话下一轮立即可见且不破 Prompt Cache；V5 专席子代理能即时收到 B8 增量；长文档多段落命中率可验证提升。 |
| **Slice 2：轨道 A 对话即养成主闭环（通用 `cabinet-host` + 原生不折叠槽位）** | ① 统一成长提案纯核与单责协调器（带 `dispose()`，不塞 `roster-bridge.ts`），在通用 `cabinet-host` 挂载 `propose_skill`（触发条件进 `description <= 500`、ASCII kebab-case `name`、`metadata.title`、支持避坑补丁 Diff）与 `ingest_knowledge`（支持 `.archive/` 自动替代旧版，覆盖主理人 + 1v1 专席直连）；② `deliverables.file.actions` 挂「收入资料库 / 沉淀打法」（传 `actionUrl` 坐标由宿主反查）；③ 长提案经 `conversation.chat.turnTail`（防 `compact` 折叠）+ `tool.call.toolview` 双挂与 `ambient-dock` 1-click 确认；④ `conversation.chat.turnTail` 经 `useChat` 确定性派生本轮 `skill`/`kb_search` 溯源脚标（诚实标注习惯关联）+ `<cabinetHome>/shared/growth-telemetry.json` 宿主账本。 | 真机对话完整跑通：拖入文档（含 v2 自动归档 v1 至 `.archive/`）→ 4ms 可搜并引用；说「以后按这套框架做」或批改交付 → `compact` 模式下常驻卡片预览确认成新打法/避坑补丁 → 下一轮热生效且 `turnTail` 确定性亮出触发溯源。 |
| **Slice 3a：极薄 Track B 资产抽屉 + 事件驱动睡眠主干** | ① 先去重 `cabinet-panel.ts` 冗余技能文本框腾出 8–10k 字符，再把 `memory-hub-panel.ts` 演进为保留全部既有页签的精简视图（`全部 / 记忆 / 资料 / 打法 / 承诺与成果`），补齐按席记忆与过时体检、资料库 4ms 试搜、打法库人话卡片/按席开关/安全打包与 `en-US` 双语；② 专事归档与 `compaction/summary`（事件驱动、零 `ctx.schedule`）驱动「跨事项晋升 / 踩坑补丁 / 主动瘦身」并合并为 1 张客厅进修汇报卡；③ 标杆案例归档与 `checks/eval/` 能力增长前后对比评测。 | Gate 7b 全绿（≤340k 字符且远离 90% 预警线、≤20 `!important`、`en-US` 0 中文泄漏）；`checks/eval/` 实证装打法/打补丁/喂资料后输出显著优于冷启动。 |
| **Slice 3b（实验演进项，Eval 门控后接 UI）** | 「跨席口径一致性对齐扫描」与「交付 `[待补数据]` 知识盲区主动举手」——先在 `checks/eval/` 跑无干货/多语境负控用例验证 **0 误报**后再接入进修汇报卡与资料库页。 | 负控无干货/合理语境差异误报率为 0。 |
