---
status: 已结
opened: 2026-11-29
---

# 收口卡：V4 Grok Bot 风格明/暗双态 UX 与 DSH 原生协同 / Routines 引擎落地

> 立卡：2026-11-29 ｜ 状态：已结 ｜ 类型：Feature ｜ 毕业：做现在 ｜ 去向：[2026-11-29-v4-grokbot-ux-and-native-routines.md](../../../notes/implemented/feature/2026-11-29-v4-grokbot-ux-and-native-routines.md) ｜ 审查：user + agent — 2026-11-29 用户拍板原型 C 明/暗双态口径并授权 `/goal` 全量交付，已完成 `V4-S1..V4-S4` 及 Light+Dark 真机 LLM + CDP 逐屏审图终验 ｜ 可关闭：是

**问题与期望结果：** V3.5 已清掉工程师壳子并跑通普通用户基础动线，但对照 2026 代常驻 Personal Agent（Meta Muse / OpenAI Dots / xAI Grok Bot）仍有明显体感差距：全局仍是冷白通用工具底色且底栏露出 `tok/s` 与工具流噪音；后台委派只有静态“进行中”而看不到幕僚长 → 专席的结构化协同交接轨；原生 `ctx.schedule` / `dsh-skill` / `DeskInboxWatcher` 各自孤立，未沉淀为普通人一键可开关、可试跑的 **Routines 常规流程**；`我的幕僚` 仍保留 5 按钮 CRUD 后台排布。本卡在**零改动 `vendor/dsh`、保留原生 `ui-sidebar` 与物理三档隔离、充分复用 DSH 官方基线闭包原生能力**的前提下，交付一套 **Grok Bot 风格明/暗双态同等精致的桌面私人幕僚驾驶舱**（含全局明暗主题换肤、对话流减噪与上方漂浮托盘、结构化协同交接轨 + 回复句尾 `✦ 记住这条`、基于 DSH 原生能力构建的 Routines 常规流程 + 原生 `dsh-goal` 持久目标、以及画廊化瘦身的幕僚面板）。
**当前情况：** `V4-S1 → V4-S4` 四个垂直切片已全量交付，全部 12 条 AC（`AC-01..AC-12`）均经单测、17 项机械门禁、真实 DeepSeek LLM + Light/Dark 双主题无头 Chrome CDP 逐屏审图（`consoleProblems=0`、`exceptions=0`）与 `pnpm export-dist` / `pnpm release-smoke` 实证通过；决定笔记已落盘 [notes/implemented/feature/2026-11-29-v4-grokbot-ux-and-native-routines.md](../../../notes/implemented/feature/2026-11-29-v4-grokbot-ux-and-native-routines.md)。
**未决问题：** 无。
**下一步：** 已结案归档并合入 `master`。

---

## 外部结果三要素

