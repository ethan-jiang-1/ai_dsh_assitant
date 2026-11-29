# V4 Grok Bot 风格明/暗双态 UX 与 DSH 原生协同 / Routines / Goal 落地

日期：2026-11-29 · 状态：**implemented**（V4 `V4-S1..V4-S4` 在分支 `v4/grokbot-ux-and-routines` 全量落地并通过真实 DeepSeek LLM + Light/Dark 双主题无头 Chrome CDP 逐屏审图验收；架构与决策同步见 [docs/architecture.md](../../docs/architecture.md)、[docs/contracts/product.md](../../docs/contracts/product.md)、[docs/decisions.md](../../docs/decisions.md) 与 [docs/policy.md](../../docs/policy.md)）

## 问题与动机

V3.5 清掉了工程师外壳并打通基础普通用户动线，但对标 2026 代 Always-On Personal Agent（Meta Muse / OpenAI Dots / xAI Grok Bot）仍有四处关键落差：
1. **视觉仍停留在通用默认白底与每轮统计噪音**：缺乏高辨识度的明/暗双态桌面驾驶舱质感，且 `ambient-dock` 仍停留在旧 `conversation.composer.dock`，在 Day-0 空屏不可见；
2. **跨席协同缺少结构化可视轨与轻记忆闭环**：后台委派只显示“进行中”，看不到幕僚长 → 隔离专席的步骤轨迹与来源污点；想把某句助手回复记入长期记忆仍需手工敲字；
3. **DSH 官方基线闭包原生引擎未串成普通人可用能力**：`ctx.schedule`、`DeskInboxWatcher`、`ctx.commands` 与 `dsh-goal` 各自存在，尚未聚合成普通人可一键开关、试跑的 **Routines 常规流程** 与主理人专属持久目标能力；
4. **`我的幕僚` 仍偏后台 CRUD**：每张专席卡铺开 5 个管理按钮并外露 `rev N`，与“实体优先、随时点将直连”的体感相悖。

## 已落地决定（V4-D1..V4-D4）

1. **V4-D1 · Grok Bot 明/暗双态原生换肤 + 对话减噪 + 上方漂浮托盘 + 开屏重塑（`V4-S1`）**：
   - 先抽离共享 UI 原语 `src/client/chrome/cards.ts`（统一记忆要点与冲突裁决卡），避免后续功能叠加造成重复代码；
   - 通过 DSH 原生 `ctx.theme.overrideTokens('dsh-smart-assistant', GROK_BOT_DSW_TOKENS)` 为 12 个官方 `--dsw-*` 语义变量同步注入 **Light 昼境（`#f8f9fb` / `#f1f3f6` / `#0284c7`）** 与 **Dark 黑曜石夜境（`#09090b` / `#0e0e12` / `#38bdf8`）**，原生跟随系统或设置明暗切换；
   - `cordis.patch.yml` 将 `ui-chat` 默认配置为 `transcriptView: standard` + `performanceUsage: compact` 并登记于 [docs/contracts/product.md](../../docs/contracts/product.md)；
   - `ambient-dock.ts` 迁升至原生 `conversation.input.dock`（输入框正上方，同时覆盖 Day-0 空屏与活跃会话，空闲 0px）；
   - `brand-and-home.ts` 注册 `conversation.hero.brand.mark` 替换蓝鲸，`sidebar-slots.ts` 升级 3 张 Grok-Bot 风格起手卡。
2. **V4-D2 · 结构化协同交接轨（Handoff Rail）+ 回复 `✦ 记住这条` + 分段输入栏（`V4-S2`）**：
   - `cabinet-core/src/roster/dispatches.ts` 扩展 `DispatchStep`、`toPreset`、`taintProvenance`、`deliverableDir` 与 `appendDispatchStep`；`roster-bridge.ts` 在派发、入队、执行、待确认、完成全节点实时写入；
   - `session-views.ts` 在 `进展与成果` 展示结构化 **Handoff Rail**（`SEALED/EXT/COORD` 标识 + `🌐 外部来源` 污点签 + 步骤胶囊 + 交付物一键右栏溯源）；
   - 新增 `assistant-actions.ts` 接入原生 `conversation.chat.assistant-actions` 呈现 `✦ 记住这条`，点击调用认证端点 `POST /api/cabinet.pin-memory`（读取官方 `agent.session.ownEvents()` + 继承 `host.taint.effective()`）并在 `conversation.input.dock` 立刻浮出确认条，确认后真落盘 `USER.md`；
   - `composer-controls.ts` 升级为显式分段式 `⚡ 快答 | 🧠 深想` + `🤝 请 <专席> [断网/外联/协调]`。
