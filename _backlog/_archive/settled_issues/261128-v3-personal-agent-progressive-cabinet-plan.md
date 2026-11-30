---
status: 已结
opened: 2026-11-28
---

# 收口卡：V3 Personal Agent 落地总计划 —— 前台唯一主理人、异步并行回流与后台专业幕僚室

> 立卡：2026-11-28 ｜ 状态：已结 ｜ 类型：Feature ｜ 毕业：做现在 ｜ 去向：implemented ｜ 审查：agent ｜ 可关闭：是 ｜ 结案：2026-11-29

**问题与期望结果：** V2（`0.2.0`）已打牢零耦合纯核、物理三档隔离与 `<1,000` 行极薄原生客户端，但 2026-11-28 实机试用暴露出产品心智与运行态落差——开机即弹四席管理后台、仓内 `AGENTS.md` 与研发技能泄漏进幕僚、随口聊两句就硬造 3 份空白表单、`cabinet_ask` 同步阻塞 90 秒无法连续灌任务、联网后用户原话被关进不可见草稿箱。本计划在**100% 复用 V2 工程底座与安全红线**的前提下，将产品体验升级至 **V3：前台唯一低摩擦、秒回不阻塞的「私人主理人」，后台按需掀盖的「专业幕僚室（安全与核验示范层）」**。
**当前情况：** `S0–S5`、`S5+`、可观测性/快速对话打磨及 2026-11-29 全新隔离 Day-0 对照 8 剧本交互原型（[v3-personal-agent-ux-prototype.html](../research/261128-v3-personal-agent-ui-ux-architecture/v3-personal-agent-ux-prototype.html)）的逐页真机 CDP 走查已全部闭环（详见 [V3 深度研究](../research/261128-v3-personal-agent-ui-ux-architecture/261128-v3-diagnosis-and-progressive-architecture.md) 与正式决定笔记 [2026-11-28-v3-personal-agent-progressive-cabinet.md](../../../notes/implemented/feature/2026-11-28-v3-personal-agent-progressive-cabinet.md)）；`v3/personal-agent` 全套锚点快进合入 `master`，本卡与 `261128-v3-personal-agent-ui-ux-architecture` 研究专题同步归档。
**未决问题：** 无（12 条验收标准与原型 8 剧本逐页实机走查均已通过，顺手修复右栏溯源阅读器对中文文件名引文与 `**` 粗体解析；客户端严格守在 998 / 1,000 行）。
**下一步：** 已结案归档；后续新需求按新 issue 立卡推进。

---

## 外部结果三要素

- **触发条件**：用户在桌面端启动 `pnpm start`（或将包安装/升级到干净 DSH profile）打开 Web/Desktop，把本产品当作日常企业级 Personal Agent 连续使用，并在需要专业核验或安全审阅时进入后台幕僚室。
- **用户得到什么**：
  1. **开机即聊的唯一前台主理人（Layer 1 · 90% 日常）**：首屏直接进入唯一置顶的「私人主理人」对话（左栏极致干净、无四席迷宫与僵尸会话），具备 **L0 轻对话 / L1 轻量办事与记录 / L2 正式核验交付** 三级节奏，彻底终结“随口聊两句就硬造三份空白表”；
  2. **Muse / Dots 级非阻塞连续灌单体验**：前台低 reasoning 档 + 非阻塞 `cabinet_ask(wait: false)`，每句话 ~2–4 秒内秒回接单并立刻释放输入框（且严禁前台心算猜数）；后台多幕僚真并行消化、同席连灌走原生 `followup` 严格 FIFO 排队（不报 `busy_with_user`），干完经 `primaryAgent.followup()`（`form: 'notice'`）自动回流汇报，正在忙时礼貌排队不打断；
  3. **丝滑与安全兼得的动态 Lite-IFC + 活记忆**：未触及机密的纯公网检索免弹窗直通并记审计 `allowed-clean-query`，一旦读取机密文件或接收 `cabinet-sealed` 财务数据后外发公网必弹原生 SHA-256 审批卡；来源分轨记忆将用户显式偏好以 1 行轻确认/撤回条落盘 `USER.md` / `shared/MEMORY.md` 并通过 B8 兼容增量 delta 下轮即刻生效，不再把主人原话丢进黑洞草稿箱；
  4. **活收件箱 + 统一日常节律**：往 `<deskDir>/inbox/` 拖入 PDF/Excel/CSV 后 `composer.dock` 即刻浮出感知条一键派发拆解；由主理人统一持有原生 `schedule` 编排跨席周期巡检；
  5. **按需掀盖的专业幕僚室（Layer 2 · 10% 高阶/示范）**：顶栏 `幕僚室` 胶囊一键直达，可审视三档物理隔离编成、1v1 直连断网财务官/外联调研官、安全克隆新专席、直编记忆与裁决冲突、查看全链路 Lite-IFC 审计流水与右栏 `SourceLinkedReader` 绿色机械复核表/原文行号高亮。
