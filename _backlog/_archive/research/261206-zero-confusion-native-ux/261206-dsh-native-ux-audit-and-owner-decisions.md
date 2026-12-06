---
topic: V5.5 零困惑原生桌面 UX：DSH 原生暴露面实证盘点、对话流降噪与 UX/UI Owner 拍板
intent: 沿用 V1→V5 真实演进序列定名 V5.5，完成 P0–P3 共 18 项暴露面实证盘点、7 条 Owner 拍板、上游不可改边界诚实声明与门禁余量核验
---

# V5.5 零困惑原生桌面 UX：实证盘点与 UX/UI Owner 拍板

> **目标边界**：本轮仅做实证研究、自审修正、架构边界核验与交互式高保真 HTML 设计稿沉淀（见同目录 [prototype-target-ui.html](prototype-target-ui.html)），**不改动任何产品源码与 `vendor/dsh`**。后续落地需先由人类拍板并在 `_backlog/issues/` 立卡推进。

---

## 一、历史版本脉络与 V5.5 定位

经核查仓内 `git log`、[`docs/architecture.md`](../../../../docs/architecture.md)、[`docs/contracts/product.md`](../../../../docs/contracts/product.md) 与 [`notes/implemented/`](../../../../notes/implemented/AGENTS.md)，本仓产品演进沿用以下真实序列：

| 版本 | 核心定位 | 标志性跃迁 |
|---|---|---|
| **V1（已否决）** | 外置独立服务与自绘外壳 | 证伪并撤回（见 [V1 Pivot 否决说明](../../../../notes/rejected/architecture/2026-11-27-v1-pivot.md)） |
| **V2** | 零耦合纯核与三档物理隔离 | `cabinet-core` + `cabinet-general` / `cabinet-external` / `cabinet-sealed` 切代 |
| **V3** | 前台唯一主理人与异步回流 | Day-0 单人格收单、无菌工作台 `.cabinet-desk`、Lite-IFC 围栏 |
| **V3.5** | 首轮去工程师外壳 | 禁用 `ui-trajectory` / `ui-open-in-app` / `ui-brand-official`，加入伴随视图与 `快答/深想` |
| **V4** | 双态主题与对话流初降噪 | `ui-chat` 设 `transcriptView: standard`、`performanceUsage: compact` |
| **V5** | 多事项暖纸卷宗与 DSH 原生协同 | 左栏 `priority: -10` 薄壳行动看板、原生 `ui-subagent` / `ui-user-questions` / `ui-deliverables` |
| **V5.5（本次目标）** | **零困惑极致原生 UX 收口** | 在不推翻 V5 架构前提下，**清干净残余 DSH 工程暴露面、对话流工具刷屏与自家重复入口** |

作为 UX/UI Owner，V5.5 坚持三条体验铁律与一条诚实工程红线：
1. **一件事只给一个入口**：全局记忆、流程定时、当前成果、局部上下文彻底正交；同一能力绝不在界面摆两套互相打架的控件。
2. **每个可见选择必用人话讲清后果**：隐藏模型/系统内部术语（`PTC`、`Session Log`、`low/high effort`、`作用域/置信度`、`席位 ID`），让高管日常 80% 视线落在结论、事项卡与拍板芯片上。
3. **点界面任何按钮绝不掉出幕僚台**：封堵绕过主理人与事项看板、生造孤儿 `ephemeral` 会话的全部原生逃逸口。
4. **DSH-Native-First + 诚实边界**：绝不修改 `vendor/dsh`；优先声明式禁用独立 UI 插件与走官方替换槽，无法在适配层零黑魔法消除的上游限制**如实标明边界**，不在原型里画虚假效果。

---

## 二、全界面暴露面实证盘点（P0–P3 共 18 项）

基于 `pnpm dsh --profile dev --dump-config` 真实组合与浏览器源码逐行对照，盘点出 **18 项**真实存在的困惑源：

### P0 · 挂在主路径上、点错直接破坏心智或隔离的“危险选择”（4 项）