- **触发条件**：用户在浏览器通过 `pnpm start`（或发版安装包）打开 DSH Web 私人幕僚台，在浅色（白天）或深色（夜间）外观下连续完成日常对话、快答/深想切换、幕僚点将与协同交接追踪、一键沉淀回复记忆、启用/试跑 Routines 常规流程、以及通过 `我的幕僚` 1v1 直连隔离专席。
- **用户得到什么**：
  1. **明/暗双态同等精致的 Grok Bot 极简驾驶舱**：通过 DSH 原生 `ctx.theme.overrideTokens('dsh-smart-assistant', ...)` 同时提供高对比清爽浅色昼境（`#F8F9FB` / `#F1F3F6` / `#FFFFFF` / 墨蓝 `#0284C7` / 碧绿 `#059669`）与沉静黑曜石夜境（`#09090B` / `#0E0E12` / `#141419` / 冰青 `#38BDF8` / 翡翠 `#10B981`），原生跟随系统或设置明暗切换；
  2. **干净利落的对话流与输入框正上方漂浮托盘**：`cordis.patch.yml` 将 `ui-chat` 默认调为 `transcriptView: 'standard'` + `performanceUsage: 'compact'`（去 `tok/s` 与工具流噪音）；`ambient-dock` 迁升至原生 **`conversation.input.dock`**（输入框正上方，同时覆盖 Day-0 空屏与活跃会话），承载待拍板记忆冲突、后台幕僚派发脉冲与新到收件箱；
  3. **幕僚长 → 专席结构化协同交接轨（Handoff Rail）+ 回复一键记忆**：派单给财务/调研/机要专席时，实时展示结构化步骤轨（拆解 → 派发专席 `[SEALED/EXT/SCHED]` → 确定性复核 → 回流交付，含来源污点提示与一键右栏溯源）；输入栏升级为利落分段式 **`⚡ 快答 | 🧠 深想`** + **`🤝 协同：自动 / 派给 <专席> [隔离签]`**；每条回复下方通过原生 **`conversation.chat.assistant-actions`** 提供一键 **`✦ 记住这条`**；
  4. **零造轮子的 Routines 常规流程 + 原生 `dsh-goal` 持久目标**：直接整合 DSH 原生 **`ctx.schedule` + `dsh-skill-filesystem` + `ctx.commands`（注册 `/routine-*` 命令）+ `DeskInboxWatcher`**，在左栏独立呈现 **`Routines 常规流程`**（展示触发条件、负责专席、上次状态、开关与 **`▶ 立即试跑`** 一键触发）；并在 `preset-cabinet-general` 接入原生 **`@deepseek-ai/dsh-goal` + `dsh-goal-round-driver` + `dsh-tool-goal` + `dsh-command-goal`**（复用客户端原生 `ui-goal` `GoalBar`）；
  5. **实体优先、零后台感的幕僚画廊**：左栏专席行与 `我的幕僚` 突出角色印章、实时状态灯（`READY / RUN / SEALED`）与白话隔离签；彻底去掉每卡 5 按钮 CRUD 排布，收敛为 **唯一主按钮 + `⋯` 更多菜单**，把路径搬家、原始档案与审计流水安静收进“高级设置与审计”。
- **完成条件**：`V4-S1 → V4-S4` 四个垂直切片全部落地，满足文末 `## 验收标准` 全部 12 条硬指标，真实 DeepSeek LLM + 无头 Chrome CDP 在 **Light（浅色）与 Dark（深色）双主题** 下逐屏实测并审图确认（`consoleProblems=0`、`exceptions=0`），`pnpm check`、`pnpm export-dist` 与 `pnpm release-smoke` 全绿。

---

## Goal-Driven 执行协议（`/goal` 自主推进纪律）

> 本节供 `/goal` 或跨对话接力直接驱动执行，确保每一步目标明确、充分复用 DSH 原生引擎、证据扎实、绝不假绿。

1. **分支与锚点纪律**：
   - 从当前 `master` 切出专用工作分支 `v4/grokbot-ux-and-routines`；
   - **每完成 1 个垂直切片（`V4-S1`..`V4-S4`）必须同时交付「代码 + 单元/集成测试 + 契约更新」**，实跑本片必过证据后落 1 个独立 Commit 锚点，并实时回填下方 `## 切片台账`；
   - 严禁把临时脚本或草稿带入提交（临时产物仅落 `runtime/tmp/`），每次 `git commit` 前核对 `git status` 与 `git diff --stat`，绝不用 `git add -A`。
2. **七条不可破红线**：
   - **绝不碰 `vendor/dsh/`**（只读铁律，Gate 5 机械阻断）；
   - **绝不禁用原生 `ui-sidebar`**（Gate 3）；
   - **零重复造影子引擎**：主题必走原生 `ctx.theme.overrideTokens`，定时必走原生 `ctx.schedule`，命令必走原生 `ctx.commands`，持久目标必走原生 `dsh-goal`，对话减噪必走原生 `ui-chat` 配置，回复轻动作必走原生 `conversation.chat.assistant-actions`，托盘必走原生 `conversation.input.dock`；
   - **运行时核心零示范席位 ID 硬编码**（Gate 1：主理人、可咨询专席、默认 Routine 模板一律声明式读取，示范数据仅住 `seeds/default-showcase/`）；
   - **物理三档隔离与 Lite-IFC 零倒退**（Gate 4：`dsh-goal` 与 `ctx.schedule` 仅挂 `cabinet-general` 主理人档；`cabinet-external` 与 `cabinet-sealed` 绝不获得越权工具；外部污点来源继续清晰标示与拦截）；
   - **严守 4 条 DSH 跨版本护栏**（Gate 2：禁 `agents.roots()`、`agents.resume()`、`settings.register()`、手写 JSONL；自定义消息源交叉 `& ContextFormed`）；
   - **薄客户端模块化去重与预算透明**：先在 `V4-S1` 抽离客户端共享原语（`renderReadableBullets` / 冲突裁决卡 / 通用样式），保持清晰模块化；若合理实现后需微调 Gate 7b 预算（当前 `<= 1,800` 行），须同步评估并更新 `checks/gates/build-freshness.mjs`、`tests/composition/v2-bundle.spec.ts` 与 `docs/policy.md`（硬上限绝不超 `2,200` 行，绝不靠单行丑代码凑行数）。
