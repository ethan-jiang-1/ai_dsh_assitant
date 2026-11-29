---
topic: 多事项上下文隔离、一事一专会话（Matter-Scoped Threads）与 DSH 原生能力 / 生态标杆深度调研
intent: 复盘真实试用中三事项搅入同一对话的根因，综合 DSH 插件生态源码卡与 vendor/dsh 原生子系统源码，透彻推敲技术细节与表现细节（不急于写代码）
---

# 多事项上下文隔离与“客厅接单 → 一事一专会话”深度调研

> 调研日期：2026-11-29 ｜ 触发源：V4 合入后真实试用（用户在单次对话连续嘱咐 3 件无关事项，回流后全部搅成一锅粥）
> 证据来源：本仓真机会话日志取证 + `awesome-dsh-plugin/_digested/` 源码级研究卡（`view_personal_agent` / `view_proactive_agent` / `view_session` / `view_ui`）+ 钉住的 `vendor/dsh`（`dsh-v0.2.1-rc.5`）子系统源码与实时 `--dump-config`

---

## 一、真机现场取证：为什么会“搅在一块乱七八糟”？

2026-11-29 14:02–14:06 的真实运行日志（发起会话 `session-5d0c2bef...`、调研官会话 `session-acfdc8a7...`、`dispatches.json`）精确还原了 4 重叠加失效：

1. **极其自然的高管口语输入**：
   - `L11`：「老婆想办 party 玩一玩，一屋子人各种各样的，我不知道怎么办…」
   - `L29`：「另外，我的财务说我要收购一个公司，咋办？」
   - `L46`：「我的技术说要培训，他们要什么培训我也不知道…」
   - `L55`：「三个事儿嘱咐完了，你去帮着调查吧。你别问我这个，问我那个，我哪知道」
2. **当前架构（V2–V4）制造的 4 个底层错误**：
   - **错误 1 · 客厅变长文垃圾堆**：3 份无关交付先后在 `L90`（收购 235 行框架）、`L122`（技术培训 10 问）、`L145`（Party 采买与 3.5h 时间轴）依次回灌进**同一条发起会话**，每件再叠加 `present` + 2 段总结。用户下一句若追问“预算压到 3 万”或“方案二太贵”，**人和模型都在三件事的夹缝里迷失**。
   - **错误 2 · 专席“单席单永生会话”导致串台 + 90 秒串行堵车**：V2 强制「1 席 = 1 固定根会话（`seat.currentSessionId`）」，导致“技术培训”与“家庭 Party”被硬塞进**同一个 `research` 会话**（里面甚至还躺着更早的“收购 AI 公司合规边界”！）：
     - `dsp-5aae63e3`（Party）被同席 FIFO 硬卡 **90 秒**（`06:03:40` 入队 → `06:05:10` 才开始）；
     - 调研官 312 个事件的上下文窗里，“收购合规 + 技术培训 + Party 买酒水”彻底串台，打穿 KV 前缀缓存。
   - **错误 3 · Lite-IFC 跨事项污点传染**：`host.taint` 按 `sessionId` 记账。`L122` / `L145` 把外联调研官的 `<untrusted_external_data>` 带回客厅后，**连带把同会话里机密级的「收购公司」染上了外网污点**；反之触过机密财务后的 `confidentialRead` 也会污染后续无关公网检索。
   - **错误 4 · 把「角色身份」与「事务上下文边界」错误画了等号**：V2–V4 误以为“一个长期幕僚 = 一条永生对话”。实际上，**角色身份、长期记忆与安全红线住在本地 File Brain（`SOUL.md`/`MEMORY.md`/`USER.md`/`cabinet.yaml`/三档 `agentPreset`），绝不应该靠把所有无关事务硬塞进一条永生会话来维持。**

---

## 二、DSH 插件生态启发（`awesome-dsh-plugin/_digested/` 实查）

通读 `view_personal_agent`（12 张源码/标杆卡）、`view_proactive_agent`（6 张卡）、`view_session`（7 张卡）与 `view_ui`（10 张卡），全生态在“多事项上下文隔离”这件事上已出现高度一致的收敛信号与血泪教训：

