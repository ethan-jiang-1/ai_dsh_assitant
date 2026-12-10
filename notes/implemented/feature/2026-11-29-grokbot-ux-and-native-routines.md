# Agent Note: Grok Bot 风格明/暗双态 UX 与原生 Routines / Goal

Status: implemented

## Problem

V3.5 清掉工程师外壳并打通基础普通用户动线后，对标 2026 代常驻个人代理仍有四处落差：

1. **视觉停在通用默认白底与每轮统计噪音**——缺高辨识度的明/暗双态桌面驾驶舱质感；`ambient-dock` 还停在旧 `conversation.composer.dock`，Day-0 空屏不可见；
2. **跨席协同缺结构化可视轨与轻记忆闭环**——后台委派只显示「进行中」，看不到幕僚长 → 隔离专席的步骤轨迹与来源污点；想把某句助手回复记进长期记忆还得手工敲字；
3. **官方闭包里的原生引擎没串成普通人可用能力**——`ctx.schedule`、`DeskInboxWatcher`、`ctx.commands` 与 `dsh-goal` 各自存在，尚未聚合成可一键开关、可试跑的常规流程与主理人专属持久目标；
4. **`我的幕僚` 仍是后台 CRUD**——每张专席卡铺开 5 个管理按钮并外露 `rev N`，与「实体优先、随时点将直连」的体感相悖。

## Decision

**明/暗双态原生换肤、对话减噪与开屏重塑。** 抽出共享 UI 原语 `packages/dsh-smart-assistant/src/client/contract/cards.tsx`（统一记忆要点与冲突裁决卡），后续功能只叠加不复制。经原生 `ctx.theme.overrideTokens('dsh-smart-assistant', …)` 为 7 个官方 `--dsw-*` 语义变量注入 Light 昼境与 Dark 黑曜石夜境，跟随系统或设置切换。`cordis.patch.yml` 把 `ui-chat` 配为 `transcriptView: standard` + `performanceUsage: compact` 并登记于 [`docs/contracts/product.md`](../../../docs/contracts/product.md)；`conversation/ambient-dock.tsx` 迁到原生 `conversation.input.dock`（输入框正上方，Day-0 与活跃会话都覆盖，空闲 0px）；`board/brand-and-home.tsx` 注册 `conversation.hero.brand.mark`，`conversation/sidebar-slots.tsx` 提供 3 张起手卡。

**结构化协同交接轨、句尾一键记忆与分段输入栏。** `packages/dsh-smart-assistant/src/core/roster/dispatches.ts` 扩展 `DispatchStep`、`toPreset`、`taintProvenance`、`deliverableDir` 与 `appendDispatchStep`，`roster-bridge.ts` 在派发、入队、执行、待确认、完成各节点实时写入。`conversation/session-views.tsx` 在 `进展与成果` 展示 Handoff Rail（`SEALED/EXT/COORD` 标识 + 外部来源污点签 + 步骤胶囊 + 交付物一键右栏溯源）。`conversation/assistant-actions.tsx` 接入原生 `conversation.chat.assistant-actions` 呈现 `记住这条`，点击调 `POST /api/cabinet.pin-memory`（读 `agent.session.ownEvents()` 并继承 `host.taint.effective()`），在 `conversation.input.dock` 浮出确认条，确认后才真落盘 `USER.md`。`conversation/composer-controls.tsx` 升级为分段式 `快答 | 深想` + `幕僚：自动` / `请 <专席>`（下拉项标 `[断网/外联/协调]`）。