- **完成条件**：`S0–S5` 全部交付并满足文末 `## 验收标准` 全部 12 条硬指标，5 个真机黄金剧本在隔离 dev home + 真实 LLM + 无头 Chrome CDP 下录得通过证据（浏览器 `consoleProblems=0`、`exceptions=0`），`pnpm check`、`pnpm export-dist`、`pnpm release-smoke` 与 V2→V3 升级冒烟全绿。

---

## Goal-Driven 执行协议（`/goal` 自主推进纪律）

> 本节专为长程 `/goal` 或跨对话接力编写，确保任何执行 Agent 按确定性轨道推进、不跑偏、不假绿。

1. **分支与锚点纪律**：从当前 `master` 切出专用分支 `v3/personal-agent`；**每完成 1 个垂直切片（`S0`..`S5`）必须同时交付「代码 + 单元/集成测试 + 契约更新」并在本片验收全绿后落 1 个独立 Commit 锚点**，实时回填下方 `## 切片台账`。
2. **六条不可破红线**：
   - **绝不碰 `vendor/dsh/`**（只读铁律，Gate 5 机械阻断）；
   - **绝不禁用原生 `ui-sidebar`**（Gate 3）；
   - **前端 `packages/dsh-smart-assistant/src/client/` 优先死守 `< 1,000` 行**（先在 S4 瘦身腾挪再加 V3 槽位；若经尽全力压缩仍无法低于 1,000 行，**必须停下上报用户审批**，严禁私自放宽门禁）；
   - **绝不把三档合一回单进程全权限**（`cabinet-general` / `cabinet-external` / `cabinet-sealed` 物理裁剪纹丝不动）；
   - **绝不用 DSH Subagent 顶替常驻幕僚根会话**，严守 4 条跨版本护栏（禁 `agents.roots()`、`agents.resume()`、`settings.register()`、手写 JSONL，自定义消息源交叉 `& ContextFormed`）；
   - **运行时核心零示范席位 ID 硬编码**（Gate 1，前台主理人一律通过声明式 `primary` 字段识别）。
3. **禁止“测绿即过”的硬证据要求**：
   - `S0` 必须实查真实 dev 会话日志的 `request/header` 与 `<available_skills>`，证明 0 仓库 `AGENTS.md`、0 研发技能泄漏；
   - `S2` 必须跑真实 DSH Cordis 异步并行 + 同席 FIFO + `followup` 回流集成测试；
   - `S4` 必须实跑 `wc -l packages/dsh-smart-assistant/src/client/**/*.ts` 证明 `< 1,000` 行 + `pnpm build` + `webui-preflight.mjs` 绿灯；
   - `S5` 必须跑真实 DeepSeek LLM + 无头 Chrome CDP 逐屏截图取证（`consoleProblems=0`、`exceptions=0`）并做 V2 旧 `cabinet.yaml`（无 `primary` 字段）平滑升级冒烟。
4. **遇阻停点（触发即转 `等人拍板`，绝不强行绕过）**：
   - 发现必须修改 `vendor/dsh` 才能绕过的平台限制；
   - 客户端源码压缩后仍超 1,000 行需上调预算；
   - 任何安全门禁出现与产品体验不可调和的冲突。

---

## 切片台账（跨对话 / `/goal` 唯一进度源）