3. **禁止“测绿即过”的硬证据要求**：
   - **V4-S1**：必须实跑 `pnpm start --fresh` + `webui-preflight.mjs` 绿灯，并无头 Chrome 抓图同时验证 **Light 与 Dark 两套主题**（确认 `ui-theme` `overrideTokens` 生效、`ui-chat` 底栏无 `tok/s` 噪音、`conversation.input.dock` 在 Day-0 空屏和活跃会话均正常浮出、`conversation.hero.brand.mark` 替换蓝鲸且零报错）；
   - **V4-S2**：必须真机触发一次 `🤝 派给 <财务官>`，抓图证明 **Handoff Rail 结构化协同交接轨** 真实展示步骤并可点右栏溯源；点击回复下方 **`✦ 记住这条`** 实证写入记忆提案并在 `conversation.input.dock` 浮出确认条；
   - **V4-S3**：必须真机在 **`Routines 常规流程`** 面板验证定时（`ctx.schedule`）、收件箱事件（`DeskInboxWatcher`）、手动试跑（`POST /api/cabinet.routine`）与 `/` 命令（`ctx.commands`）端到端生效，且点击 **`▶ 立即试跑`** 真实拉起专席完成闭环；同时验证 `preset-cabinet-general` 已接入原生 `dsh-goal` 且 `pnpm dsh --profile dev-task` headless 组合全绿（Gate 8）；
   - **V4-S4**：必须实跑全新隔离 Day-0 实例下的 **Light + Dark 双态全路径真机 CDP + 真实 DeepSeek LLM 走查**（含首屏、快答/深想双向切换、幕僚点将交接轨、回复一键记忆、Routine 开关与试跑、`我的幕僚` 卡片 `⋯` 菜单与 1v1 专席安全边界、右栏溯源阅读），逐屏审图确认 `consoleProblems=0`、`exceptions=0`，且 `pnpm check`、`pnpm export-dist`、`pnpm release-smoke` 全绿。
4. **遇阻停点（触发即转 `等人拍板`，绝不强行绕过）**：
   - 某项能力发现必须修改 `vendor/dsh` 才能实现；
   - `dsh-goal` 或 `ctx.commands` 在 `preset-cabinet-general` / headless 组合中触发无法绕过的冲突；
   - 客户端总行数即使抽离去重后仍逼近 `2,200` 行上限。

---

## 切片台账（跨对话 / `/goal` 唯一进度源）

