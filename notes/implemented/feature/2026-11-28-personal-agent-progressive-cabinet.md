# Agent Note: 前台唯一私人主理人、非阻塞回流与懒创建的隔离幕僚室

Status: implemented

## Problem

V2 确立了零耦合纯核、三档物理隔离与极薄原生客户端，但真实桌面试用暴露出五处产品体感落差：

1. **开机门槛与左栏噪声**——Day-0 自动跳进四席管理后台并一次性建/置顶全部 4 条会话，日常使用像管理后台而非贴身个人代理；
2. **Dev 上下文污染**——`<DSH_HOME>/cabinet/desk` 位于仓内子目录，DSH 的指令与技能文件系统沿父目录爬到仓根，拾取根 `AGENTS.md` 与研发维护技能；
3. **同步阻塞无法连续灌单**——`cabinet_ask` 默认 `wait: true` 阻塞 90s，主理人跑在默认 `high` 推理档，用户发一句就得干等；
4. **静态 Lite-IFC 与黑洞草稿箱**——未触密的纯公网查询也必弹审批；联网后用户原话偏好被丢进不可见的 `pending-drafts.md`；
5. **孤岛交互**——拖进 `<deskDir>/inbox/` 的财务报表缺少主动感知入口。

## Decision

**两层渐进显露与无菌工作台。** 声明式 `SeatSpec.primary` + `resolvePrimarySeat`：没有 `primary` 的 V2 旧 `cabinet.yaml` 回退首个 `canDispatch` 席，`cloneSeatSafe` 强制剥离 `primary`。Day-0 由 `maybeFocusPrimaryOnDay0` 直接聚焦主理人对话，左栏只置顶 `primary`，其余专席经 `ensureSeatSession` 按需懒创建；顶栏 `conversation.session.header.utilities` 挂 `幕僚 · N 位待命`（初始文案曾为 `幕僚室 · N 专席`），非主理人主线页经 `conversation.session.header.actions` 显示 `← <主理人>`。干净工作台落 `.cabinet-desk` 边界标记，三档预设声明 `projectRootMarkers: ['.cabinet-desk', '.git']` 且 `skill-filesystem` 设 `includeDefaultRoots: false`。

**非阻塞异步接单、并行/FIFO 与安全回流。** `cabinet_ask` 默认 `wait: false`（毫秒级返单）；跨席真并行，同席走原生 `targetAgent.followup()` 严格 FIFO，仅当目标处于真实人类 1v1 会话或待审批状态时才拒收 `busy_with_user`。`CabinetRosterService`（`roster-bridge.ts`）监听 `'session/event'` 追踪 `dispatchId`，处理 `waiting_approval` 即时提醒与污点同步，1.5s 合并窗后经 `sessionController.resolveAgent` + `primaryAgent.followup()`（`派单回传`，历史兼容旧名 `cabinet-dispatch-result`，`form: 'notice'`，绝不用 `inject()`）回流，并以 `maxConsecutiveWakes = 3` 熔断防循环；`dispatches.json` 在进程重启时把未完任务标为 `interrupted`。

**动态 `confidentialRead` Lite-IFC。** 读 `shared/confidential/`、任何显式授权私有目录，或收到 `cabinet-sealed` 席 `cabinet_ask` 结果时置位 `confidentialRead`；未触密且无附件/敏感载荷的纯公网查询直接放行并记 `allowed-clean-query`。一旦触密，外发公网 100% 触发原生 SHA-256 审批卡（规则所有权在 [`docs/contracts/security.md`](../../../docs/contracts/security.md)）。

**来源分轨活记忆与 Prompt Cache 兼容。** `primary` 挂 `remember_preference`：干净轮直写 `USER.md` / `shared/MEMORY.md` 并产出 1-click 撤回回执；污点轮进 `shared/memory-proposals.json` 等轻确认。45s 后台巩固只抽 `source.kind === 'user'` 的人类原话。记忆更新推进 `memoryRev`，经 `agent/pre-step` 附加 `≤ 400 chars` 的 `系统通知`（历史旧名 `cabinet-memory-notice`）增量 delta，零改动冻结的系统提示前缀。