| 切片 | 主题 | 状态 | 核心交付与必过证据 | 提交锚点 |
|---|---|---|---|---|
| **S0** | 止血去噪与无菌基线 | **已完成** | `.cabinet-desk` 边界标记 + `cordis.patch.yml` 三档 `projectRootMarkers: ['.cabinet-desk', '.git']` & `skill-filesystem` `includeDefaultRoots: false`；`roster-bridge.ts` 清理过期幕僚置顶；4 席 `SOUL.md` + `work-delivery`/`management-breakdown` 落地 L0/L1/L2 节奏与禁心算/禁承诺日程。**实机证据**（`runtime/tmp/v3-ux-audit/s0-live-probe.json`，真实 `--profile dev` 新会话 `session-9ae9cb78`）：`repoAgentsLeaked=false`、`skillCount=12`、`leakedDevSkills=[]`、`writeCallCount=0`、`newDeliverables=[]`、395 字自然短复、`consoleProblems=[]`；`pnpm check` 15 套件 77/77 + 17/17 全绿 | `324ab60` |
| **S1** | `cabinet-core` 纯核升级 | **已完成** | `SeatSpec.primary` 声明式主入口 + `resolvePrimarySeat`（兼容 V2 无 `primary` 回退、多 `primary` 与非 `cabinet-general` 拒收、`cloneSeatSafe` 强制剥离）；动态 `evaluateCrossSeatTransfer`（干净公开查询直通 `allowed-clean-query`，`confidentialRead`/`contextFiles`/敏感路径或凭据载荷必弹 SHA-256 `ask`）；新增 `brain/proposals.ts`（来源分轨记忆提案、`USER.md`/`shared/MEMORY.md` 原子写入与一键撤回、200 行上限与注入硬拒）及 `roster/dispatches.ts`（`DispatchRecord` 原子持久化与重启标 `interrupted`）；示范模板标 `primary: true` 与 `私人主理人`。`pnpm check` 15 套件 79/79 + 17/17 全绿 | `065b05e` |
| **S2** | 宿主异步接单与回流引擎 | **已完成** | `cabinet_ask` 默认非阻塞（`wait: false`）并支持 `title` 参数；跨席真并行 + 同席 `followup` 严格 FIFO（仅真 1v1 人类会话或待审批才报 `busy_with_user`）；`'session/event'` `dispatchId` 全状态机 + `waiting_approval` 即时透传 + 动态污点同步（`sealed`→`confidentialRead`、`external`→`untrustedInput`+`<untrusted_external_data>`；`ifc-hooks.ts` 同步扩充授权私有目录读污点）+ 1.5s 合并窗 + `primaryAgent.followup()`（`cabinet-dispatch-result`, `form:'notice'`）安全回流 + `maxConsecutiveWakes=3` 熔断（人类发声重置）；`dispatches.json` 启动标 `interrupted`；主理人默认 `reasoningEffort: 'low'`（尊重 `off` 与显式用户选择）；`reconcileSeats` 仅唯一置顶 `primary` + `ensureSeatSession` 懒创建后台专席。`pnpm check` 15 套件 80/80 + 17/17 全绿 | `fee39f0` |
| **S3** | 活记忆闭环 + 活收件箱 + 路由 | **已完成** | `brain-hooks.ts` 在声明式 `primary` 席挂载 `remember_preference`（干净轮原子落盘 `USER.md`/`shared/MEMORY.md` + 1-click 撤回回执，污点轮入 `pending` 确认队列并硬拒注入/URL）；45s 后台巩固仅提炼 `source.kind==='user'` 原话；`agent/pre-step` B8 兼容增量 `cabinet-memory-notice`（≤400 chars，冻结系统头零漂移）；新增 `inbox-watcher.ts` 监听 `<deskDir>/inbox/`（500ms 防抖+指纹去重+搬家重建+析构关闭）；`/api/cabinet.state` 扩充 `primarySeatId`/`activeDispatches`/`memoryProposals`/`inboxArrivals`，新增认证端点 `POST /api/cabinet.{memory-proposal,inbox,seat-direct,dispatch}`。`pnpm check` 15 套件 82/82 + 17/17 全绿 | `8ee0368` |
| **S4** | V3 极薄原生 UI（`<1,000` 行） | **已完成** | 瘦身 `cabinet-panel.ts`（249→200 行）与 `chrome/contracts.ts`（60→28 行）；新增 `ambient-dock.ts`（49 行，`conversation.composer.dock`，无事 0px，活跃态呈现后台消化/待确认/中断/收件箱拆解/记忆确认与一键撤回）；升级 `sidebar-slots.ts`（`conversation.hero.options` 温和主理人身份卡去黑话 + `conversation.session.header.utilities` 顶栏 `幕僚室 · N 专席` 与 `← 返回主理人` 胶囊）；反转 Day-0 直达 `maybeFocusPrimaryOnDay0`；幕僚室支持懒专席 `1v1 直连`。**硬证据**：`src/client/**/*.ts` 总计 **982 行（`< 1,000`）**（`v2-bundle.spec.ts` 新增机械锁）、`pnpm check` 15 套件 84/84 + 17/17 全绿、`pnpm start --fresh` + `probes/cdp/webui-preflight.mjs` 绿灯（71 entries） | `87eaabb` |
| **S5** | 5 剧本真机 CDP 验收 + 文档发包收口 | **已完成** | 实机 CDP 跑通全部 5 个 V3 黄金剧本（`runtime/tmp/v3-ux-audit/s5-report.json` + `s5-{a,b,c,d,e}-*.png`，`consoleProblems=0`、`exceptions=0`）并就地修复 5 项联调缺陷（`TURN_INITIATING_SOURCES` 过滤防假忙、`agent/request` `{ prepend: true }` 真正落盘 `reasoningEffort:'low'`、专席 `cabinet-consult` 重置写预算、`verify.json` `claim/result/pass` + `MarkdownSafe` `:L2-L4` 行号解析、`ambient-dock` 优先 `user-explicit` 提案）；客户端总计 **983 行（`< 1,000`）**；同步 `docs/contracts/{product,presets,security,data-model}.md`、`docs/architecture.md`、`docs/decisions.md`（V3-D1..V3-D5）与 `notes/implemented/feature/2026-11-28-v3-personal-agent-progressive-cabinet.md`；V2→V3 无 `primary` 平滑升级冒烟全绿（`v2-upgrade-smoke.json`）；`pnpm check`（84/84 + 17/17）、`pnpm export-dist`、`pnpm release-smoke` 全绿 | `70d8e10` |
| **S5+** | 首屏去噪 + Hero 起步胶囊 + `remember_preference` 原地无损替换与裸写硬拦截 | **已完成** | `cordis.patch.yml` 禁用 4 个低价值入口（`ui-plugin-manager` / `ui-schedule` / `entry-customization` / `ui-sidebar-terminal`，保留 `ui-sidebar` 及 Host `schedule`+`tool-schedule`）并登记 `docs/contracts/product.md`（Gate 8）；`sidebar-slots.ts` 主理人空白 Hero 补齐 3 个一键起步胶囊（官方 `inputActions.setDraft`，客户端总计 **995 / 1,000 行**）；`cabinet-core` `checkHardGuardSync` 同步硬拦截对 `USER.md`/`shared/MEMORY.md` 的裸 `write`/`edit`（根治工作区外 `danger-full-access` 提权弹窗），`proposals.ts` + `remember_preference` 支持 `replaces` / 同类粗体标签原地无损替换与精确一键撤回。**实机 CDP 证据**（`runtime/tmp/v3-ux-audit/s5-final-polish-report.json` + `s5-clean-day0-starters.png`）：单工作区洁净首屏、5 项红框入口全隐、`approvalAskedCount=0`、`edit/write=0`、`USER.md` 原地替换无重复行、同进程下轮 B8 `cabinet-memory-notice`（134 chars）注入且 `request/header=1` 冻结零漂移、`consoleProblems=0`、`exceptions=0`；`pnpm check`（84/84 + 17/17）、`pnpm export-dist`、`pnpm release-smoke` 全绿 | `45bbe97` |
| **终验收口** | 8 剧本原型逐页实机 CDP 对照 + 右栏中文引文修复 + 合入归档 | **已完成** | 全新零污染 Day-0 隔离实例（`runtime/tmp/v3-proto-walkthrough/`）逐页实机走完原型 8 剧本 + 幕僚室 4 Tab + 安全克隆第 5 席 + 1v1 直连 + 右栏溯源 + 轮转新篇章并全量审图；`pnpm diagnose --cabinet` 实证 `hdrs=1`、`cacheHit=93.5%`、主理人 `effort=low`/专席 `effort=high`、浏览器 `consoleProblems=0`/`exceptions=0`；顺手修复前后端中文文件名引文（`inbox/Q3-AI标的财务明细.csv:L2-L3`）与右栏事实 `**` 粗体剥离（0 行净增，客户端 **998 / 1,000 行**），`pnpm check` 17 套件 91/91 + 17/17 全绿，归档并快进合入 `master` | 本次结案提交 |

