---
topic: 主对话与子对话空间分离交互（方案 A+ 终版 · DSH-Native-First：薄壳左栏看板 + 全原生机制协同）
intent: 经 Owner 拍定并按「最大化复用 DSH 原生组件与机制、最小化自造轮子」精炼后的唯一终版 UX 与技术规范，供评审与直接驱动实施卡落地
---

# 方案 A+（DSH-Native 终版）：面向管理者的「无痛私人幕僚台」规范

> **版本定位**：经项目 Owner 按 **DSH-Native-First** 原则完成最终精炼的**唯一现行终版规范**（未选候选与初版草稿已清理并标记为已淘汰）。
> **可交互视觉/交互原型**：[proto-final-executive-ux.html](proto-final-executive-ux.html)（验证终版视觉气质、信息层级与管理者零摩擦体验）。
> **对应实施卡**：[261204-executive-ux-lobby-and-matter-brief.md](../../settled_issues/261204-executive-ux-lobby-and-matter-brief.md)（已结，2026-12-04）

---

## 一、两条顶层设计铁律

### 1.1 产品铁律：好用的 Agent 绝不教管理者理解 Agent
目标用户是**企业管理者与独立高管**，不是 Agent 工程师：
1. **一进门就知道跟谁说话**：永远只有一个大本营——**私人主理人**，直接开口，不必先选“要不要新会话”。
2. **一抬眼就知道哪几件事卡在我这里**：左栏不是按时间堆砌的聊天记录，而是按行动轻重排好的**手头的事（等你拍板 → 办理中 → 已交卷）**。
3. **拍板点两下完成，不强迫打字**：待决问题直接给带 `(推荐)` 预高亮的可点选项，3 秒拍板。
4. **看大事时屏幕宽敞、右手能核对原文**：点进事项即摊开暖纸底色的**事项活卷宗**，右栏完整留给**交付溯源核验与幕僚过程**，永不同屏塞两个聊天框。
5. **就算在主场随口说错地方，系统自己接住**：在私人主理人随口补充已有事项，系统自动转交并回一行轻回执，绝不教育用户。

### 1.2 工程铁律：DSH-Native-First（能借原生，绝不发明第二套）
本包只是 DSH 之上的**薄业务适配层**，绝不在原生机制外重造平行系统：
- **拍板交互** → 100% 吃原生 **`ui-user-questions`**（`ask_user_question` + `QuestionComposer`）；
- **窄屏布局与自动收左栏** → 100% 交给原生 **`ui-layout`**（`AppFrame`）；
- **幕僚状态与右栏透视** → 100% 吃原生 **`ui-subagent`**（`SubagentCatalogAction` / `SubagentHeaderLineage` + `subagentchat`）；
- **文件交付卡与打开预览** → 100% 吃原生 **`ui-deliverables`**（`present` + `PresentedFileCard` + `deliverables.file.actions`），仅叠加本包核心差异化的离线算术复算核验（`SourceLinkedReader`）；
- **归档、撤销、运行中保护与控件原语** → 100% 吃原生 **`ui-workspace`**（`archiveSession` / `pinSession`）+ **`@deepseek-ai/dsh-client-ui-primitives`**；
- **全仓仅保留一处极薄单槽阴影覆盖**：`sidebar.workspaces`（`priority: -10`，~180 行薄壳），且内部 100% 消费原生 `useSessions` / `useSessionStatus` / `useWorkspaces` / `uiWorkspace` / `ui-primitives`，卸载或 HMR 自动无缝回退原生 `WorkspaceBrowser`。

---

## 二、DSH-Native 瘦身总览（砍掉 5 处自造轮子）