| # | 用户实际看到什么 | 出现在哪 | 为什么会困惑 / 引发什么后果 | 一手源码定位 |
|---|---|---|---|---|
| **1** | **`工作区内修改 ▾`**（含 `仅可查看` / `工作区内修改` / `完全权限` / **`自动审查 [EXP]`**；确认弹窗出现 *“无沙箱运行；PTC 内层调用”*、*“外部命令”*） | 每条对话输入框左下角 + `/permission` + 设置→通用 | 幕僚台已通过三档物理隔离 + 授权目录 + 席位 `fsMode` 兜底且默认无 Shell。用户既看不懂这套开关与三档密级的关系，点 `完全权限` 恐吓极强，点 `仅可查看` 又导致无法写入交付物。 | `ui-permission`（[`PermissionSelect.tsx`](../../../../vendor/dsh/packages/client/ui-permission-presets/src/client/PermissionSelect.tsx) · [`locales.ts`](../../../../vendor/dsh/packages/client/ui-permission-presets/src/client/locales.ts)） |
| **2** | **`综合协调档 · General ▾`**（可下拉改选 `情报外联档` / `内密核算档`）+ 顶栏重复预设徽章 + 设置 **`Agent 预设`** 页（文案仍写 *“日常任务用「标准模式」，扩展 DSH 能力用「创造模式」”*，支持 **`设为新任务默认`** 与 **`查看配置`**） | 首页空白态 Hero + 会话顶栏 + 设置独立 Tab | ① 诱导用户误把主理人切成 `情报外联档` / `内密核算档`，破坏主理人契约；② 在设置改默认预设会令后续新分话题/事项全部缺工具；③ 推销已被禁用的“标准/创造模式”，自相矛盾。 | `ui-agent-preset`（[`index.ts`](../../../../vendor/dsh/packages/client/ui-agent-preset/src/client/index.ts) · [`AgentPresetSeat.tsx`](../../../../vendor/dsh/packages/client/ui-agent-preset/src/client/AgentPresetSeat.tsx) · [`locales.ts`](../../../../vendor/dsh/packages/client/ui-agent-preset/src/client/locales.ts)） |
| **3** | **首页 `WorkspaceChip`（选工作区 / 添加工作区）** + 空白页占位词 *“描述你想要构建的内容, / 调用指令, @ 文件或对话”* | 空白主场 / 空白专席 Hero 正中央 | 用户一点“添加工作区”选任意文件夹，立刻掉进脱离幕僚台的孤儿 `ephemeral` 会话；“构建的内容”仍是写代码工具的腔调。 | [`ConversationContent.tsx`](../../../../vendor/dsh/packages/client/ui-conversation/src/client/skeleton/ConversationContent.tsx#L110-L135) · [`WorkspacePicker.tsx`](../../../../vendor/dsh/packages/client/ui-workspace/src/client/WorkspacePicker.tsx) · [`locales.ts`](../../../../vendor/dsh/packages/client/ui-conversation/src/client/locales.ts#L23) |
| **4** | **左栏最顶部的 `自动化任务`**（排在 `私人主理人` 之上），且页面 **`新建`** 按钮直接调 `ctx.uiWorkspace.startSession()` | 左栏顶部 `sidebar.panellist` + 自动化任务页 | ① 与左栏底部 `规矩` 形成双入口心智分裂；② 点 `新建` 直接绕开 `+ 新会话` 拦截，制造孤儿空白会话；③ 暴露 `Cron 表达式`、`IANA 时区`、`任务 ID`。 | `ui-schedule`（[`index.ts`](../../../../vendor/dsh/packages/client/ui-schedule/src/client/index.ts#L175-L184) · [`task-manager-locales.ts`](../../../../vendor/dsh/packages/client/ui-schedule/src/client/task-manager-locales.ts)） |

### P1 · 用户每天 80% 视线停留的高频噪音与决策冲突（6 项）

| # | 用户实际看到什么 | 出现在哪 | 为什么会困惑 | 一手源码定位 |
|---|---|---|---|---|
| **5** | **对话正文工具调用刷屏**：`ui-chat` 当前为 `transcriptView: standard`，每轮回答前刷出一串 `查找文件`、`读取`、`正在加载 skill`、`cabinet_ask`、`verify_deliverable` | 主画布对话正文（最高频视线区） | 比边角控件更频繁地把高管拉回“我在用工程师调试工具”的体感，淹没结论、事项卡与交付卡。 | [`cordis.patch.yml`](../../../../packages/dsh-smart-assistant/cordis.patch.yml#L348-L352) · [`transcript-view.ts`](../../../../vendor/dsh/packages/client/ui-chat/src/client/transcript-view.ts) |
| **6** | **双套“思考深度”同框与 `medium` 映射失真**：左侧 `快答 / 深想`（tooltip 带 `(low effort)` / `(high effort)`）vs 右侧 `模型名 · Low ▾`（菜单含 `Off/Low/Medium/High/Max`） | 输入框底部左右两侧 | 两套控件同时控制同一件事；且 `effortToHigh` 将 `medium` 折成 `false`（亮“快答”），用户在右侧选 `Medium` 却见左边亮“快答”，直接以为界面出 Bug。 | [`composer-controls.ts`](../../../../packages/dsh-smart-assistant/src/client/composer-controls.ts#L24-L135) · [`ModelSelect.tsx`](../../../../vendor/dsh/packages/client/ui-model-selection/src/client/ModelSelect.tsx#L507-L523) |
| **7** | **`上下文已用 XX%` 圆环（`ContextMeter`）**，点开展示 `系统提示词 / 工具定义 / 对话消息` Token | 输入框正下方 | 暴露提示词与工具定义 Token 构成，普通管理者看不懂也无法处理，徒增焦虑。 | [`ContextMeter.tsx`](../../../../vendor/dsh/packages/client/ui-conversation/src/client/skeleton/ContextMeter.tsx) |
| **8** | **`+` / `/` 指令菜单 11 项大杂烩**：混杂 `/skill`（展开为 **13 个全英文 slug** 如 `workspace-discovery`、`memory-hygiene`）、`/goal`（弹出第四套“长程目标” `GoalBar`: `edit/pause/resume/clear`）、`/compact`（三档预设内嵌的手动压缩旧历史）、`/feedback`、`/export`、`/permission`、`/cabinet-diagnostics` | 点击输入框 `+` 或输入 `/` | 用户只想传文件或请幕僚，却撞见 13 个英文 slug、第四套目标工作流、手动上下文压缩与内部诊断命令。 | [`ui-skill/index.ts`](../../../../vendor/dsh/packages/client/ui-skill/src/client/index.ts#L167-L185) · [`ui-goal/index.ts`](../../../../vendor/dsh/packages/client/ui-goal/src/client/index.ts) · [`cordis.patch.yml`](../../../../packages/dsh-smart-assistant/cordis.patch.yml#L72-L117) · [`diagnostics-command.ts`](../../../../packages/dsh-smart-assistant/src/host/diagnostics-command.ts#L195) |
| **9** | **`@` 引用菜单（`ui-reference`）暴露底层词与子代理会话** | 输入 `@` 时弹出 | 可引用底层 `子智能体` 会话与工作区原始文件路径（仅在不影响附件引用的前提下需认知边界）。 | [`ui-reference/index.ts`](../../../../vendor/dsh/packages/client/ui-reference/src/client/index.ts#L106-L126) |
| **10** | **顶栏与工具行里的原生工程师词**：`N 个子智能体`、`tok`、`正在加载 skill`、`运行命令` | 事项顶栏 + 展开的工具行 | 与“幕僚 / 专席”叙事存在词表双轨（在 `compact` 折叠后高频部分基本消失）。 | [`ui-subagent/locales.ts`](../../../../vendor/dsh/packages/client/ui-subagent/src/client/locales.ts) · [`ui-skill/locales.ts`](../../../../vendor/dsh/packages/client/ui-skill/src/client/locales.ts) |

### P2 · 点进次级界面（设置、右栏）时瞬间“出戏”的开发者面（3 项）

| # | 用户实际看到什么 | 出现在哪 | 为什么会困惑 / 有风险 | 一手源码定位 |
|---|---|---|---|---|
| **11** | **设置 → `内置插件` 全家桶**：`终端`、`Agent 循环`、`子智能体`、`网页搜索`、`插件清单`（几十个 `@deepseek-ai/dsh-*` 包） | 设置弹窗左侧导航 | 左栏插件市场已禁，设置里却还留着整套开发者插件清单与 `Agent 循环` 并行数设置。 | `ui-settings-plugins`（[`PluginsSettingsSection.tsx`](../../../../vendor/dsh/packages/client/ui-settings-plugins/src/client/PluginsSettingsSection.tsx)）+ 5 个子配置插件 |
| **12** | **设置 → `通用设置` 工程师遗留**：顶部 **`打开配置文件`**、**`显示代码工作视图`**、**`权限`**、**`快捷键`**（列出被拦截热键）、**`上传 Session Log`**（保留项实为：外观、语言、工作步骤展示/收起时机、性能与用量、网页链接打开方式、繁忙时回车行为、当前版本） | 设置弹窗 | 误改 YAML 配置文件易致崩；`显示代码工作视图` 名不副实；照着快捷键列表按会触发警告 Toast；`Session Log` 为工程术语。 | [`SettingsRoot.tsx`](../../../../vendor/dsh/packages/client/ui-settings-general/src/client/SettingsRoot.tsx) · [`SettingsDocumentAction.tsx`](../../../../vendor/dsh/packages/client/ui-settings-general/src/client/SettingsDocumentAction.tsx) · [`DeveloperToolsRow.tsx`](../../../../vendor/dsh/packages/client/ui-settings-general/src/client/DeveloperToolsRow.tsx) · `ui-shortcuts` · `ui-settings-session-log` |
| **13** | **右栏空态起始页**：空指南针 + 唯一卡片 `工作区文件` | 展开右栏且未打开交付物 | 点开直接面对 `.cabinet-desk`、`verification.json` 等原始目录树，不知与成果卡关系。 | [`GuideBody.tsx`](../../../../vendor/dsh/packages/client/ui-sidebar-right/src/client/tabs/guide/GuideBody.tsx#L129-L171) |

### P3 · 刀刃向内：自家 UI 的重复入口与工程味残留（5 项）

| # | 位置 | 现状 | 问题 |
|---|---|---|---|
| **14** | **交付物 5 处多头入口** | 分别出现在：对话卡、会话顶栏 `进展与成果`、建议的右栏 `成果速览`、左栏 `记忆 → 交付文档`、`幕僚 → 高级设置 → 交付物` | 入口过多导致心智发散。 |
| **15** | **记忆 3 处多头入口** | 分别出现在：会话顶栏 `TA 记得的`、左栏底部 `记忆`、`幕僚 → 高级设置 → 档案与冲突` | 客厅主线顶栏再放 `TA 记得的 / 进展与成果` 与左栏大盘重名，用户分不清是不是两套数据。 |
| **16** | **我的幕僚 → 新增/编辑席位**（[`cabinet-panel.ts`](../../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts#L184-L203)） | 平铺 14 个工程字段（`席位 ID`、十六进制色值、`canConsult`、`skills`、`skillMode`、`fsMode`、`reasoningEffort`） | 非技术用户只想加“法务顾问”，看到 14 个字段立刻劝退。 |
| **17** | **规矩 → 新建规则与卡片**（[`routines-panel.ts`](../../../../packages/dsh-smart-assistant/src/client/routines-panel.ts#L46-L56)） | 强制手填英文 `规则 ID`，卡片挂 `/routine <id>` 命令行标签 | 手填 slug 与命令行标签偏极客。 |
| **18** | **记忆与成果 → 记忆条目行**（[`memory-hub-panel.ts`](../../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts#L109)） | 主列表直接露出 `作用域 xxx`、`置信 85%`、`复审 xxx` | 模型元数据挤占注意力，应折叠进「为什么记这个」。 |

---

## 三、V5.5 七条 UX/UI Owner 拍板（含诚实边界声明）

### 拍板 1：禁用 `ui-permission`、`ui-agent-preset`、`ui-plan`
- 实查三者均零下游 client service 依赖；禁用后宿主 `sandbox-policy`、三档物理隔离与 `agent-preset-registry` 100% 照常工作，一次清除 `工作区内修改 / 自动审查 [EXP]`、首页预设下拉、顶栏重复标签、设置 `Agent 预设` 与 `/permission`。

### 拍板 2：输入栏单轨化 + 诚实对待 `ModelSelect` 原生两级菜单
- **左侧**：改名为 **`日常快答 / 深度研判`**（去除 tooltip 中的 `(low effort)` / `(high effort)` 英文后缀），明确传达行为差异：快答响应快且不滥建文件；深度研判开启高推理并结构化拆解分工。
- **右侧**：保留 `ui-model-selection`（因 `ui-settings-models` 仅配 Key 不切当前会话模型，且本仓 `syncDepthToNative` 与缺 Key 阻断恢复均依赖 `ctx.modelDirectories`），外部按钮静默隐藏 `· Low` 尾巴；隐藏输入栏下方 `ContextMeter` 百分比圆环。
- **诚实边界与同步修复**：实查 [`ModelSelect.tsx`](../../../../vendor/dsh/packages/client/ui-model-selection/src/client/ModelSelect.tsx#L507-L523)，点击模型按钮后仍会弹出 DSH 原生两级菜单（`模型 >` 与 `思考力度 >`），无法在不替换或改写上游源码的情况下移除第二行。因此必须同时修复 [`composer-controls.ts`](../../../../packages/dsh-smart-assistant/src/client/composer-controls.ts#L24-L25) 中 `medium` 错折成“快答”的映射 bug（改为 `off/low` → 日常快答，`medium/high/max` → 深度研判），保证哪怕用户点开二级菜单也不会出现状态打架。

### 拍板 3：`+` / `/` 菜单彻底净化到 3–4 条纯人话业务命令
在原有禁用 `session-log-download`（`/export`）与 `/cabinet-diagnostics`（移至 dev-only）的基础上，**补砍 4 项漏网工程指令**：
1. 禁用 `ui-skill`（砍掉 `/` 中的 13 个英文 slug；宿主 `tool-skill` 与 `<available_skills>` 照常给模型注入技能能力，完全不影响功能）；
2. 禁用 `command-goal`、`tool-goal` 与 `ui-goal`（消灭与事项/规矩/承诺打架的第四套工作流）；
3. 三档预设移除 `command-compact`（后台已有 `compaction-basic` 自动上下文压缩，不让用户手敲 `/compact`）；
4. 禁用 `command-feedback`（去掉研发反馈指令）。
- **净化结果**：用户点 `+` 或敲 `/` 只剩纯人话业务指令：**`添加文件（/file）`、`指定协作幕僚（/ask）`、`常规流程与定时（/routine）`、`切换模型（/model）`**。

### 拍板 4：对话正文全面降噪——`ui-chat` 默认切为 `transcriptView: compact`
- 将 [`cordis.patch.yml`](../../../../packages/dsh-smart-assistant/cordis.patch.yml#L348-L352) 中的 `ui-chat` 默认配置从 `transcriptView: standard` 升级为 **`transcriptView: compact`**（配合既有的 `performanceUsage: compact`）。
- 效果：用户 80% 视线停留的对话流将默认静默折叠底层工具调用过程（仍支持点击展开，并在设置里可选切换），只突出结论、事项卡、交付卡与拍板芯片，直接抹平最频繁的工程师终端观感。

### 拍板 5：消灭左栏双入口——撤掉顶部 `自动化任务`，统一归口进「规矩」
- 保留 `ui-schedule` 原生调度与右栏 `ScheduleTaskTab` 详情能力，但隐去其在左栏最顶部 `sidebar.panellist` 的入口，让 **`私人主理人`** 成为左栏最顶部绝对第一锚点；
- 「规矩」页统一承接「常驻流程规则」与「主理人设定的定时提醒」，点击定时提醒直接呼出右栏 `ScheduleTaskTab` 详情（彻底绕开 `TaskManagerPage` 中会调用 `ctx.uiWorkspace.startSession()` 的 `新建` 逃逸口）。

### 拍板 6：设置弹窗收口为纯净双栏，并采用稳健的 DOM 隐藏锚点
- 默认禁用 8 个纯开发者设置插件：`ui-settings-plugins`、`ui-settings-plugin-inventory`、`ui-settings-shell`、`ui-settings-agent-loop`、`ui-settings-subagent`、`ui-settings-web-search`、`ui-shortcuts`（**保留底层 `shortcuts` 服务**，热键照常生效）、`ui-settings-session-log`。
- `通用设置` 收口方案（实证 DOM 对齐）：
  - **`打开配置文件`**：独自位于 `[data-slot="settings.action"]`，可零 `[class*=]` 稳定精确隐藏；
  - **`显示代码工作视图`**：无独立 `data-id`，使用语义无障碍选择器 `:has([aria-label="显示代码工作视图"], [aria-label="Show coding view"])` 精确隐藏（绝不用脆弱的 `:nth-child`），并配客户端单测锁定；
  - **诚实列出真实保留项**：`外观主题`、`字体大小`、`界面语言`、`工作步骤展示（默认简洁）`、`工作步骤收起时机`、`性能与用量`、`网页链接打开方式`、`繁忙时的发送行为`、`当前版本`。

### 拍板 7：刀刃向内正交化 + 诚实声明不可改上游边界
- **三域信息架构彻底正交**：
  - **左栏底部（`记忆 / 规矩 / 幕僚`）** = **全局资产唯一入口**；
  - **右栏（`成果速览` ↔ `溯源阅读器`）** = **当前对话正式成果唯一入口**（通过 DSH 官方 `sidebar.right.tab.guide` chain 槽替换冷指南针 + 裸文件树，底部保留「浏览原始文件」次级链接）；
  - **对话顶栏** = 仅保留**当前事项 / 专席的局部视角**：客厅主线不再重复展示与左栏/记忆中心重名的全局大盘 Tab；`我的幕僚 → 高级设置` 移除重复的「档案与冲突」「交付物」子 Tab，只保留工作台搬家、原始文件兜底与安全审计。
- **自家表单渐进披露**：新增幕僚 3 项大白话必填（名称、职责、3 选 1 安全档位卡）+ 折叠高级权限；新建规矩自动生成 slug 且去 `/routine <id>` 标签；记忆条目默认只显来源徽章，模型元数据进「为什么记这个」展开态。
- **两处上游边界诚实声明**（不碰 `vendor/dsh` 铁律）：
  1. `WorkspaceChip` 隐藏必须带 `:has(.dsha-hero-wrap)` 条件限定，确保冷启动 `inert` 态工作区未就绪时仍保留兜底交互，绝不锁死输入框；
  2. 空白首页原生占位词 `placeholder.hero`（“描述你想要构建的内容…”）属于 `vendor/dsh` `ui-conversation` 字典且已否决篡改 `ctx.locale` / CSS 伪元素替字（见 [并行外壳否决 note](../../../../notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md)），V5.5 诚实保留并登记为上游反馈需求（若未来上游开放 `placeholder` 槽位或配置即行迁移）。

---

## 四、Before vs After 全界面对照表

| 界面区域 | V5 现状 | V5.5 目标态 |
|---|---|---|
| **左栏** | 顶部 `自动化任务` 压在 `私人主理人` 头上 | **品牌 → 私人主理人 → 手头的事 → 底部 记忆/规矩/幕僚 → 设置** |
| **空白首页** | `工作区目录 ▾` + `综合协调档 ▾` 双下拉 | 条件隐去 `WorkspaceChip` 与预设下拉，**零逃逸暗门**（占位词如实标注上游边界） |
| **对话正文** | `transcriptView: standard` 刷屏工具调用 | **`transcriptView: compact`**，结论、事项卡与拍板芯片为核心 |
| **输入栏** | `[+] [工作区内修改 ▾] [快答\|深想] [幕僚 ▾] … [模型 Low ▾] [↑]` + `12%` 环 | `[+] [日常快答\|深度研判] [幕僚：自动 ▾] … [模型 ▾] [↑]`，且修好 `medium` 同步 |
| **`+` / `/` 菜单** | 11 项杂烩（含 `/goal`、`/compact`、`/permission`、`/export`、13 个英文 `/skill`、`/cabinet-diagnostics`） | **仅 3–4 条纯人话业务命令**（`/file`、`/ask`、`/routine`、`/model`） |
| **顶栏与正交分工** | 客厅与 `我的幕僚 → 高级设置` 重复挂全局交付/记忆 | 三域正交：左栏全局、右栏当前成果、事项局部聚焦 |
| **设置弹窗** | 4–5 大 Tab + `打开配置文件` + `显示代码工作视图` + `权限` + `快捷键` + `Session Log` | **「通用设置 + 模型」** 纯净消费级双栏 |
| **右栏空态与表单** | 空指南针 + 裸目录树；14 字段平铺表单 | **「成果速览」接管空态 + 3 项大白话渐进披露表单** |

---

## 五、门禁与合规核验（依据 `docs/policy.md`）

1. **Gate 3 & Gate 5**：零碰 `vendor/dsh`；保留原生 `ui-sidebar`。
2. **Gate 8 Override 台账**：本轮新增禁用的独立插件均在 `vendor/dsh` 发布闭包内（`ui-permission`、`ui-agent-preset`、`ui-plan`、`ui-skill`、`command-goal`、`tool-goal`、`ui-goal`、`command-compact`、`command-feedback`、`session-log-download`、`ui-settings-plugins`、`ui-settings-plugin-inventory`、`ui-settings-shell`、`ui-settings-agent-loop`、`ui-settings-subagent`、`ui-settings-web-search`、`ui-shortcuts`、`ui-settings-session-log`），加 `ui-chat.transcriptView: compact`，须同步登记入 [`docs/contracts/product.md`](../../../../docs/contracts/product.md) 并保持 `headless.patch.yml` 一致性（如 `command-compact`、`command-goal` 需同步三档预设）。
3. **Gate 7b 精确余量**：
   - `theme-styles.ts` 当前 `[class*=]` 为 **15 / 23**（余 8 条），条件隐藏 `WorkspaceChip`、模型 `triggerEffort`、`ContextMeter` 等新增约 4–5 条仍在安全帽内；
   - `theme-styles.ts` 当前 `!important` 代码计数为 **20 / 20**（触顶），新增规则严格 **0 个 `!important`**。
4. **验证标准**：落地实施必须通过 `pnpm build` + `webui-preflight`（零 pending entry）+ `pnpm check:ui`（`tests/client`、`verify:fast`、`cdp:journeys`、5 视口 `walk:dirty`）。

---

## 六、V5.5 交互式 HTML 原型与后续落地切片建议

同目录 **[prototype-target-ui.html](prototype-target-ui.html)** 已同步升级为 **V5.5 诚实无水分交互原型**：
- 含 **6 大真实界面场景** + **`⚙ 净化设置弹窗`** + **`🔍 透视：已删掉的 DSH 噪音`** + **明/暗双态**；
- 诚实还原 `transcriptView: compact` 折叠条、4 条净化 `/` 菜单、`ModelSelect` 原生两级下钻（与左侧 `日常快答 / 深度研判` 实时同步）、完整消费级 `通用设置` 项，以及空白首页上游占位词边界说明。

### 建议落地节奏（待人类拍板后在 `_backlog/issues/` 立卡）
- **Slice 1（DSH 原生净化、对话流 `compact` 与台账对齐）**：`cordis.patch.yml`（禁用清单 + `ui-chat: compact` + 三档移除 `command-compact`）+ `product.md` 台账 + 条件隐去 `WorkspaceChip`/`ContextMeter`/`triggerEffort`/左栏 `schedules`/设置工程项 + `/cabinet-diagnostics` 切 dev-only + `composer-controls.ts` `medium` 映射与文案修正 + 更新 `webui-ux-walk.mjs` 与 `tests/client` 并通过 `pnpm check:ui`。
- **Slice 2（正交导航、右栏接管与渐进披露）**：`sidebar.right.tab.guide` 成果速览页 + 客厅与 `高级设置` 去冗余正交收口 + 新增幕僚/规矩/记忆渐进披露改版 + 补齐契约测试与 5 视口验收。