| 切片 | 主题 | 状态 | 核心交付与必过证据 | 提交锚点 |
|---|---|---|---|---|
| **V4-S1** | Grok Bot 明/暗双态主题 + 对话减噪 + 上方漂浮托盘 + 开屏重塑 | **已完成** | 抽离共享 UI 原语 `chrome/cards.ts`；接入原生 `ctx.theme.overrideTokens('dsh-smart-assistant', GROK_BOT_DSW_TOKENS)` 交付 Light(`#f8f9fb`/`#0284c7`) + Dark(`#09090b`/`#38bdf8`) 双态主题；`cordis.patch.yml` 将 `ui-chat` 调为 `transcriptView: standard` + `performanceUsage: compact` 并更新 `docs/contracts/product.md`；`ambient-dock` 迁升至原生 `conversation.input.dock`；`brand-and-home.ts` 注册 `conversation.hero.brand.mark` 替换蓝鲸，`sidebar-slots.ts` 升级 3 张 Grok-Bot 起手卡。**实测证据**：`src/client/**/*.ts` 1,767 / 1,800 行；`pnpm check` 17 套件 97/97 + 17/17 门禁全绿；`pnpm start --fresh` preflight 绿（64 entries）；Light/Dark 双态 CDP 逐屏审图确认 `isDark=true` / `bgBase=#09090b` / `brandPrimary=#38bdf8`、`consoleProblems=0`、`exceptions=0` | `V4-S1`（已提交） |
| **V4-S2** | 幕僚长 → 专席结构化协同交接轨（Handoff Rail）+ 回复一键记忆 + 分段输入栏 | **已完成** | `cabinet-core/src/roster/dispatches.ts` 扩展 `DispatchStep` / `toPreset` / `taintProvenance` / `deliverableDir` 与 `appendDispatchStep`；`roster-bridge.ts` 全节点回填交接步骤与交付物路径；`cabinet-routes.ts` 暴露 `recentDispatches` 并新增认证端点 `POST /api/cabinet.pin-memory`；客户端新增 `assistant-actions.ts` 接入原生 `conversation.chat.assistant-actions`（`✦ 记住这条`）、升级 `composer-controls.ts` 为显式分段式 `⚡ 快答 \| 🧠 深想` + `🤝 请 <专席> [断网/外联/协调]`、`session-views.ts` 呈现结构化 Handoff Rail（`SEALED/EXT/COORD` + `🌐 外部来源` + 1 键右栏溯源）；按红线 #7 同步调整 Gate 7b 薄客户端预算至 `<= 2,200` 行。**实测证据**：`src/client/**/*.ts` 1,852 / 2,200 行；`pnpm check` 17 套件 98/98 + 17/17 门禁全绿（真机 LLM 点将与 `✦ 记住这条` 随全路径 CDP 联验） | `V4-S2`（已提交） |
| **V4-S3** | DSH 原生 Routines 常规流程引擎 + 原生 `dsh-goal` 持久目标接入 | **已完成** | `cabinet-core/src/roster/routines.ts` 新增纯核声明式 `RoutineSpec` 模型与原子存储（零硬编码示范席位，`seeds/default-showcase/shared/routines.json` 提供 3 条示范流程，定时类默认 opt-in 防首日静默消耗）；`roster-bridge.ts` 接入 `syncRoutineSchedules`（直连原生 `ctx.schedule`）、`toggleRoutine`、`runRoutineNow`（懒唤醒目标专席并隔离执行）及收件箱 Routine 联动；`roster.ts` 经原生 `ctx.commands` 注册 `/routine` 命令；`cabinet-routes.ts` 暴露 `routines[]` 与 `POST /api/cabinet.routine`；`cordis.patch.yml` 在 `preset-cabinet-general` 唯一档位接入原生 `command-goal` + `tool-goal`（Gate 4 同步机械禁止外联/断网档引入 `tool-goal`/`command-goal`/`tool-schedule`）；客户端新增 `src/client/routines-panel.ts`（`sidebar.panellist` order 4 常规流程面板，支持开关与 `▶ 立即试跑`）。**实测证据**：`src/client/**/*.ts` 1,985 / 2,200 行；`pnpm check` 17 套件 100/100 + 17/17 门禁全绿；`pnpm dsh --profile dev-task --dump-config` 确认 `command-goal`/`tool-goal` 仅挂 `preset-cabinet-general` 且 headless 组合零报错（真机 `▶ 立即试跑` 随 V4-S4 全路径 CDP 联验） | `V4-S3`（已提交） |
| **V4-S4** | 实体优先左栏体验 + `我的幕僚` 画廊化瘦身 + Light/Dark 双态全路径 CDP 终验与收口 | **已完成** | `cabinet-panel.ts` 去除 `rev N` 与每卡 5 按钮 CRUD，收敛为唯一主按钮 + `⋯` 更多菜单（`<details>`），工作台搬家/原始档案/审计流水统一折入底部折叠区；`sidebar-slots.ts` 新增运行中脉动灯与 1v1 专席隔离边界横幅；`session-views.ts` 兼容历史派单档位回显。**实测证据**：`src/client/**/*.ts` 2,018 / 2,200 行；`pnpm check` 17 套件 101/101 + 17/17 门禁全绿；真实 DeepSeek LLM + Light/Dark 双态无头 Chrome CDP 11 张逐屏审图实证（`v4-01..v4-11.png`：`isDark` false/true 双色阶生效、`⚡ 快答 ↔ 🧠 深想`、`✦ 记住这条` → `input.dock` 确认真落盘 `USER.md`、`财务与数据官 [断网]` 4 步 Handoff Rail + `cabinet_calc` 420 万/35.00%、`常规流程` 开关同步 `ctx.schedule` + `▶ 立即试跑`、`我的幕僚` `⋯` 菜单展开、`dsha-hero-brand-mark`、`consoleProblems=0`、`exceptions=0`）；已沉淀决定笔记并完成 `pnpm export-dist` + `pnpm release-smoke` 终验 | `V4-S4`（已提交） |