| 生态样本 | 关键机制（源码实证） | 对我们的直接启发与避坑 |
|---|---|---|
| **`BotHarness/DeepSeekBot`（Tobs，1,076★ / 85 万行）**<br/>`view_personal_agent/bot-teams/03-deepseekbot.md` | 把每个 PersonaBot 显式拆成**两类会话**：**1 个常驻 Orchestrator 会话**（管长期身份、首读冻结 `SOUL.md`+`MEMORY.md`）+ **并发派生 N 个 Assignment 会话**（每件事独立会话、并发执行不排队）。 | **核心拓扑直接印证**：绝不能把所有事堆在 1 条主会话或 1 条专席永生会话里！必须把「总控/客厅（Orchestrator）」与「单事项执行会话（Assignment / Matter）」解耦。 |
| **`MYCF711/dsh-session-superagent`（52★）& `dsh-superagent-local`（11★）**<br/>`view_proactive_agent/` | `session-superagent` 曾试图用 `inline`（全回灌原会话）省事，作者在文档里亲笔复盘撞墙教训：**「原会话只能表达『更新过』，表达不了『这条还在进行中』，也扛不住多件事并发——每张 Ticket 一条独立会话是最先撞墙、最值得抄的一块」**；`dsh-superagent-local` 把主会话约束成 Router，且 `newTicket` 语义精确区分「活跃事项续聊」vs「已结事项不复活」。 | **彻底堵死“单会话内折叠凑合”的幻想**；同时学会控制建会话节制度——**活跃中的同一事项继续跟进不乱拆，已结案或无关新事项才开新会话**。 |
| **`Fei-Craft/DS-Bot`（9,110★ / 7.5 万月下载）**<br/>`view_personal_agent/bot-teams/01-ds-bot.md` | 坚持不发明私有会话日志格式，完全长在 DSH 原生对象模型上；外部不可信来源（`im:`/`api:`）**彻底剔出记忆回顾**；群聊设防空转与零工作量熔断；停机点换新会话轮转。 | 继续坚持零私有日志格式、保持原生 DSH 会话兼容性；把“客厅只做轻摘要跳转、不把不可信长文倒灌主脑”做成硬规矩。 |
| **`MJ-CJM/DSH-Bot`（`dsh-botgroup`，100★）**<br/>`view_personal_agent/im-personal-hubs/02-dsh-bot-mjcjm.md` | **零模型群根 + 原生 `subagents` spawn 委派** + 三层信息流控制（会话污点单调追踪、`OnceGrant`、离回合纯文本审核）；明文拒绝让模型自由编造敏感转发文本。 | **关键启发：直接复用 DSH 原生 `subagents`（`spawn`），不要自己造第二套后台专席会话调度器！** 同时把 Lite-IFC 污点边界精确缩到「单事项会话」粒度。 |
| **`n8n-io/nod`（4,158★）**<br/>`view_personal_agent/oss-benchmarks/03-n8n-nod.md` | 出站检查器严格做到**上下文隔离**（只看主人原话与动作元数据，不看被污染网页正文），记忆**只从主人消息学习**，状态不明标 `unknown` 绝不静默重试。 | 与“一事一专会话”天然咬合：Party 的外网污点被物理锁死在 Party 专事会话内，永远污染不到收购决策专事。 |
| **`DSH-better-sidebar`（2,216★）& `view_ui` / `view_session` 动向** | 社区竞争重心已从“改聊天窗”转向“**工作区侧栏分组 + 会话编排/交接 + 旁路查看**”；且明确警示：**不要做 DOM hack 隐藏侧栏行**（`dsh-superagent-local` 用静态 CSS 硬藏行会与宿主 FLIP 动画打架、升级必断）。 | **绝不靠 DOM hack 隐藏专席会话！** 用 DSH 原生隐藏机制（`subagent`）解决后台专席不占左栏，用原生根会话解决用户要继续深聊的专事会话。 |

---

## 三、`vendor/dsh` 原生能力深度消化（真正的架构突破口）