---

## 方案与取舍（五维全链路设计）

### 一、技术架构与数据流向（Host + `cabinet-core`）

1. **Dev 上下文污染根治（S0）**：
   - 根因：`runtime/harness-home/cabinet/desk` 位于本 git 仓库子目录内，`dsh-agent-instructions` 与 `dsh-skill-filesystem` 沿父目录爬到仓库根拾取了 `AGENTS.md`（5,578 字）与 `.agents/skills/`（6 个研发技能）。
   - 解法：先检查 `dsh-agent-instructions` / `dsh-skill-filesystem` 在 `vendor/dsh` 的配置边界（是否支持禁止向上越界，或在 dev 启动/setup 阶段将 dev 默认 `deskDir` 隔离到不继承仓根指令的路径，或在 `tools/dev/setup.sh` 明确隔离），确保**零修改 `vendor/dsh`** 且运行态会话 `<available_skills>` 仅含 12 篇策展英文技能、零仓库 `AGENTS.md`。
2. **声明式 `primary` 席位与向下兼容（S1）**：
   - `SeatSpec` 新增可选 `primary?: boolean`（`seeds/default-showcase/cabinet.yaml` 在示范主理人席标 `primary: true`）；
   - `resolvePrimarySeat(manifest)`：显式 `primary: true` 优先（多于 1 个校验拒收）；缺省（已有 V2 老用户升级）自动回退到首个 `disabled !== true && canDispatch === true` 席位，再回退首个启用席位；
   - `cloneSeatSafe` 强制剥离 `primary`（置 `false`/省略），保证任何克隆永远不产生双主入口。