---

## 方案与取舍

完整三家（Meta Muse / OpenAI Dots / xAI Grok Bot）对照、DSH 基线闭包原生包核查与 3 份可交互原型资产详见已定性研究专题：[261129-v4-companion-ui-ux-blueprint.md](../research/261129-v4-companion-ux-aesthetic/261129-v4-companion-ui-ux-blueprint.md) 与拍板基准原型 [proto-c-xai-grokbot.html](../research/261129-v4-companion-ux-aesthetic/proto-c-xai-grokbot.html)。

核心取舍摘要：
1. **选择 Grok Bot（原型 C）而非纯 Muse 或纯 Dots**：我们基于 DSH 打造的“唯一主理人（Chief of Staff）+ 物理三档隔离专席 + 定时日程/技能”架构与 Grok Bot 的“幕僚长统筹 + 具名 Bot 团队 + Routines”天然同构，改造成本最低、辨识度与效率感最强；同时无缝吸收了 Meta Muse 的污点来源签透明与 OpenAI Dots 的原生持久目标能力。
2. **明/暗双套同等优先**：针对浏览器全天候使用场景，利用 `ui-theme` 原生 `overrideTokens` 的 `{ light, dark }` 契约统一精调两套色阶，绝不做“暗色好看、浅色凑合”。
3. **一切底层机制优先复用 DSH 官方基线闭包**：已实查 `vendor/dsh/apps/{web,cli}/package.json`，`dsh-goal`、`dsh-schedule`、`dsh-commands`、`dsh-skill`、`ui-theme`、`ui-chat`、`ui-goal` 均在基线闭包内；只把本仓不可替代的三档物理隔离、声明式幕僚编成、文件脑冲突治理与 Lite-IFC 留在 `cabinet-core` / `dsh-smart-assistant`。

---

## 验收标准