实查 `vendor/dsh` 源码与实时 `pnpm dsh --profile dev --dump-config` 后，发现一个**此前 V2–V4 完全没用透的 DSH 原生杀手锏组合**——以下 5 项能力**全部已经在当前 `dsh-base` / `dsh-web-app` 基线闭包中全局启用**（零新依赖、零改动 `vendor/dsh`）：

### 突破发现 1：`dsh-subagent` + `dsh-subagent-spawn-in-process` 原生支持独立物理隔离 `agentPreset`！

源码实证：
- `vendor/dsh/packages/subagent/subagent-spawn-in-process/src/index.ts:38-46`：
  ```ts
  readonly capabilities: SubagentCapabilities = {
    agentOptions: true,    // 支持独立覆写 reasoningEffort（如主理人 low，财务官 high！）
    agentPreset: true,     // ★ 支持独立选择物理隔离 preset（cabinet-sealed / cabinet-external）！
    outputSchema: true,    // 支持结构化回执
    depthLimit: true,      // ★ 原生硬锁 maxDepth: 1，彻底杜绝套娃！
  }
  readonly inheritsParentContext = false  // ★ 天生 0 父级历史，100% 干净上下文！
  ```
- `vendor/dsh/packages/subagent/subagent/README.zh.md:65,128`：
  - 进程内 `spawn` 显式传入 `agentPreset` 时，子级在所选 preset 下拥有独立注册作用域，**不继承父方的工具限制**；并在首条 `subagent/descriptor` 前写入 `agent-preset/selected`，**冷恢复严格还原该物理隔离档位，绝不回退到父级或默认档！**
- `pnpm dsh --profile dev --dump-config` 第 `287–296` 行实证：`subagent` 与 `subagent-spawn-in-process`（`providerName: spawn`）**已在 `dsh-base` 全局激活**！

> **安全边界澄清（与 Gate 4 完全兼容）**：
> - Gate 4 禁止的是在 `cordis.patch.yml` 里给模型暴露的通用 `tool-subagent` 配置 `agentPreset`/`allowedAgentPresets`（防止低密级席位自己提权逃逸）；
> - 而我们的 **`cabinet_ask` 是 Host 侧受控工具**——仅挂载在 `canDispatch: true`（`cabinet-general`）上，先过 `canConsult` 白名单 + Lite-IFC `evaluateCrossSeatTransfer`（含 `confidentialRead` 审批卡），再由 Host 代码调用 `ctx.subagents.startActivation({ provider: 'spawn', label, request: { parent, prompt, agentPreset: targetSeat.preset, cwd, maxDepth: 1, agentOptions }, signal, delivery: 'caller' })`！
> - **使用 `delivery: 'caller'` 的精妙之处**：子代理完成后先把原始输出交回 Host `cabinet_ask` 回调，由 Host 统一做 `cabinet-external` `<untrusted_external_data>` 包裹与**仅限该父专事会话的污点记账**，再以受控方式回报给父专事会话！

### 突破发现 2：`@deepseek-ai/dsh-client-ui-subagent` 已经原生造好了整套后台专席 UI！

源码实证（`vendor/dsh/packages/client/ui-subagent/README.zh.md:12,28,36,40`；`--dump-config` 第 `618` 行**已全局激活**）：
1. **左栏 0 污染（无需任何 DOM hack！）**：`ui-workspace` 原生规定 **`subagent` 来源的会话自动隐藏出左栏**，只在父会话行上自动联动显示「有子会话正在运行」的转圈和「待审批」橙点，并自动抬高水位线！
2. **原生页头谱系 + 右栏分栏透视**：只要某专事会话派生了财务官/调研官子代理，`ui-subagent` **自动在页头渲染子代理计数徽标**（悬停/点击展开树，显示运行状态、实时耗时与 token），而且**点行尾箭头直接在右侧栏独立分栏打开子代理完整对话**（`dsh-resource://subagentchat/session/<child>?parent=<parent>`）——用户可以一边看主理人总结、一边在右栏看财务官的离线演算过程，甚至直接续聊或点 Stop！
3. **原生归档联停（`archive-admission.ts`）**：用户归档某条专事会话时，DSH 原生自动发现并询问一并停止其名下所有运行中的子代理，零孤儿后台任务！