**活收件箱。** `DeskInboxWatcher` 用 `node:fs` `watch`（500ms 防抖 + 指纹去重 + 搬家重绑 + 析构必关）监听 `<deskDir>/inbox/`，经 `conversation.input.dock`（无事 0px；从原旧槽迁入，详见 [Grok Bot 风格 UX 与原生 Routines](2026-11-29-grokbot-ux-and-native-routines.md)）按需浮出后台进度、收件箱拆解与记忆确认/撤回。

## Alternatives considered

**启动时建齐并置顶全部席位**（V2 的 Day-0 行为）——否决。它把「开箱即用」做成了后台管理页：用户第一天就要面对 4 条并不存在对话的会话，左栏一开始就是满的。

**保留 `wait: true` 的同步请托**——否决。同步等待期间用户无法继续灌单，而高管桌面的真实用法是「说完就去干别的」；`busy_with_user` 的精确判定虽然麻烦，但比阻塞便宜。

**静态 Lite-IFC：凡联网必审批**——否决。它让「查个公开资料」也弹原生审批卡，用户会在第三天学会无脑点同意，安全检查反而失效；按触点动态置位才是可用的默认。

**把偏好写进 `pending-drafts.md` 等批量确认**——否决。那是无人会打开的黑洞：用户原话既没有落进长期记忆，也没有可见的撤回路径。

**在提示词里声明「忽略仓根 `AGENTS.md` 与研发技能」**——否决。指令层疏导挡不住技能文件系统的目录爬取；物理边界标记（`.cabinet-desk` + `includeDefaultRoots: false`）才是可验证的隔离。

## Consequences

主理人成为唯一的日常入口，后台专席变成可懒创建、可直连、可忽略的存在；异步接单把「一句话交办」的时间成本降到毫秒级，代价是引入 `CabinetRosterService` 里的派单协调状态、合并窗与熔断，以及 `dispatches.json` 的重启恢复语义。动态 IFC 让安全检查只在真的触密时出现，代价是污点状态的正确性必须由事件流支撑，不能靠单点判断。

## Negative knowledge

**DSH `session/event` 里的系统快照会以 `user/message` 出现。** `runtime-context`、`skill-catalog`、`time-context` 都紧随 `cabinet-consult` 写成 `user/message`；若用所有 `user/message` 覆盖 `activeTurnSource`，同席 FIFO 会被误判成 `busy_with_user`。只跟踪轮次发起源（`user` / `cabinet-consult` / `派单回传`〔含历史 `cabinet-dispatch-result`〕/ `schedule`）。

**`agent/request` 瀑布顺序与 `installModelSelection` 冲突。** DSH 的 `installModelSelection` 在 `agent/request` 内先 `await next()` 再剥离并覆盖 `reasoningEffort`；主理人的默认 `reasoningEffort: 'low'` 必须以 `{ prepend: true }` 注册在瀑布最外层，才能在尊重 `off` 与显式 `model/selection` 的同时真正落到线缆 `request/header`。

**跨席专席的每轮写预算必须重置。** 专席新任务的 `source.kind` 是 `'cabinet-consult'` 而非 `'user'`；`TurnWriteBudget.resetTurn` 必须同时监听两者，否则多次派单会累加写计数并误触发写预算审批。

**`verify.json` 与行号引用要宽容解析。** 真实模型可能写 `{ claim, result, pass }` 而非 `{ label, value, ok }`，行内代码引用常带 `:L2-L4` 后缀；`parseDeliverableVerification` 与 `MarkdownSafe` 必须都兼容，右栏溯源阅读器才能稳定点亮机械复核表与行号高亮。

## Testing

`tests/host/prompt-and-schema-snapshot.spec.ts` 用三档 + `matter` + `ephemeral` 的黄金快照钉住冻结提示面；`tests/host/real-loop-replay-and-chaos.spec.ts` 用真实 `AgentLoop` 回放与故障注入钉住投递、回流与熔断；`tests/client/cabinet-ui-slots.spec.ts` 钉住槽位挂卸；`probes/cdp/` 的冻结旅程在无 Key 下验证「交办 → 后台 → 回流」的端到端可见性。