3. **DSH 非阻塞异步接单与自动回流状态机（S2，已实机实验验证）**：
   ```text
   User Input ──▶ Primary (reasoningEffort:'low')
                    ├── L0 轻对话 / L1 记偏好 / 设日程 ──▶ <3s 同步直答
                    └── L1/L2 重活 ──▶ cabinet_ask(to, title, brief, wait:false) (<50ms)
                                          │  1.5–3.5s 秒回确认收单（禁心算猜数）→ 回 idle 释放输入框
                                          ▼
                                 Target Root Session (research || finance 真并行；同席 followup 严格 FIFO)
                                          │  ctx.on('session/event'):
                                          │    user/message(cabinet-consult) → running
                                          │    approval/asked | ask_user_question → waiting_approval（立刻回告）
                                          │    turn/end → done
                                          ▼
                                 AsyncDispatchCoordinator
                                   1) 同步 Lite-IFC 污点（sealed→confidentialRead / external→untrustedInput+wrap）
                                   2) 1.5s 短窗合并（Coalescing）防刷屏
                                   3) resolveAgent(primarySid) + primary.followup(cabinet-dispatch-result, form:'notice')
                                      （绝不用 inject() 避开 driver 退休竞态；maxConsecutiveWakes=3 熔断）
                                          ▼
                                 Primary 自动唤醒（空闲即报 / 忙时排在用户当前轮后礼貌汇报）
                                 ui-chat 原生折叠为 TurnTriggerNodeView（不画成用户气泡）
   ```
   - 持久化兜底：在途 `DispatchRecord` 同步原子落盘 `<cabinetHome>/dispatches.json`；进程重启时将残留 `queued`/`running` 标为 `interrupted`，在主理人或 `dock` 给出一键重跑/忽略提示。
4. **动态 `confidentialRead` Lite-IFC 门控（S1 + S2）**：
   - 补齐动态机密污点来源：读取 `shared/confidential/`、读取任何显式授权私有目录、或收到 `cabinet-sealed` 席 `cabinet_ask` 结果时立即 `markConfidential(sid, source)`；
   - `evaluateCrossSeatTransfer`：仅当 `fromTaint.confidentialRead === true`、或 `contextFiles.length > 0`、或 `brief` 命中敏感载荷特征（绝对/私密路径、凭据样式等）时才弹原生 SHA-256 审批卡；干净公开查询直接 `allow` 并落审计 `allowed-clean-query`。
5. **来源分轨活记忆 + B8 增量 Delta（S1 + S3）**：
   - 新增受控工具 `remember_preference`（仅挂 `primary`）：非污点轮直接原子写入 `USER.md` / `shared/MEMORY.md` 并产出 1 行可撤回回执；污点轮（`untrustedInput === true`）产出 `pending` 确认提案推给 `composer.dock`（用户点一下即转正，绝不丢进不可见草稿箱）；
   - 后台 45s 无工具巩固器仅抽 `user/message (source.kind === 'user')` 片段，防止助手脑补或外部文本污染记忆；
   - `memoryRev` 变化时，不改写冻结的系统提示头（100% 保住 B8 Prompt Cache），在下一轮以 `cabinet-memory-notice`（`& ContextFormed`，≤ 400 chars）注入增量 diff。
6. **活收件箱感知（S3）**：
   - `src/host/inbox-watcher.ts` 用 `node:fs` `watch` + 500ms 防抖监听 `<deskDir>/inbox/` 新落入文档，经 `/api/cabinet.state` 推给前端 `composer.dock`；6 步换工作台搬家时无缝重建 watcher，卸载时经 `ctx.effect` 彻底释放。

### 二、UI 槽位设计与 `<1,000` 行前端预算方案（S4）

现行 `packages/dsh-smart-assistant/src/client/` 共 **989 行**（余量 11 行）。S4 严守 `<1,000` 行预算，采用**「先瘦身 80 行，再补齐 V3 槽位 75 行」**：