**零造轮子的常规流程与主理人专属原生目标。** `packages/dsh-smart-assistant/src/core/roster/routines.ts` 定义声明式 `RoutineSpec` 与原子持久化（零示范席位硬编码；示范流程内聚在 `packages/dsh-smart-assistant/packs/executive-cabinet/advisors/*/seat.yaml`，定时类默认 `enabled: false`）。`roster-bridge.ts` 把启用中的 `schedule` 流程幂等同步到原生 `ctx.schedule`，把 `desk-inbox` 流程联动 `DeskInboxWatcher`，并支持 `runRoutineNow` 懒唤醒对应隔离专席执行；`roster.ts` 经原生 `ctx.commands` 注册 `/routine`；`cabinet-routes.ts` 暴露 `routines[]` 与 `POST /api/cabinet.routine`。`cordis.patch.yml` 只在 `preset-cabinet-general` 接入基线闭包的 `command-goal` + `tool-goal`，门禁 4（[`checks/gates/architecture-boundary.ts`](../../../checks/gates/architecture-boundary.ts)）机械禁止外联/断网档引入 `tool-goal` / `command-goal` / `tool-schedule`。客户端 `panels/routines-panel.tsx` 挂在 `main[key='cabinet-routines']`（入口现由 `board/action-board.tsx` 通过 `sidebar.footer.action` 的 `规矩` 按钮打开，演进见 [面向普通用户的桌面私人助理 UX](2026-11-29-ordinary-user-ux-shell-redesign.md)）提供状态开关与 `立即试跑`。

**实体优先的幕僚画廊与左栏状态脉动。** `panels/cabinet-panel.tsx` 移除 `rev N` 徽标与每卡 5 按钮 CRUD，收敛为唯一主按钮（`进入主对话` / `1v1 直连`）+ `⋯` 折叠菜单，工作台搬家、原始档案与安全审计收进底部折叠区；`conversation/sidebar-slots.tsx` 为运行中专席加左栏脉动环与悬浮态 `● 执行中`，1v1 专席 Hero 加物理隔离边界横幅。

## Alternatives considered

**把定时 Routine 默认设为 `enabled: true`**——否决。早期试跑暴露：fresh 安装会在用户同意之前就往 `ctx.schedule` 写后台定时任务并产生意外消耗。改为 `enabled: false` opt-in，只有被动响应的 `desk-inbox` 默认启用。

**自写目标引擎或定时器**——否决。基线闭包已内置 `goal`、`goal-round-driver` 与 `ui-goal`；在 `preset-cabinet-general` 补两行就够，自研只会再造一套与原生生命周期不同步的状态。

**为减噪把 `ui-chat.performanceUsage` 写成自定义值**——否决。上游只接受 `detailed` 与 `compact`；`compact` 剥离每轮 token 统计与过细噪音，正是需要的档位。

**保留 5 按钮 CRUD 并只做视觉收敛**——否决。问题不是按钮长得难看，而是每张卡把「管理」摆在「使用」前面；唯一主按钮 + 折叠菜单才把点将直连变回主动作。

## Consequences

桌面有了可辨认的昼夜质感与更安静的对话流；后台协同从「进行中」变成可读的步骤轨与污点签，记忆写入变成一次点击且仍要确认。代价是主题变量与原生 `--dsw-*` 语义绑定，上游改主题契约时要跟着修；`performanceUsage: compact` 也让每轮 token 统计从界面消失，需要时得去会话日志看。

## Negative knowledge

**`ui-chat.performanceUsage` 只接受 `detailed` 与 `compact`。** 写别的值不会报错到界面，而是静默回落到默认档，减噪看起来「没生效」。

**`dsh-goal` 只挂在 `preset-cabinet-general`。** 外联档与断网档一旦引入 `tool-goal` / `command-goal` / `tool-schedule`，门禁 4 直接红：断网档不能有持久目标驱动（会产生无网络条件下的定时唤醒），外联档的自主目标循环会绕过 Lite-IFC 的外发审批节奏。

**共享 UI 原语必须先抽后加。** `packages/dsh-smart-assistant/src/client/contract/cards.tsx` 存在之前，记忆卡与冲突卡在多处各写一份；后续功能叠加时先确认原语存在，避免重复实现与客户端复杂度膨胀。

## Testing

`tests/client/cabinet-ui-slots.spec.ts` 钉住槽位与交互（Handoff Rail、记忆确认条、分段输入栏、折叠菜单、脉冲状态）；`tests/host/prompt-and-schema-snapshot.spec.ts` 钉住 `深想` 与点将注入的提示面；`probes/cdp/webui-frozen-journeys.ts` 在无 Key 下验证明/暗双态与记忆确认的可见结果。