### 突破发现 3：`tool.call.toolview` 按工具名键控的对话流原生卡片

源码实证（`vendor/dsh/packages/client/ui-tool/README.zh.md:34-46`）：
- 我们只需在客户端注册 `ctx.slots.register({ name: 'tool.call.toolview', key: 'cabinet_open_matter' }, MatterCard)`，当主理人在客厅把 3 件事拆进 3 个专事会话时，**客厅对话流里原地呈现 3 张结构化可点击事项卡**（实时状态、负责幕僚、一句话结论、**`进入独立对话 →`** 按钮直接调 `ctx.uiWorkspace.openSession(matterSessionId)`）！

### 突破发现 4：原生跨会话引用 `@[label](dsh-session:...)`（`dsh-session-reference` + `ui-reference`）

源码实证（`vendor/dsh/docs/subsystems/session-reference.zh.md:61-106`；`--dump-config` 第 `620` 行**已全局激活**）：
- 拆成独立专事会话后，如果用户某天想在「收购决策框架」里临时参考一下另一个会话里的讨论，直接在输入框敲 `@` 就能原生引用任意其他会话，DSH Host 自动按 `capturedThroughSeq` 截取摘要快照并以**不可信 recall 上下文**安全注入！

### 突破发现 5：原生 `ui-workspace` 列表即天然「客厅 + 活跃专事板」

源码实证（`vendor/dsh/packages/client/ui-workspace/README.zh.md:30-66`）：
- 每个专事会话通过 `sessionController.create({ workspaceId, agentPreset: 'cabinet-general' })` + `sessionController.rename({ title })` 落入 `<deskDir>` 工作区后，**原生自动获得**：
  - 客厅永远唯一置顶（`pinSession`），活跃专事按最近活动自然排在下方；
  - 谁在跑谁亮转圈、谁等审批谁亮橙点、谁先干完谁亮**原生未读完成蓝点**；
  - `Mod+K` 全文搜索、双击重命名、`fork` 分叉、事毕一键「归档」收起（且连带停止名下子代理）！

---

## 四、核心架构拓扑对比：把“两层解耦”彻底想透