| 槽位（全部为 `vendor/dsh` 官方声明） | V3 UI 职责 | 预算控制 |
|---|---|---|
| `conversation.hero.options` | 主理人空白首屏：简洁身份提示 + 3 个一键起步建议（去密级黑话） | 改造既有 `sidebar-slots.ts`（+10 行） |
| `conversation.session.header.utilities` | 主理人顶栏右侧极轻胶囊 `幕僚室 · N 专席`（有待裁决冲突亮橙点）；专席 1v1 顶栏显示 `返回私人主理人` | 新增进 `sidebar-slots.ts`（+18 行） |
| `conversation.composer.dock` | 按需显现的 1 行动态胶囊（无事 0 px 隐藏）：① `⏳ 后台消化中 (N)`（2s 轻量轮询，归零即停）、② `📥 收件箱新文件 [拆解 / 忽略]`、③ `💡 记忆确认/回执 [确认 / 撤回]` | 新建极薄 `ambient-dock.ts`（≤ 55 行） |
| `sidebar.panellist` + `main[key='cabinet']` | 重定位为「幕僚室（专业视图）」，区分 Layer 1 主理人与 Layer 2 后台隔离幕僚团（一键 1v1 直连、安全克隆、档案与冲突、交付物、安全审计） | 瘦身重构 `cabinet-panel.ts`（249 → ≤ 180 行，净省 ~70 行） |
| `sidebar.right.pane.tab` | 保持既有两阶段 `SourceLinkedReader`（绿色机械复核表 + 原文行号高亮 + 窄/宽切换） | 0 净增 |

### 三、UX 交互流向与对话/交付节奏（S0 + S4）

1. **左栏极简**：默认只置顶 1 条「私人主理人」会话；后台 3 位幕僚采用**懒创建 + 默认不置顶**（首次 `cabinet_ask` 或在幕僚室点「1v1 直连」时创建/展开，需要人工审批时靠原生待审批橙点自然浮出）。
2. **对话节奏 L0 / L1 / L2 硬守卫**：
   - **L0（随口聊/直觉校准）**：≤ 250–300 字短回复 + 1 个轻追问，**严禁**写任何 `deliverables/` 文件；
   - **L1（轻量办事/调研/记偏好/排期）**：结论先行 + 玻璃箱归属提示，默认不强造交付目录；
   - **L2（真实材料或明确要正式包）**：落 `deliverables/<YYYY-MM-DD>-<slug>/` + 离线 `cabinet_calc` + `verify_deliverable` + `present` 文件卡唤起右栏溯源。
3. **统一节律闭环**：由主理人统一创建和管理原生 `schedule`，到点唤醒后自动按需单跳委派 `research`/`finance`，消灭「调研席承诺建日程却无工具」的断层。

### 四、测试资产影响矩阵（防假绿全清单）

| 测试文件 | 受 V3 影响需同步迁移的既有断言 | V3 必须新增的测试资产 |
|---|---|---|
| [`tests/core/roster-and-rotation.spec.ts`](../../../tests/core/roster-and-rotation.spec.ts) | 无破坏性变更 | `primary` 声明解析、V2 无 `primary` 旧表兼容回退、多 `primary` 拒收、安全克隆强制剥离 `primary`、`DispatchRecord` 状态迁移与重启标 `interrupted` |
| [`tests/core/ifc-and-calc.spec.ts`](../../../tests/core/ifc-and-calc.spec.ts) | 既有「静态 `confidential` 向 `external` 一律弹 `ask`」用例需更新为精确区分干净查询 vs 涉密污点 | 动态 `confidentialRead` 矩阵（干净公开直通 `allowed-clean-query` / 读机密后必弹 `ask` / 带 `contextFiles` 必弹 `ask` / 载荷含敏感路径必弹 `ask` / 子代理继承 `confidentialRead`） |
| [`tests/core/brain-and-verify.spec.ts`](../../../tests/core/brain-and-verify.spec.ts) | 保留外部注入封顶与冲突冻结 | 来源分轨记忆提案（`untrusted` 态显式用户偏好入轻确认队列而非黑洞丢弃、外部注入文本硬拒）、`USER.md` 原子更新与一键撤回、200 行上限守卫 |
| [`tests/host/cabinet-host-and-roster.spec.ts`](../../../tests/host/cabinet-host-and-roster.spec.ts) | 更新「启动全 4 席 `pinSession`」与 `cabinet_ask` 默认 `wait` 参数断言（显式 `wait: true` 保留防死锁回归） | 异步跨席真并行、同席 `followup` 严格 FIFO、真 1v1 占线 `busy_with_user`、`waiting_approval` 透传、污点同步 + 1.5s 合并 + `primary.followup()` 回流 + `maxConsecutiveWakes` 熔断、`agent/request` 主理人低 effort 覆盖、B8 冻结头 + 增量记忆 delta 注入、重复工作区清理 |
| [`tests/host/cabinet-routes.spec.ts`](../../../tests/host/cabinet-routes.spec.ts) | `/api/cabinet.state` 快照结构扩展字段 | `POST /api/cabinet.memory-proposal`（confirm/revert/dismiss）、`POST /api/cabinet.inbox`、`POST /api/cabinet.seat-direct` 懒唤醒、未认证 401 / 路径越界 403、`inbox-watcher` 防抖/搬家迁移/卸载清理 |
| [`tests/client/cabinet-ui-slots.spec.ts`](../../../tests/client/cabinet-ui-slots.spec.ts) | 迁移旧 `maybeOpenCabinetOnDay0` 自动跳 `cabinet` 面板断言为「Day-0 自动聚焦 `primary` 主理人」 | `header.utilities` 幕僚室胶囊与冲突红点、`composer.dock` 三态渲染（队列/收件箱/记忆确认）与无事 0px 隐藏、确认/撤回交互、1v1 专席返回主理人 |
| [`tests/checks/v2-gates.test.mjs`](../../../tests/checks/v2-gates.test.mjs) & [`tests/composition/v2-bundle.spec.ts`](../../../tests/composition/v2-bundle.spec.ts) | 保持全部 17 项门禁与 bare ESM 自证不变绿 | 新增「客户端源码行数 `< 1,000`」机械校验与运行态 `<available_skills>` 0 研发技能回归检查 |
| 真机 CDP 剧本（`runtime/tmp/v3-ux-audit/`） | 替代 V2 7 剧本对照 | 5 个 V3 黄金剧本（Day-0+L0 / 连灌3单并行回流 / 活收件箱+右栏溯源 / 真涉密审批+活记忆 / 掀盖幕僚室+1v1+克隆）逐屏截图与 `consoleProblems=0` |