3. **V4-D3 · 零造轮子 Routines 常规流程 + 主理人专属原生 `dsh-goal`（`V4-S3`）**：
   - `cabinet-core/src/roster/routines.ts` 定义纯核声明式 `RoutineSpec` 与原子持久化（零示范席位硬编码；3 条示范流程仅住 `seeds/default-showcase/shared/routines.json`，其中定时类默认 `enabled: false` opt-in，防止新装用户首日产生未授权后台定时消耗）；
   - `roster-bridge.ts` 将启用中的 `schedule` 流程幂等同步至原生 `ctx.schedule`，将 `desk-inbox` 流程联动至 `DeskInboxWatcher`，并支持 `runRoutineNow` 懒唤醒对应物理隔离专席执行；`roster.ts` 通过原生 `ctx.commands` 注册 `/routine` 快捷命令；`cabinet-routes.ts` 暴露 `routines[]` 与 `POST /api/cabinet.routine`；
   - `cordis.patch.yml` 在 `preset-cabinet-general` **唯一档位**接入基线闭包原生 `command-goal` + `tool-goal`（复用全局 `goal` / `goal-round-driver` 与客户端 `ui-goal`），并在 Gate 4（`checks/gates/architecture-boundary.mjs`）机械禁止 `cabinet-external` / `cabinet-sealed` 引入 `tool-goal` / `command-goal` / `tool-schedule`；
   - 客户端新增 `routines-panel.ts`（左栏 `常规流程`，`sidebar.panellist` order 4），支持状态开关与 `▶ 立即试跑`。
4. **V4-D4 · 实体优先幕僚画廊、左栏状态脉动与薄客户端预算封顶（`V4-S4`）**：
   - `cabinet-panel.ts` 移除 `rev N` 徽标与每卡 5 按钮 CRUD，收敛为 **唯一主按钮（`进入主对话` / `1v1 直连`）+ `⋯` 折叠菜单**，并将工作台搬家、原始档案与安全审计收纳进底部折叠区；
   - `sidebar-slots.ts` 为运行中专席增加左栏脉动环与悬浮态 `● 执行中`，1v1 专席 Hero 增加物理隔离边界横幅；
   - 依 V4 红线 #7 将 Gate 7b 薄客户端预算调整为 `<= 2,200` 行（实测 **2,018 / 2,200 行**）。

## 为什么这样取舍（防复犯要点）

- **不把定时 Routine 默认设为 `enabled: true`**：早期试跑暴露若种子里定时项默认开启，fresh 安装会在用户未同意前自动往 `ctx.schedule` 写入后台定时任务并触发意外消耗；改为 `enabled: false` opt-in，仅 `desk-inbox` 被动响应项默认启用，既守住用户信任又保持 6 步轮转日程计数干净。
- **不自写 Goal 引擎或定时器**：`dsh-base` 与 `dsh-web-app` 已内置 `goal`、`goal-round-driver` 与 `ui-goal`，只需在 `preset-cabinet-general` 补 `command-goal` + `tool-goal` 两行即可获得完整原生持久目标能力，严守三档物理隔离与 Gate 8 基线闭包红线。
- **不把 `ui-chat.performanceUsage` 写非法值**：实查 `vendor/dsh/packages/client/ui-chat/README.zh.md` 确认仅支持 `detailed` 与 `compact`，`compact` 负责剥离每轮 token 统计交互卡与过细噪音。

## 验证证据

- **静态与测试地板**：`pnpm check` 全绿（17 套件 **101/101** 测试 + 17/17 门禁，`src/client/**/*.ts` 2,018 / 2,200 行）；`pnpm dsh --profile dev-task --dump-config` 确认 `command-goal`/`tool-goal` 仅挂 `preset-cabinet-general` 且 headless 组合零报错；
- **真实 DeepSeek LLM + Light/Dark 双主题 CDP 逐屏审图**（`runtime/tmp/v4-cdp-verify/` `v4-01..v4-11.png`）：
  - `consoleProblems=0`、`exceptions=0`、`boot graph=64 entries`；
  - Light（`#f8f9fb`/`#f1f3f6`/`#0284c7`）与 Dark（`#09090b`/`#0e0e12`/`#38bdf8`）双态全部实拍确认；
  - 实测双向 `⚡ 快答 ↔ 🧠 深想`、真实 LLM 回复后点击 `✦ 记住这条` → `conversation.input.dock` 浮出确认条 → 点击 `确认` 实证写入 `USER.md`；
  - 实测点将 `财务与数据官 [断网]` → `进展与成果` 展开 4 步结构化 Handoff Rail（`SEALED` + `cabinet_calc` 精确 420 万 / 35.00%）；
  - 实测 `常规流程` 开关同步原生 `ctx.schedule` + 点击 `▶ 立即试跑` 直接拉起断网财务专席；
  - 实测 `我的幕僚` 无 `rev N`、单主按钮 + `⋯` 菜单展开、折叠高级区及 Day-0 `dsha-hero-brand-mark`；
- **发版验证**：`pnpm export-dist` 与 `pnpm release-smoke` 全绿。
