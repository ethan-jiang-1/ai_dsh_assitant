# V3 体验架构落地：前台唯一私人主理人、异步并行回流与后台隔离幕僚室

日期：2026-11-28 · 状态：**implemented**（V3 `S0–S5` 在分支 `v3/personal-agent` 全量落地并通过 5 剧本真机 CDP 验收；架构契约同步见 [docs/architecture.md](../../docs/architecture.md) 与 [docs/decisions.md](../../docs/decisions.md)）

## 问题与动机

V2（`0.2.0`）确立了零耦合纯核 `cabinet-core`、三档物理隔离与 `<1,000` 行极薄原生客户端，但真实桌面试用暴露出 5 项产品体感落差：
1. **开机门槛与左栏噪声**：Day-0 自动跳转四席管理后台并一次性建/置顶全部 4 条会话，日常使用像管理后台而非贴身个人代理；
2. **Dev 上下文污染**：`runtime/harness-home/cabinet/desk` 位于仓内子目录，`dsh-agent-instructions` 与 `dsh-skill-filesystem` 沿父目录爬到仓根拾取 `AGENTS.md` 与 6 个研发维护技能；
3. **同步阻塞无法连续灌单**：`cabinet_ask` 默认 `wait: true` 阻塞 90s，主理人运行在默认 `high` 推理档，用户发一句话必须干等；
4. **静态 Lite-IFC 与黑洞草稿箱**：未触密纯公网查询也必弹审批；联网后用户原话偏好被丢进不可见 `pending-drafts.md`；
5. **孤岛交互**：拖进 `<deskDir>/inbox/` 的财务报表缺少主动感知入口。

## 已落地决定（V3-D1..V3-D5）

1. **V3-D1 · 两层渐进显露与无菌工作台**：
   - 声明式 `SeatSpec.primary` + `resolvePrimarySeat`（无 `primary` 的 V2 旧 `cabinet.yaml` 自动回退首个 `canDispatch` 席；`cloneSeatSafe` 强制剥离 `primary`）；
   - Day-0 启动由 `maybeFocusPrimaryOnDay0` 直接聚焦主理人对话，左栏仅唯一置顶 `primary`，其余专席经 `ensureSeatSession` 按需懒创建；顶栏 `conversation.session.header.utilities` 挂载 `幕僚室 · N 专席`（1v1 专席显示 `← 返回私人主理人`）；
   - 干净工作台落 `.cabinet-desk` 边界标记，三档预设声明 `projectRootMarkers: ['.cabinet-desk', '.git']` 与 `skill-filesystem` `includeDefaultRoots: false`，彻底阻断仓根指令与研发技能泄漏。
2. **V3-D2 · 非阻塞异步接单、并行/FIFO 与安全回流**：
   - `cabinet_ask` 默认 `wait: false`（<50ms 返单）；跨席真并行，同席走原生 `targetAgent.followup()` 严格 FIFO，仅当目标处于真实人类 1v1 会话或待审批状态时才拒收 `busy_with_user`；
   - `AsyncDispatchCoordinator` 监听 `'session/event'` 追踪 `dispatchId`，处理 `waiting_approval` 即时提醒、污点同步、1.5s 合并窗、经 `sessionController.resolveAgent` + `primaryAgent.followup()`（`cabinet-dispatch-result`, `form: 'notice'`, 绝不用 `inject()`）回流，并以 `maxConsecutiveWakes = 3` 熔断防循环；`dispatches.json` 在进程重启时自动将未完任务标为 `interrupted`。
3. **V3-D3 · 动态 `confidentialRead` Lite-IFC**：
   - 读取 `shared/confidential/`、任何显式授权私有目录或收到 `cabinet-sealed` 席 `cabinet_ask` 结果时动态置位 `confidentialRead`；未触密且无附件/敏感载荷的纯公网查询直接放行记 `allowed-clean-query`，一旦触密外发公网 100% 触发原生 SHA-256 审批卡。
4. **V3-D4 · 来源分轨活记忆与 B8 Prompt Cache 兼容**：
   - `primary` 挂载 `remember_preference`：干净轮直写 `USER.md`/`shared/MEMORY.md` 并产出 1-click 撤回回执，污点轮入 `shared/memory-proposals.json` 轻确认条；45s 后台巩固仅抽取 `source.kind === 'user'` 人类原话；
   - 记忆更新推进 `memoryRev`，经 `agent/pre-step` 附加 `≤ 400 chars` `cabinet-memory-notice` 增量 delta，零改动冻结的系统提示前缀。
5. **V3-D5 · 活收件箱与 `<1,000` 行客户端硬守卫**：
   - `DeskInboxWatcher` 用 `node:fs` `watch`（500ms 防抖 + 指纹去重 + 搬家重绑 + 析构必关）监听 `<deskDir>/inbox/`，经 `conversation.composer.dock`（`ambient-dock.ts`，无事 0px）按需浮出后台进度、收件箱拆解与记忆确认/撤回；
   - 先瘦身 `cabinet-panel.ts` 与 `chrome/contracts.ts` 再落 V3 槽位，全客户端总计 **983 行（`< 1,000`）**，并在 `tests/composition/v2-bundle.spec.ts` 新增机械行数锁。

## 实机联调负知识（防复犯）

1. **DSH `session/event` 中系统快照会以 `user/message` 出现**：`runtime-context`、`skill-catalog`、`time-context` 均作为 `user/message` 紧随 `cabinet-consult` 写入，若盲目用所有 `user/message` 覆盖 `activeTurnSource` 会误判同席 FIFO 为 `busy_with_user`——必须仅跟踪轮次发起源（`user` / `cabinet-consult` / `cabinet-dispatch-result` / `schedule`）。
2. **`agent/request` 瀑布顺序与 `installModelSelection`**：DSH `installModelSelection` 在 `agent/request` 内先 `await next()` 再剥离并覆盖 `reasoningEffort`；主理人默认 `reasoningEffort: 'low'` 必须以 `{ prepend: true }` 注册在瀑布最外层，才能在尊重 `off` 与显式 `model/selection` 的同时真正落到线缆 `request/header`。
3. **跨席专席的每轮写预算重置**：专席新任务通过 `source.kind === 'cabinet-consult'` 触发而非 `'user'`，`TurnWriteBudget.resetTurn` 必须同时监听 `user` 与 `cabinet-consult`，否则多次派单会累加写计数误触发写预算审批。
4. **`verify.json` 与行号引用兼容**：真实模型可能写出 `{ claim, result, pass }` 而非 `{ label, value, ok }`，且行内代码引用常带 `:L2-L4` 后缀；`parseDeliverableVerification` 与 `MarkdownSafe` 均需兼容两者，右栏溯源阅读器才能稳定点亮机械复核表与行号高亮。