| 能力域 | 早期原型设想（易演变成自造轮子） | 终版 DSH-Native 落点（已核 `vendor/dsh` 源码） | 减法收益 |
|---|---|---|---|
| **1. 可点选芯片拍板** | 扩展 `MatterPendingItem.options` + 在 `input.dock` 自画芯片拍板框架 | 直接用 `cabinet-general` 已挂载的 `@deepseek-ai/dsh-tool-ask-user` + `ui-user-questions`（[`QuestionComposer.tsx`](../../../vendor/dsh/packages/client/ui-user-questions/src/client/QuestionComposer.tsx)）：原生支持选项芯片、自动解析 `(推荐)` 预高亮、行内自定义、多题切换、跨刷新持久、`pendingInteraction` 侧栏联动与 `QuestionReplyView` 转录回放 | **零新 Schema、零自造拍板框**；主页事项卡通过原生 `userQuestions` 投影联动，旧 `README` `pendingItems` 仅保留轻量 `ui-primitives` 兼容 |
| **2. 窄屏开右栏自动收左栏** | 监听视口 `< 1160px` 手动操作 `ctx.layout` | [`ui-layout/AppFrame.tsx`](../../../vendor/dsh/packages/client/ui-layout/src/client/AppFrame.tsx) 已原生实现窄视口打开右栏自动折叠左栏与拖拽列宽解算 | **零自写布局联动代码** |
| **3. 事项顶栏幕僚过程透视** | 自画参与幕僚胶囊列表与下拉菜单 | [`ui-subagent/SubagentHeaderLineage.tsx`](../../../vendor/dsh/packages/client/ui-subagent/src/client/SubagentHeaderLineage.tsx) 已在 `conversation.session.header.actions` 原生提供 `SubagentCatalogAction`（实时 `StateDot` + 树形菜单 + 一键右侧分栏 `subagentchat`） | **零重画幕僚切换器**；我们在事项顶栏只增量挂 2 个原生 `Button`：`← 私人主理人`、`✓ 办完归档` |
| **4. 交付物文件卡与预览** | 维护独立文件卡样式与预览桥 | [`ui-deliverables`](../../../vendor/dsh/packages/client/ui-deliverables/src/client/index.ts) 原生提供 `present`、`PresentedFileCard`、行内文件链接点击预览与 `deliverables.file.actions` 扩展槽 | 常规文件全走原生；仅对严肃核验报告通过 `deliverables.file.actions` 与已有右栏单槽 `SourceLinkedReader` 叠加「离线复算溯源核验」 |
| **5. 归档、撤销 Toast 与基础控件** | 自建归档保护弹窗、自定义撤销条与手工 CSS 控件 | [`ui-workspace`](../../../vendor/dsh/packages/client/ui-workspace/src/client/index.ts) 原生提供 `archiveSession`（含运行中任务拒绝弹窗 + 原生撤销 Toast + 已归档筛选）与 `pinSession`；所有新 UI 统一经 `chrome/primitives.ts` 调 `@deepseek-ai/dsh-client-ui-primitives` | **视觉与深浅主题天然统一**，归档行为与 DSH 原生会话生命周期完全一致 |

---

## 三、终版空间与交互架构

```text
+--------------------+------------------------------------------+------------------------------+
| 左栏（薄壳行动看板） | 主画布（100% 原生 ui-chat + 双境视觉差）   | 右栏（原生 ui-sidebar-right） |
| sidebar.workspaces | data-dsha-surface="lobby" | "matter"     | 单槽复用，零多 Tab 堆积        |
+--------------------+------------------------------------------+------------------------------+
| [私人幕僚台]  [⇤]  | 境 1：私人主理人（纯白清净主场）          | 模式 A：交付溯源阅读器         |
| (点Logo永远回主场)  |  顶栏：私人主理人    [仅折叠左栏时补待拍板]|  · 离线算术复核表 + 原文行号   |
|                    |  对话流：                                |  · 搭配原生 documentpreview   |
| +----------------+ |   · 轻聊 / 晨报 / 事项卡（原地直达拍板） |                              |
| | 私人主理人      | |   · 随口补充已有事项的静默转交回执       | 模式 B：原生幕僚透视           |
| | 随时吩咐·起点   | |  input.dock（清退事项重复告警，无事 0px）：|  · 100% 复用 ui-subagent 的   |
| +----------------+ |   📥 桌台新文件 / 💡 记住一条偏好？      |    subagentchat 右栏分栏      |
|                    |  原生 Composer：直接说任何事，或拖入文件… |                              |
| 手头的事（按原生    |                                          |                              |
| 状态实时分桶）      | 境 2：事项活卷宗（暖纸桌垫 + 明确返回）   |                              |
|  🟠 等你拍板 (N)   |  顶栏：[← 私人主理人] 标题 [原生幕僚] [✓归档]|                           |
|  🔵 办理中 (N)     |  原生标签：讨论 | 卷宗与成果 | 相关记忆   |                              |
|  🟢 已交卷 (N)     |  讨论流：宽敞原生 ui-chat + 原生 present卡|                              |
|  ▸ 已归档 (N)      |  拍板态：原生 QuestionComposer 芯片接管！ |                              |
|                    |  输入框：给「XX」补充意见或批示…         |                              |
| footer.action：    |                                          |                              |
| [记忆] [规矩] [幕僚]|                                          |                              |
| [设置]（原生）      |                                          |                              |
+--------------------+------------------------------------------+------------------------------+
```