---

## 验收标准

1. **S0 零上下文泄漏与对话节奏治本**：真实 dev 实例会话日志（`request/header` + 注入消息）实证 **0 仓库 `AGENTS.md`、0 个研发维护技能**进入运行态幕僚；侧栏无重名「高管幕僚台」与测试僵尸置顶；随口聊「牙疼」「脑子热想买公司」严格触发 L0（0 文件写入、无空白表单）；`cabinet-external` 提示词零承诺 `schedule_create`。
2. **前台唯一主理人与渐进显露成立**：Day-0 冷启动直接进入唯一置顶的声明式 `primary` 主理人对话（不强跳四席管理后台）；左栏默认仅 1 条置顶会话，后台幕僚按需懒创建不霸占置顶位；顶栏 `幕僚室` 胶囊可一键掀盖进入 Layer 2 并支持 1v1 直连与返回主理人。
3. **非阻塞异步接单、并行与 FIFO 实机通过**：连续向主理人灌入 3 个重任务（跨 `research` + `finance` 且含同席连派）+ 1 条 L0 闲聊——前台每句在 ~2–4s 内收单回复并释放输入框（且财务收单句零心算猜数）；跨席真实并行重叠执行；同席走原生 `followup` 严格 FIFO（0 `busy_with_user` 误拒）；后台干完经 `primaryAgent.followup()`（`form: 'notice'`）自动回流汇报，主理人忙时礼貌排队零打断、零循环派单；进程重启时 `dispatches.json` 正确标出 `interrupted`。
4. **动态 Lite-IFC 精准门控（丝滑与安全双过关）**：本会话未触及机密且无附件的纯公网检索免弹窗直通并记审计 `allowed-clean-query`；一旦读取机密目录、授权私有目录或接收 `cabinet-sealed` 结果后，`confidentialRead` 动态置位，后续向 `cabinet-external` 发简报**100% 触发原生 SHA-256 审批卡**；同步 `checkHardGuard` 硬拒凭据/软链/越权读依然先于任何审批生效。
5. **来源分轨活记忆与 B8 Prompt Cache 兼容**：干净轮显式偏好可即时落盘并展示 1 行可撤回回执；涉外网污点轮用户原话经轻确认条落盘 `USER.md` / `shared/MEMORY.md`（不进黑洞草稿箱），同时外部网页注入仍被硬拦截；记忆更新后通过 `cabinet-memory-notice` 增量 delta 在下一轮生效且不破坏首轮冻结系统提示前缀。
6. **活收件箱与右栏溯源闭环**：向 `<deskDir>/inbox/` 落入财务 CSV/Excel 后 `composer.dock` 自动浮出感知条，一键交主理人派断网财务官执行 `cabinet_calc` + `verify_deliverable` 绿灯，主对话呈现交付卡片并能在右栏 `SourceLinkedReader` 展示绿色机械复核表与原文 `L2–L4` 行号高亮；更换 `deskDir` 后 watcher 无损迁移且卸载零句柄泄漏。
7. **统一节律编排**：主理人通过原生 `schedule_create` 创建跨席周期巡检，到点唤醒后单跳拉起隔离 `research` 联网汇总，不打断用户当前操作。
8. **客户端极薄红线与原生槽位纯度**：`packages/dsh-smart-assistant/src/client/` 总源码严格 **`< 1,000` 行**（零 DOM 魔改、零禁用 `ui-sidebar`、100% 消费 DSH 官方声明槽位）。
9. **全套 V2 工程铁律零退化**：`cabinet-core` 零 `@deepseek-ai/*` 依赖、运行时核心零示范席位 ID 硬编码、4 条 DSH 跨版本护栏全绿、`vendor/dsh` 0 改动、Headless `dev-task` 无 pending 启动。
10. **V2→V3 平滑升级兼容**：既有 V2 用户目录（`cabinet.yaml` 无 `primary` 字段、已有自定义 `USER.md` 与 `MEMORY.md`）升级后零数据覆盖、自动识别主入口并正常启动。
11. **5 个 V3 黄金剧本真机 CDP 验收通过**：隔离 dev home + 真实 DeepSeek LLM + 无头 Chrome CDP 全流程跑通，浏览器 `consoleProblems = 0`、`exceptions = 0`。
12. **全仓验证与干净分发全绿**：`pnpm check`（typecheck + build + test + verify 17/17）、`pnpm export-dist` 与 `pnpm release-smoke` 全部绿灯通过，且文档合同（`docs/contracts/*`、`docs/decisions.md`、`notes/implemented/`）同步无漂移。