对照所有证据，最干净、最贴合 DSH 原生哲学的设计不是“把所有东西塞进 1 个会话”，也不是“给每件事建一堆 Workspace 文件夹”，而是 **「两层原生拓扑」**：

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ 第 1 层（用户可见左栏 · 原生 Root Sessions · 全部在 <deskDir> 高管幕僚台内） │
├──────────────────────────────────────────────────────────────────────────────┤
│ 📌 [首] 私人主理人（客厅 / Orchestrator）                                     │
│    • 日常闲聊 (L0)、随口提醒、全局偏好设定、多事项接单分诊                    │
│    • 收到多件事或重事项 → 调 cabinet_open_matter 拆出独立专事会话             │
│    • 客厅流里通过 tool.call.toolview 显示 N 张事项跳转卡（绝不倒灌 300 字长文）│
│                                                                              │
│ ── 活跃专事区（普通原生根会话，一事一窗，办完一键原生归档） ──                 │
│ [事] 收购决策框架         ← 独立上下文 + 独立 Lite-IFC 污点域 + 独立日程/Goal  │
│ [事] 技术团队培训         ← 独立上下文 + 独立 Lite-IFC 污点域 + 独立日程/Goal  │
│ [事] 家庭 Party 方案      ← 独立上下文 + 独立 Lite-IFC 污点域 + 独立日程/Goal  │
├──────────────────────────────────────────────────────────────────────────────┤
│ 第 2 层（按事隔离的后台专席 · 原生 spawn subagents · 左栏自动隐藏不杂乱）     │
├──────────────────────────────────────────────────────────────────────────────┤
│ 「收购决策框架」 ──spawn(agentPreset: cabinet-sealed)──▶ 财务与数据官（专事子代理）│
│ 「技术团队培训」 ──spawn(agentPreset: cabinet-external)─▶ 调研与情报官（子代理 #1）│
│ 「家庭 Party」   ──spawn(agentPreset: cabinet-external)─▶ 调研与情报官（子代理 #2）│
│    ★ 子代理 #1 与 #2 真并行零排队、上下文 0 串台、污点 0 互染                 │
│    ★ 各自通过 agent/created 注入对应席位的 SOUL.md + MEMORY.md + cabinet_calc │
│    ★ 页头原生 ui-subagent 徽标可一键在右侧栏分栏透视过程/续聊/Stop             │
├──────────────────────────────────────────────────────────────────────────────┤
│ 旁路保留（我的幕僚 → 1v1 直连）：仍可按需懒启独立专席根会话与某位幕僚单独深聊  │
└──────────────────────────────────────────────────────────────────────────────┘
```

### 与另外两种备选方案的冷静对比

| 对比项 | **方案 1（推荐）：客厅根会话 + 一事一专事根会话 + 专席走原生 `spawn(agentPreset)` 子代理** | **方案 2：客厅 + 一事一专事（专事直接用专席档位 `sealed`/`external`，不走子代理）** | **方案 3：维持单会话 / 仅 UI 折叠** |
|---|---|---|---|
| **解决 3 件事搅在一起** | **彻底解决**（3 个独立原生根会话，左栏清晰，客厅只留 3 张跳转卡） | 解决（但专事档位被锁死） | **失败**（LLM 上下文与污点仍在一锅里） |
| **解决同专席串台与 90s 堵车** | **彻底解决**（每事 `spawn` 独立子代理，两路 `research` 真并行） | 解决 | **失败** |
| **单事项跨多专席协同**（如收购既查外网案例又离线算表） | **天然支持**（专事会话本身是 `cabinet-general`，内部可先后 `spawn` 外联调研与断网财务，全收拢在同一专事内） | **断层**（断网专事无法外联，外联专事无法断网算表，且两者均无法建定时提醒/Goal） | 支持但串台 |
| **左栏整洁度** | **极高**（左栏只有客厅 + 活跃专事；专席子代理原生隐藏，页头 `ui-subagent` 可随时右栏分栏透视） | 中（专事与专席混排） | 假整洁 |
| **Lite-IFC 安全隔离** | **显著增强**（三档物理隔离全保留，污点严格锁在单事项边界内，Party 永不染收购；`delivery: 'caller'` 由 Host 强制包裹外部不可信数据） | 强（但失去跨席协作） | **存在跨事项污点传染** |
| **原生复用度（零造轮子）** | **极高**（吃透 `dsh-subagent`、`ui-subagent`、`ui-workspace`、`tool.call.toolview`、`session-reference`、`archive-admission`） | 中 | 低 |
| **实现风险点（必须先验！）** | 1. 需实测 `spawn(agentPreset)` 创建子代理时 `cabinet-host` 的 `agent/created` 识别 `seatId`（加载对应 `SOUL.md`/`MEMORY.md`/`authorizedDirs`/`cabinet_calc`）与 `taint.effective()` 的精确行为；<br/>2. 需实测子代理触发 `approval/asked` 时，DSH 原生 `ui-subagent` + `ui-workspace` 的审批橙点与跳转体验；<br/>3. 需防止模型在简单闲聊时过度乱建专事会话（分流阈值与防抖）。 | 无子代理验证成本，但产品天花板被物理档位锁死 | 方向错误 |

---

## 五、核心技术细节与表现细节深挖（动手前必须想清的 6 个细节点）

### 细节 1：`cabinet-host` 如何把 `seatId` 绑到原生 `spawn` 子代理上？

`dsh-subagent` 的 `startActivation` 支持调用方传入 **`childId?: SessionId`**（`subagent.zh.md:37`）！
这意味着：
1. Host 在调 `ctx.subagents.startActivation(...)` **之前**，先分配 `const childId = SessionId(...)` 并在内存注册表 `host.bindSubagentSeat(childId, targetSeat.id, matterId)`；
2. `startActivation` 内部创建子 Agent 并触发 `agent/created` 时，`cabinet-host` 同步查到 `childId → targetSeat.id`：
   - `systemPrompt` 自动注入该专席的 `SOUL.md` + `advisors/<seatId>/MEMORY.md` + `USER.md`（按密级过滤）+ 角色隔离提示；
   - `tools.guard`（`checkHardGuardSync`）自动按该专席的 `preset` 与 `authorizedDirs` 施加同步路径读围栏；
   - `verify-tool` 自动给 `cabinet-sealed` 子代理挂载离线 `cabinet_calc` + `verify_deliverable`！
3. **冷恢复保活**：只需把 `childId → { seatId, matterId }` 持久化在 `<cabinetHome>/shared/matters.json`（或 `dispatches.json`），进程重启后冷恢复查看历史子代理也能 100% 识别出其所属专席与权限边界，绝不碰 DSH `session.v*.jsonl`！

### 细节 2：同事项内多轮追问专席，是复用还是每次重开？

- **跨事项**：每个 `(matterId, seatId)` 绝对独立——Party 的 `research` 与 培训 的 `research` 是两个独立 `childId`，**真并行、0 串台**；
- **同事项内**：如果「收购决策框架」第 1 轮已 `spawn` 过 `finance` 子代理（`childId-fin-1`），第 2 轮主人把真实营收数字贴进「收购决策框架」请财务官接着算，Host 发现 `(matterId, 'finance')` 已有可继续子代理，直接通过原生 **`ctx.subagents.sendMessage(parentAgent, childId-fin-1, ...)`**（`subagent/README.zh.md:69`）续聊！**同事项上下文无缝接力，跨事项彻底物理隔离！**

### 细节 3：模型什么时候拆专事、什么时候留在客厅？（清晰三档分流律）

| 用户输入形态 | 正确动作 | 原因 |
|---|---|---|
| **L0 轻聊 / 单轮问答 / 记一条偏好 / 建一个简单提醒** | **留在客厅**直接回复 | 绝不搞“问句天气也建个新会话”的会话爆炸 |
| **一次/连续嘱咐 ≥2 件无关事项**（如 Party + 收购 + 培训） | **客厅秒拆 N 个独立专事**（调 `cabinet_open_matter` × N） | 客厅立刻交出 N 张状态跳转卡；各专事拿干净单事项简报并发开工，客厅永不被 3 篇长文淹没 |
| **单件明确的重事项 / 需后台调研出交付包 / 多轮深挖** | **拆出 1 个独立专事**（或用户已身处专事内则原地推进） | 后续 10 轮追问、交付物、Handoff Rail、日程提醒全收束在该专事内，办完一键归档 |

> **关键防错**：拆出专事时，**绝不使用 `sessionController.fork` 把包含 3 件事的客厅历史整段拷贝过去**（那样新会话一出生就带着另两件事的脏上下文！），而是由主理人提炼出**只属于该事项的干净 `brief`**（Clean Handoff），传入全新的专事根会话！

### 细节 4：客厅里怎么呈现“3 件事已拆走 + 进度追踪”？（表现细节）

1. **对话流原地卡片（原生 `tool.call.toolview`，`key: 'cabinet_open_matter'`）**：
   - 客厅里主理人收尾只需极短一句：“收到，3 件事已分别建好独立对话并行开工，哪件想先细看直接点进去就行：”
   - 紧接 3 张紧凑的 Grok-Bot 卡片（由客户端实时订阅 `/api/cabinet.state` 的 `matters[]` 驱动，不靠刷新）：
     - `[事] 收购决策框架` · `SEALED · 财务官执行中 ◉` → `[进入独立对话 →]`
     - `[事] 技术团队培训` · `EXT · 调研官执行中 ◉` → `[进入独立对话 →]`
     - `[事] 家庭 Party 方案` · `EXT · 调研官执行中 ◉` → `[进入独立对话 →]`
   - 某件完成后，卡片状态平滑翻为 `✓ 已交付 · 1 份文档` 并附 1 行核心结论，客厅**绝不自动追加 3 篇 300 字长文**！
2. **左栏原生体验**：
   - 置顶区：永远只有 `首 私人主理人`（客厅）；
   - 普通区：最新 3 行正是 `事 收购决策框架`、`事 技术团队培训`、`事 家庭 Party 方案`；谁在跑谁转圈、谁等审批谁亮橙点、谁先干完谁亮原生蓝点；
   - 悬停某专事行（`sidebar.session.row.hover`）：看到当前进展、参与专席、已产出交付物。
3. **专事会话内部**：
   - 顶栏有原生 `ui-subagent` 子代理徽标（点击可把财务官/调研官的隔离工作台在**右侧栏分栏打开**，实时看推演），右侧有 `← 回客厅`；
   - `进展与成果` 只展示**本事项自己的** Handoff Rail 与交付物（不再把收购、培训、Party 的交付物混在一张列表里！）；
   - `TA 记得的` 与 `✦ 记住这条` 继续无缝可用；办完后行菜单点「结案沉淀记忆并归档」，专事与名下子代理一并收起。

### 细节 5：与现有 V4 能力的平滑兼容（不推倒重来）

- **V4-S1 明/暗双态主题、`ui-chat` 减噪、`conversation.input.dock`、`hero.brand.mark`**：100% 保留复用；
- **V4-S2 分段 `⚡ 快答 \| 🧠 深想` + `🤝 请幕僚` + `✦ 记住这条` + Handoff Rail**：100% 保留，且 Handoff Rail 自动按当前专事 `matterId` 过滤，彻底不再串显示其他事项；
- **V4-S3 Routines + 原生 `dsh-goal`**：100% 保留，且每个专事会话本身是 `cabinet-general`，天然可用 `/goal` 持久推进一件事，定时 Routine 也可选择“每次触发新建专事”或“回客厅”；
- **V4-S4 `我的幕僚` 画廊 + 1v1 直连**：100% 保留（用户仍可随时直接 1v1 找财务官/调研官聊专项）。

### 细节 6：动手前建议先做 1 个 30 分钟最小验证（Spike / 原型探针）

正式立卡写业务代码前，最值得先做一项极小、高信息量的技术验证（单测 + 实机验证），确认 `vendor/dsh` 的 3 条真实运行假设：
1. Host 侧调用 `ctx.subagents.startActivation({ provider: 'spawn', childId, request: { parent, prompt, agentPreset: 'cabinet-sealed', maxDepth: 1 }, delivery: 'caller' })` 时，`agent/created` 能否准时拿到 `childId → seatId` 并挂载 `cabinet_calc` + 路径读围栏 + 专席 `SOUL.md`；
2. 子代理在执行中触发 `approval/asked` 时，父专事行在左栏是否原生亮橙点，以及 `ui-subagent` 页头打开右栏分栏能否直接批准；
3. `tool.call.toolview` 按 `key: 'cabinet_open_matter'` 注册的自定义卡片，在 DSH Web 端点击 `ctx.uiWorkspace.openSession(matterSessionId)` 跳转是否丝滑、零报错。

---

## 六、待拍板的 3 个方向问题（确认后再立 V5 收口卡）

1. **是否认可「两层原生拓扑」**：
   - 第 1 层（用户可见左栏）：**1 个置顶客厅（私人主理人）+ N 个一事一窗的专事根会话（`cabinet-general`）**；
   - 第 2 层（后台物理隔离专席）：**升级为 DSH 原生 `spawn(agentPreset)` 子代理**（左栏原生隐藏、同专席跨事项真并行不排队、页头 `ui-subagent` 可右栏分栏透视、归档自动联停）？
2. **客厅回流静音度**：专事完成后，客厅是「**只更新那张事项卡片状态 + 一行结论（零长文轰炸）**」，还是希望在客厅额外发一条简短汇总消息？
3. **默认何时自动拆专事**：是否同意「L0 闲聊/单句提醒留在客厅；≥2 件事交办或需派后台专席出交付包的重事项一律自动拆入独立专事会话」？