### 3.1 左栏薄壳行动看板（唯一阴影覆盖，~180 行）
- **为什么保留这唯一一处薄壳**：`ui-workspace` 原生 `WorkspaceBrowser` 只支持「按工作区 / 单列表」排布，不支持管理者最核心的「**等你拍板 → 办理中 → 已交卷**」行动优先级分桶与「**私人主理人永驻大锚点**」。
- **如何做到极薄且 100% 借原生**：
  - 仅以 `priority: -10` 注册 `sidebar.workspaces`，**绝不重声明** `ui-workspace` 的子槽名（无冲突，HMR/卸载自动回退原生 `WorkspaceBrowser`）；
  - 直接消费 DSH 全局标准 Hook（已核 [`ui-session/src/client/index.ts`](../../../vendor/dsh/packages/client/ui-session/src/client/index.ts#L157-L164) 与 [`ui-workspace/src/client/index.ts`](../../../vendor/dsh/packages/client/ui-workspace/src/client/index.ts#L72-L77)）：`useSessions`、`useSessionStatus`、`useWorkspaces`、`usePanelInfo`，叠加 `CabinetClientStore` 业务元数据；
  - **状态分桶优先认原生信号**：
    - `等你拍板`：`status.pendingInteraction !== undefined`（原生 `ask_user_question` / `approval`）或事项 `awaiting === true`；
    - `办理中`：`status.running === true` 或 `runningSubagentCount > 0` 或事项 `active`；
    - `已交卷`：事项 `delivered` / `status.completed === true`；
    - `已归档`：默认折叠（直接复用 `uiWorkspace.unarchiveSession` 重新打开）；
  - 后台专席（财 / 研 / 文）通过 Layer 2 原生 `subagent` 运行，天然不进入左栏根会话列表；1v1 专席入口收敛于底部「幕僚」面板。
- **底部工具栏与顶部防偏**：
  - `记忆` / `规矩` / `幕僚` 迁入原生 `sidebar.footer.action`（紧贴原生 `sidebar.settings` 上方），撤销 `sidebar.panellist` 重复入口；
  - Web 端拦截 `sidebar.brand.*` 点击（`stopPropagation` + `preventDefault` → `openPrimaryAssistant`），让点左上角 Logo **永远回到「私人主理人」**；作用域 CSS 隐藏 `.newSession`（`⊕ 新会话`），完整保留 `ui-sidebar`（Gate 3 绿）与原生 60px 折叠轨。

### 3.2 主画布双境、单点提醒与去黑话
- **零 DOM 劫持双境切换**：依托 `ConversationContent.tsx`（L194）原生 `data-conversation-session={sessionId}`，客户端同步根态 `data-dsha-surface="lobby" | "matter"`，纯 CSS 提供暖纸桌垫底色、2px 顶缘细线与事项输入框焦点色，**100% 保留原生 `ui-chat` 全部能力**（附件、流式输出、快捷键、slash 命令、无障碍、HMR）。
- **事项顶栏增量挂件**（不阴影覆盖 `conversation.header`）：
  - `conversation.session.header.actions`：挂 `← 私人主理人` 原生 `Button`（靠左紧邻标题）；原生 `ui-subagent` 的 `SubagentCatalogAction` 自动紧随其后；
  - `conversation.session.header.utilities`：事项态挂 `✓ 办完归档` 原生 `Button`（调用 `closeMatter` 并联动 `uiWorkspace.archiveSession`）；主场态保持清净，**仅当左栏折叠为图标轨时**补显 `🟠 N 件等你拍板` 兜底胶囊（单点提醒原则）。
- **主场 `conversation.input.dock` 降噪**：彻底移除重复播报待拍板事项的浮条，仅承接**非事项类临时轻确认**（桌台收件箱新文件、待确认记忆提议/冲突），无事时稳定归零为 `0px`。
- **界面文案守则（主视图零 Agent 黑话）**：
  - 禁用：`主对话` / `子对话` / `独立专事` / `专项工作舱` / `隔离区` / `工作区` / `首·事·话·财` / `SEALED·EXT·COORD` / `⊕ 新会话` / `＋ 派新事`；
  - 统一：`私人主理人` / `手头的事`（`等你拍板` · `办理中` · `已交卷` · `已归档`）/ `交付核验` / `幕僚`（`离线核算` · `公网查证` · `综合协调`）。

### 3.3 原生拍板、静默立项与主场随口转交
- **原生拍板**：在 `cabinet-general` Skill/Prompt 中明确——需要管理者在 2–3 个选项间拍板时优先调用原生 **`ask_user_question`**（首选项推荐项带 `(推荐)` 后缀，由原生 `QuestionComposer` 自动预高亮）；主页事项卡支持直接查看/答复该事项活跃的原生 `userQuestions` 投影（兼顾旧 `README.md` 解析 `pendingItems` 的轻兜底）。
- **静默立项**：主理人通过 `cabinet_open_matter` 拆出重事项时，不自动弹开覆盖窗或劈屏抢焦点，仅在主页流里落一张清爽事项卡 + 左栏「办理中」柔和显现。
- **主场随口转交**：主理人 Prompt 明确路由规则——当用户在「私人主理人」随口补充某件活跃事项的需求（如“对了，周末烧烤多加两斤大虾”），不反问、不重复立新事项，直接转交更新该活跃事项并在主页返回简洁一行回执（附直达卷宗链接）。

---

## 四、已淘汰方案归档说明（不再作为实施参考）

| 候选方案 | 状态 | 淘汰原因 |
|---|---|---|
| **方案 A（v1 初版：中栏主对话 + 右侧子对话抽屉）** | **已淘汰** | 同屏双聊天框 + 双输入框在 13–15 寸屏严重挤压；右栏被子对话占满后与 `SourceLinkedReader` / `subagentchat` 冲突；充斥技术黑话与 5 处重复橙灯告警；自动弹抽屉惊吓用户 |
| **方案 A+ 早期自造版（自建 `MatterPendingItem.options` 拍板框 + 自写窄屏收轨 + 自画幕僚胶囊）** | **已淘汰** | 在 DSH 已有原生 `ui-user-questions`、`ui-layout`、`ui-subagent`、`ui-deliverables` 之外重复造轮子，增加跨版本升级成本；已全部收归本 DSH-Native 终版 |
| **方案 B（树状挂靠 + 沉浸房间）** | **已淘汰** | 左栏树状连线在多事项场景下扫读效率低于按行动优先级分组的看板 |
| **方案 C（零列表极简胶囊台）** | **已淘汰** | 取消左侧列表改顶部横向胶囊，活跃事项 ≥ 4 件时扫读与回溯效率骤降 |

---

## 五、DSH 原生落点与 3 个精简垂直切片（对应实施卡）

本终版已落入 [261204-executive-ux-lobby-and-matter-brief.md](../../settled_issues/261204-executive-ux-lobby-and-matter-brief.md)（已结，2026-12-04），按 **3 个精简垂直切片** 推进（全程零碰 `vendor/dsh`、Gate 1–16 全绿）：

1. **Slice 1 · 左栏薄壳行动看板与入口收口**：`sidebar.workspaces`（`priority: -10` ~180 行薄壳，消费原生 hooks/services/primitives）+ `sidebar.footer.action`（记忆/规矩/幕僚）+ Brand 安全回主场 + 隐藏 `⊕ 新会话` + DSH 五级测试台阶。
2. **Slice 2 · 主画布暖纸双境、单点降噪与原生顶栏/交付接通**：`data-dsha-surface` 暖纸卷宗视觉 + 增量挂 `← 私人主理人` / `✓ 办完归档`（联动原生 `uiWorkspace.archiveSession`）+ 复用原生 `ui-subagent` 与 `ui-deliverables`（叠加 `SourceLinkedReader` 单槽复用）+ 主场 `ambient-dock` 降噪与折叠左栏兜底胶囊 + 全视图去黑话。
3. **Slice 3 · 原生 `ui-user-questions` 拍板、静默立项与主场随口转交**：Prompt/Skill 收口到原生 `ask_user_question`（`(推荐)`）与随口转交回执 + 主页事项卡桥接原生 `userQuestions` 投影 + 契约/既有 note 同步 + 1440px/1280px 浅深双态实机 CDP 验收。