---

## 默认建议定案（供拍板或直接按默认启动 `/goal`）

以下 4 项已在 V3 研究中充分权衡；若用户无额外修改，启动 `/goal` 时将直接按推荐默认值推进：

| 决策点 | 推荐默认值 | 理由 |
|---|---|---|
| **D1 · 前台主理人默认气质** | **贴身通用个人代理**（口语自然、生活与工作都接，进入商业/财务深水区再拉专业幕僚托底） | 最贴近 Muse / Dots 体感，避免日常随口一问就被公文腔劝退 |
| **D2 · 后台幕僚左栏策略** | **方案 A（懒创建 + 仅主理人唯一置顶）** | 日常左栏极致干净；首次委派或进幕僚室 1v1 直连时按需建原生根会话，不破「1 席 = 1 根会话」 |
| **D3 · Stage 3 走出孤岛第一示范** | **A + B 优先进核心（`desk/inbox/` 活感知 + 主理人统一跨席周期巡检）**；外部只读邮件/日历 MCP 作为独立可选外挂后置 | 零外部账号配置门槛即可开箱体验「放文件自动拆解 + 按周自动巡检」，且严格守住 Gate 8 核心闭包 |
| **D4 · 客户端 `<1,000` 行红线** | **先在 S4 瘦身 `cabinet-panel.ts` 死守 `<1,000` 行**；仅当实测无法压入时暂停请示 | 维持极薄原生插件哲学，杜绝滑回 V1 重壳 |

---

## 风险矩阵与回退机制

| 风险 | 阶段 | 缓解与回退 |
|---|---|---|
| **R1 · Dev 隔离方案误伤用户真实工作目录** | S0 | 只隔离 dev harness 的仓内默认路径或指令查找边界，不修改 `vendor/dsh`，并用单测验证用户自定义含业务说明目录仍正常工作 |
| **R2 · 异步回流引发主理人二次派单死循环或刷屏** | S2 | 1.5s 合并窗 + `cabinet-dispatch-result` 显式禁止再派单提示 + `maxConsecutiveWakes = 3` 硬熔断（仅用户发新消息重置） |
| **R3 · 动态 IFC 漏判涉密文本直发公网** | S1 / S2 | 除 `confidentialRead` 污点外，叠加 `contextFiles.length > 0` 与敏感路径/凭据/大额内部标识载荷检测双重兜底，并在 `tests/core/ifc-and-calc.spec.ts` 写对抗负例 |
| **R4 · `src/client/` 触碰 1,000 行上限** | S4 | 先瘦身 `cabinet-panel.ts` 腾出 ~80 行空间；逻辑尽量下沉到 Host 渲染（如 `cabinet_ask` `output.render`）与 `cabinet-core`；真超限立即停点上报 |
| **R5 · `fs.watch` 在 macOS/Linux 重复触发或跨搬家泄漏句柄** | S3 | 500ms 路径级防抖 + 已见文件指纹去重 + 6 步搬家原子切换 watcher + `ctx.effect` 析构必关 |

---

## 仍未取

- 用户启动 `/goal` 授权（或对上方 D1–D4 默认建议定案提出调整）。

---

## 关闭条件

- `S0–S5` 全部落地并补齐 `## 切片台账` 实跑证据，12 条 `## 验收标准` 全部通过；
- 撰写 `notes/implemented/<YYYY-MM-DD>-v3-personal-agent-progressive-cabinet.md` 并快进合入 `master`；
- 完成 `审查：agent`（及用户体感验收）后，本卡翻 `status: 已结` / `可关闭：是` 并随 `261128-v3-personal-agent-ui-ux-architecture` 研究专题同步归档。