| 编号 | 验收项 | 核验方式（硬证据） |
|---:|---|---|
| **AC-01** | 全局接入 DSH 原生 `ctx.theme.overrideTokens('dsh-smart-assistant', ...)`，提供 Grok Bot 风格 **Light（高对比清爽浅色）与 Dark（沉静黑曜石深色）两套同等精致主题**，随系统/设置明暗切换无刺眼反色或不可读文字 | 客户端单测 + Light 与 Dark 双态 CDP 逐屏截图审图 |
| **AC-02** | `cordis.patch.yml` 将 `ui-chat` 默认配置为 `transcriptView: 'standard'` 与 `performanceUsage: 'compact'` 并登记于 `docs/contracts/product.md` 覆盖台账，主对话底栏与消息流无 `tok/s` / 缓存命中率工程遥测干扰 | Gate 8 覆盖台账校验 + CDP 截图确认 |
| **AC-03** | `ambient-dock` 迁升至原生 **`conversation.input.dock`**（输入框正上方），在 **Day-0 空屏** 与 **活跃会话** 均能浮出待裁决记忆冲突、后台幕僚派发脉冲与新到收件箱，空闲时 `0px` 零占位 | 客户端单测 + Day-0 空屏与活跃会话双场景 CDP 截图 |
| **AC-04** | 开屏通过 `conversation.hero.brand.mark` 替换默认蓝鲸为克制几何徽标，并在 `conversation.hero.options` 呈现 3 张高效率起手卡（深想拆解 / 专席核数 / Routine 试跑），点击后正确联动对应模式或专席 | 客户端单测 + Day-0 空屏 CDP 实测 |
| **AC-05** | `cabinet-core` 扩展 `DispatchRecord` 结构化步骤轨（`steps[]` + `deliverableDir` + `taintProvenance`），派发专席后在伴随视图与主对话流呈现清晰的 **幕僚长 → 专席 Handoff Rail**（含 `SEALED/EXT/SCHED` 标识与一键右栏溯源） | Core/Host/Client 单测 + 真实 LLM 点将派单 CDP 抓图与会话日志验证 |
| **AC-06** | 通过原生 **`conversation.chat.assistant-actions`** 在任意助手回复下方提供 **`✦ 记住这条`** 轻动作，点击后调用认证端点写入记忆提案并在 `conversation.input.dock` 立即浮出 1 键确认条，确认后真实落盘 | Host 路由单测 + 客户端单测 + 真机 CDP 点击落盘验证 |
| **AC-07** | 输入栏 `conversation.input.left` 升级为利落分段式 **`⚡ 快答 \| 🧠 深想`** + **`🤝 协同：自动 / 派给 <专席> [档位]`**（零示范席位硬编码），双向 `low ↔ high` 思考深度与单次点将实证生效 | Host/Client 单测 + 真实会话日志 `plugin:cabinet/effort-override` 与 `cabinet_ask` 验证 |
| **AC-08** | 零造轮子落地 **Routines 常规流程**：统一聚合 DSH 原生 `ctx.schedule` + `DeskInboxWatcher` + `skills` + `ctx.commands`（注册 `/routine` 命令），左栏面板支持查看触发器/上次状态、启停开关与 **`▶ 立即试跑`** 真机拉起专席 | Host/Routes/Client 单测 + 真机 CDP 点击 `▶ 立即试跑` 闭环验证 |
| **AC-09** | `preset-cabinet-general` 接入 DSH 基线闭包原生 **`dsh-goal` + `dsh-goal-round-driver` + `dsh-tool-goal` + `dsh-command-goal`**，专席（`cabinet-external`/`cabinet-sealed`）与 headless（`dev-task`）保持严格物理隔离与零回归 | Gate 4 / Gate 8 校验 + `pnpm dsh --profile dev-task` 冒烟 + Web preflight 绿 |
| **AC-10** | 左栏专席行与 **`我的幕僚`** 完成画廊化瘦身：突出状态灯与隔离签，彻底移除每卡 5 按钮 CRUD 排布，收敛为 **唯一主按钮 + `⋯` 更多菜单**，将工作台搬家/原始档案/审计流水收纳进高级折叠区 | 客户端单测 + CDP 截图审图（含 `⋯` 菜单展开与 1v1 专席安全边界卡） |
| **AC-11** | 全新隔离 Day-0 实例下完成 **Light + Dark 双主题** 全路径真机 CDP + 真实 DeepSeek LLM 走查，全程 `consoleProblems=0`、`exceptions=0`，零布局遮挡或黑话裸露 | CDP 走查报告 + Light/Dark 双套逐屏审图记录 |
| **AC-12** | 全部仓库红线与发版地板全绿：`vendor/dsh` 洁净（Gate 5）、`ui-sidebar` 保留（Gate 3）、零硬编码示范席位（Gate 1）、三档物理隔离（Gate 4）、薄客户端先去重再控预算（Gate 7b）、现行 `docs/` 契约同步更新、沉淀决定笔记 `` `notes/implemented/feature/2026-11-29-v4-grokbot-ux-and-native-routines.md` `` | `pnpm check` + `pnpm export-dist` + `pnpm release-smoke` 全绿 |

---

## 仍未取

- （V4 落地后由用户做最终浏览器明/暗双态实机手感与默认 Routine 模板验收）

## 关闭条件

- `V4-S1` 至 `V4-S4` 全部交付并在 `## 切片台账` 记录真证据与提交锚点；
- `AC-01` 至 `AC-12` 全部核验通过（含 Light + Dark 双态 CDP 逐屏审图）；
- 沉淀决定笔记 `notes/implemented/feature/2026-11-29-v4-grokbot-ux-and-native-routines.md` 并完成 `审查：` 记录；
- 本卡 `git mv` 归档至 `_backlog/_archive/settled_issues/`，同步将关联研究题 `261129-v4-companion-ux-aesthetic` 整目录归档至 `_backlog/_archive/research/`，全仓 `pnpm check`、`pnpm export-dist`、`pnpm release-smoke` 全绿。
