---
topic: 「幕僚角色」右侧反馈差异深度挖透：上游硬边界、隐藏关联缺陷、全量数据对账与零意外施工蓝图
intent: 在不写生产代码前把 vendor/dsh 硬约束、宿主数据模型缺口、全部兄弟 UI 漂移、安全/IFC 边界、既有测试/CDP 几何契约与 10 类状态边界全部挖透，沉淀可直接 promote 为收口卡的拍板项与切片蓝图
---

# 「幕僚角色」右侧反馈差异深度挖透与零意外施工蓝图

> 承接首轮取证 [261228-role-click-feedback-divergence.md](261228-role-click-feedback-divergence.md)。本文通过全量读取 `vendor/dsh`、`src/core`、`src/host`、`src/client`、既有单测、CDP 探针及实机 `dispatches.json` / `matters.json` / `verification-receipts.json` / `.zstd` 会话事件完成深挖。**本轮只写调研材料，不改源码、不立实施卡。**

## 一、为什么第一轮看到的只是冰山一角（新挖出的 6 个硬坑）

如果只按首轮印象去「改 Hero 文案 + 放宽 `recentDispatches`」，动手时一定会撞到下面 6 个结构性硬坑：

1. **`handleInbox` 劫持「交给主理人拆解」按钮（新安装必复发，非历史残留）**
   - `packages/dsh-smart-assistant/src/host/routes/workflow-routes.ts:100` 在处理 `POST /api/cabinet.inbox` (`action: 'dispatch'`) 时，只要存在任意已启用的 `desk-inbox` 例行，就会直接走 `roster.runRoutineNow(inboxRoutine.id, ...)`。
   - 默认蓝图 `packages/dsh-smart-assistant/packs/executive-cabinet/advisors/finance/seat.yaml:32` 的 `inbox-finance-check` 默认 `enabled: true`。
   - 结果：用户在首页 Dock / Hero / 进展视图点「**交给主理人拆解**」，文件实际被悄悄塞进了 **`finance.currentSessionId`**（哪怕不是财务表格）。这正是 `finance` 变成 `turns=1 / blank=false` 的直接原因——**每一个全新安装都会复发**，而不只是当前 dev home 的偶发历史状态。

2. **交付物 `authorSeatId` 寄生在 SHA-256 核验回执上（架构级错位）**
   - 实机 19 份交付包里 `hasVerifyJson = false`（19/19 全无 `verification.json`）。
   - `host/routes/deliverable-routes.ts:80,164` 只能靠 `shared/verification-receipts.json` 反推 `authorSeatId`；而写入回执有**三重窄门**：
     - `packages/dsh-smart-assistant/src/host/verify-tool.ts:1285`：仅当 `figList.length > 0 || totList.length > 0` 且**全部**算式由宿主复算通过时才签发回执（纯文字、调研报告、活动清单永远拿不到回执）；
     - `packages/dsh-smart-assistant/src/host/host-fs-gateway.ts:423`：`rows.length === 0` 时直接拒认回执；
     - 回执校验绑定正文 SHA-256，核验后再改一个标点就会连带把 `authorSeatId` 一起抹成 `null`（实机 `2026-12-16-hobby-direction-18` 与 `2026-12-16-kids-kitchen-plan` 即属此列）。
   - 更糟的是，回执按 `relDir` **单槽覆盖**：谁最后跑通 `verify_deliverable`，整个目录的 `authorSeatId` 就变成谁（如 `2026-12-09-southwest-sales-pilot` 由 `research` 与 `finance` 共办，被 `finance` 核验覆盖；`2026-12-09-wife-party-chassis-shell` 与 `2026-12-03-barbie-party` 被 `chief` 核验覆盖），彻底抹掉其他协作席位。

3. **`dispatch-coordinator.ts` 残留违反数据合同的正文正则抠目录代码**
   - `docs/contracts/data-model.md:18` 明文规定：`deliverableDir` 只在该派单自身的 `childSessionId` / `toSessionId` 上由 `present` / `verify_deliverable` 与 `deliverables/presented` 落定，**「不从回复散文正则抠」**。
   - 但源码仍有两处违约兜底：
     - `packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts:541`（`settleAsyncDispatch`）：`?? /(deliverables\/[a-zA-Z0-9._-]+)/u.exec(reply)?.[1]`
     - `packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts:1574`（`settleSyncDispatchRecord`）：`?? /(deliverables\/[a-zA-Z0-9._-]+)/u.exec(rawReply)?.[1]`
   - 只要派单没自己落盘、但回复正文提到了旧交付包路径，就会永久污染 `dispatches.json`（实机 `dsp-c0eda24a-d1a` 西南试点错贴 `2026-12-03-rd-cost-roi`、`dsp-e9ffac0b-594` 芭比派对错贴 `2026-11-29-bbq-party-plan`、`dsp-93e3851a-9fe` / `dsp-4727925f-12a` 错贴 `2026-11-29-ai-ma-playbook`、`dsp-59d8a5ec-3d3` 错贴 `2026-12-05-dev-ops-equipment-shared`）。

4. **`recentDispatches.slice(-10)` 一刀截断同时伤及 5 处消费面**
   - 磁盘 `dispatches.json` 上限是 `MAX_DISPATCH_RECORDS = 50`（`packages/dsh-smart-assistant/src/core/roster/dispatches.ts:19`，实机共 33 条），但 `packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts:408` 下发前又砍到最后 10 条，同时伤及：
     1. `scopeDeliverablesForSession`（`contract/api.ts:595`）→ 右栏「成果速览」+「进展与成果」交付物网格；
     2. `scopeSessionContext.dispatches` →「进展与成果」里的「幕僚协作记录」（`finance` 漏 8 条且混入 2 条无事项探针单；老事项显示 0 条协作记录）；
     3. `buildRoleEngagements` / `buildMatterParticipants`（`contract/role-projection.ts`）→ 老事项丢 `latestDispatch` 与 `fromSessionId` 回退；
     4. `matter-cards.tsx:456` → 老 `cabinet_ask` 卡片查不到 `dispatch`，被迫退回简陋文本解析；
     5. `subagent-preview-composer.tsx:53` → `specialistChildKey` 漏掉老的 dispatch-only 子代理水合键。
   - **叠加隐藏伤害**：`contract/role-projection.ts:169` 用残缺的 `deliverableAuthorByDir.get(dir) === seatId` 计算 `eng.deliverableDirs`，导致 `finance` 的「进展与成果 → 参与的事项」中，对 `secretary`（0/1）和 `research`（0/3）的 `📎 N 份` 徽章全部丢失，对 `finance` 也只亮 3/7。

5. **兄弟页面「我的幕僚」(`cabinet-panel.tsx`) 存在两处同源漂移**
   - `packages/dsh-smart-assistant/src/client/panels/cabinet-panel.tsx:696-709` 仅凭 `state.seatBlankById?.[seat.id] === true` 渲染席位状态徽章：把有 1/3 件活跃事项的 `secretary` / `research` 标成灰点「**按需唤醒 (`Standby`)**」，把只因跑过 1 次例行的 `finance` 标成绿点「**就绪 (`Ready`)**」，与左栏 `buildRoleBoardEntries` 的聚合口径自相矛盾。
   - `cabinet-panel.tsx:691,770` 的 `sealText('cabinet-general')` 无差别返回「**综合协调 · 主控席**」，导致 `canDispatch: false` 的 `机要秘书` 被标成「主控席」，与 Hero 横幅仅写 4 字「`单独对话`」形成反差。

6. **既有测试与 CDP 几何探针存在 3 处强刚性契约（改 Hero 前必读）**
   - `probes/cdp/webui-ux-walk.ts:343-358` 的 `heroProbe` 硬断言：只要 `[data-testid="dsha-specialist-onboarding"]` 存在，其内部 `[data-dsha-hero-starter]` 数量必须**严格等于 `3`**、`[data-testid="dsha-specialist-intro"]` 必须 `gridColumnEnd === '-1'`、`onboard.previousElementSibling` 高度 `< 52px`、全文无 `。。`。
     - *施工约束*：若在空白专席 Hero 内追加活跃事项快捷跳转或过程预览按钮，**绝不能**给它们挂 `data-dsha-hero-starter`，且**不要**插在 `heroRow` 与 `heroCards` 之间把 `previousElementSibling` 顶破 `52px`。
   - `tests/client/companion-and-provenance.spec.ts:283-305` 硬断言零事项空白席文案必须包含 `公网情报与证据包。现在空白` 且 `m.el.querySelectorAll('[data-dsha-hero-starter]').length === 4`（3 张开场卡 + `← 返回`）。
     - *施工约束*：零事项分支（Day-0 / 无任何参与事项）必须完整保留原引导卡与文案，只在**存在参与事项**时切换文案与补充紧凑事项条。
   - `probes/cdp/webui-frozen-journeys.ts:645-662`（J8e）硬断言空白专席进 Turn 1 后卸载 `dsha-specialist-onboarding` 且 `document.documentElement.dataset.dshaSurface === 'specialist'`。

## 二、`vendor/dsh` 上游只读硬边界核验（5 条铁律）

| 编号 | 事实与源码坐标 | 对方案可行域的约束 |
|---|---|---|
| **U1** | `vendor/dsh/packages/session-query/session-query/src/list-metadata.ts:17`：`blank = state.blank && event.type !== 'turn/start'`。实机 `.zstd` 事件统计证实：`secretary` 13 条事件（含 `effort-override`×3、`model/selection`×3、`end-seed`×2）、`research` 62 条事件（含 **`agent-preset/selected`×42**、`end-seed`×9、`effort-override`×5）均**零 `turn/start`**，故仍为 `blank: true`；`finance` 54 条事件含 `turn/start: 1`、`user/message: 4`、`tool/call: 5`，故为 `blank: false`。 | 绝不能通过伪造 `turn/start` 或写垃圾消息来「取消空白态」。 |
| **U2** | `ConversationMainPanel.tsx:21-34`、`ConversationHeader.tsx:26`、`ConversationSession.tsx:111-157`、`DefaultConversationViews.tsx:34`：只要 `blank === true`，必进 `hero` 阶段、`hideChrome: true`（隐藏标题、`header.actions`、`header.utilities` 与双 Tab），`DefaultConversationViews` 必返 `null`。 | 在空白态下无法强制显出顶栏 `在办 N 件事 ▾` 或「进展与成果」Tab；空白态的所有补偿只能落在已挂载槽位 `conversation.hero.options` 与 `sidebar.right.tab.guide`。 |
| **U3** | `ui-session/src/client/index.ts:140`、`ui-session-status/src/client/status.ts:36`、`ui-workspace/src/client/index.ts:117`：三者均在 `GlobalStandardProps` 上声明 `useSessions` / `useSessionStatus` / `useWorkspaces`，自动下发给全部 `scope: 'session'` 槽位（含 `conversation.hero.options`）。 | `createHeroSeatChip` 可直接接出这 3 个 hook 并复用 `useNativeBoardContext` 兜底，无缝兼容真实 DSH 运行态与无参单测。 |
| **U4** | `ui-subagent/src/client/sidebar-chat/index.tsx:113-130` 与 `api/session-controller/src/history.ts:75-106`：`validateAddress` 只校验 `header.parentSession === address.parentSessionId`（来自 URL 参数 `parent`）与 `mode: 'continuable'`，不校验当前主屏会话。 | 从空白专席 Hero 一键触发 `openSubagentPreview`（右栏 `subagentchat`）在协议层**天然合法**，且能正常挂载 `subagent-preview-composer.tsx`（`priority: 5`）只读预览条。 |
| **U5** | `ui-sidebar-right/README.md:76`：右栏布局按 `dsh.sidebar-right.v1.<sessionId>` 独立写入 `localStorage`；`sidebar-right.md` §Not built 明确不提供跨会话布局同步接口。 | 切席位时右栏开合态各自记住属于上游既定行为，不应写 hack 强改 `localStorage`。 |

## 三、实机全量数据对账（19 份交付包 × 33 条派单 × 17 件事项）

### 3.1 19 份交付包归属全景

| 归属模式 | 数量 | 具体目录 / 说明 |
|---|---|---|
| **回执完好（`host-recomputed`）** | **7 份** | `chief` 4 份：`2026-12-09-wife-party-chassis-shell`（共办 `research`/`finance`）、`2026-12-03-barbie-party`（共办 `secretary`）、`2026-12-06-shanghai-sichuan-banquet`（共办 `secretary`/`research`）、`2026-12-05-ai-ma-financing-sequence`（共办 `finance`）；`finance` 3 份：`2026-12-09-southwest-sales-pilot`（共办 `research`/`finance`）、`2026-12-06-ai-ma-k4-cash-cap-recalc`（共办 `finance`）、`2026-12-05-dev-ops-equipment-shared`（共办 `finance`） |
| **有回执但因正文改写失效（`authorSeatId = null`）** | **2 份** | `2026-12-16-hobby-direction-18`（回执为 `chief`）、`2026-12-16-kids-kitchen-plan`（回执为 `chief`） |
| **完全无回执且无 `verification.json`** | **10 份** | 均无 `authorSeatId`；其中 8 份能反查所属 `MatterRecord`，2 份无任何事项挂载（`2026-12-03-rd-cost-roi` 仅被两条历史正则误贴派单指向、`2026-12-01-outdoor-party-procurement` 完全孤儿） |

### 3.2 三席「磁盘真实参与」vs「UI 当前可见」对账

| 席位 | 磁盘 `dispatches.json` 总单数（带目录） | 关联事项数（活跃 / 归档） | UI 当前 `dispatches` 可见数 | UI 当前右栏「成果速览」 | 缺口根因 |
|---|---|---|---|---|---|
| `secretary` | 8（4 带目录） | 4（1 / 3） | **0** | **0 份** | 全部派单被 `slice(-10)` 截出窗口 + 0 份完好回执 + 未合并 `specialistChildren` |
| `research` | 11（5 带目录） | 7（3 / 4） | **4** | **1 份**（署名 `finance`） | 7 条老单被截断 + 0 份完好回执 + 共办目录回执被 `finance` 覆盖 |
| `finance` | 14（10 带目录） | 8（7 / 1） | **6**（含 2 探针单） | **4 份**（含 1 历史误标） | 8 条老单被截断 + 正文正则误贴 `2026-12-03-rd-cost-roi` |

## 四、Lite-IFC 与安全边界专项核验

对照 [`docs/contracts/security.md`](../../../../docs/contracts/security.md) 逐项确认，修复方案**不产生任何安全回退**：

1. **右栏「成果速览」与 `SourceLinkedReader` 不进入 LLM 上下文**：`CabinetRightGuide` 与阅读器走的是面向人类主人的认证 HTTP 端点（`/api/cabinet.state`、`/api/cabinet.deliverable`、`/api/cabinet.source`），不会注入 `cabinet-external`（`research`）的系统提示词或工具返回，因此聚合展示该席位参与的事项成果**不破坏跨密级信息流隔离**。
2. **「浏览工作区原始文件」保持干净边界**：`openTab('files')` 仅打开所有席位共用的 `<deskDir>`，与 `shared/confidential/` 及 `authorizedDirs` 物理分离。
3. **作者/协作归属与 `verified` 核验绿标必须解耦**：`verified: true` / `trust: 'host-recomputed'` 继续严格绑定 SHA-256 宿主回执（正文改动 1 字节即刻失效绿标），而 `authorSeatId` / `collaboratingSeatIds` 由回执元信息（即使正文变动）、`dispatches.json` 合法产出记录与 `MatterRecord.specialistChildren` 共同支撑，绝不把「作者是谁」绑死在「核验哈希是否仍有效」上。
4. **移除正文正则兜底正向强化安全性**：删除 `dispatch-coordinator.ts:541,1574` 后，外部回复或总结散文中提及的兄弟交付路径再也不会被误记为本派单产出，消除跨事项错误关联。

## 五、全状态转移与边界用例矩阵（E1–E10）

| 编号 | 场景 | 期望行为与守卫要点 |
|---|---|---|
| **E1** | Day-0 全空新装（无会话或 `turns=0`，0 事项） | 完整保留既有 `dsha-specialist-onboarding` 文案与 3 张 `data-dsha-hero-starter` 卡片，守住 `BUG-130` 单测与 `heroProbe`。 |
| **E2** | 空白 1v1 + 有活跃参与事项（`secretary`/`research` 现场） | 不再说「还没接到过任务」；改写为「1v1 单独通道尚无直接对话，但已在 N 件事项中参与协作」，附紧凑活跃事项直达/过程预览入口（**不加 `data-dsha-hero-starter`**，**不插在 `heroRow` 与 `heroCards` 之间**，控高兼容 `1024×560` 与 `720×450`）。 |
| **E3** | 空白 1v1 + 仅有已归档事项（无活跃） | 不谎称「还没接到过任务」，诚实提示「暂无在办事项，曾参与 M 件已归档事项」并保留 3 张开场卡。 |
| **E4** | 空白 1v1 → 发出第 1 轮消息 | `blank` 翻 `false`，Hero 卸载，顶栏与双 Tab 接管，`dshaSurface` 保持 `'specialist'`（守住 J8e），左栏 `canDrag` 翻 `true`。 |
| **E5** | 非空 1v1（`finance` 现场） | 保留现有对话流与「进展与成果」Tab，并与右栏「成果速览」的过滤与署名口径保持 1-to-1 对齐。 |
| **E6** | 席位轮转「开启新篇章」 | 新根会话回到 `blank=true`，但 Hero 即时读取 `roleEngagements`，不会把仍在办的活跃事项隐藏掉。 |
| **E7** | 多席协作同一交付目录 | 明确区分「主笔 / 核验签名席位」与「关联协作事项成果」，杜绝在 `research` 右栏下裸挂「财务与数据官」署名造成串标观感。 |
| **E8** | 交付物核验后再编辑正文 | `verified` / `host-recomputed` 照旧立即降级（守住核验诚实铁律），但作者/协作归属信息不丢失。 |
| **E9** | 已停用/删除席位与无事项孤儿交付包 | `buildRoleEngagements` / 协作列表继续过滤停用席位；孤儿交付包只在主理人工作台可见，不误挂专席。 |
| **E10** | `inbox/` 投递文件点击「交给主理人拆解」 | 按钮文案与实际路由必须一致（详见下节 Q2）。 |

## 六、动手前只需拍板的 3 个产品决策

1. **Q1 — 左栏「幕僚角色」主行点击目标**：是否继续保持直进 1v1 根会话？（**推荐：保持**，严守已否决的「不造平行 UI 壳 / 双聊天抽屉」禁区，通过让空白 Hero、右栏成果速览与「我的幕僚」全部感知 `roleEngagements` 来消除割裂。）
2. **Q2 — `inbox/`「交给主理人拆解」与默认启用 `inbox-finance-check` 的路由冲突**（经核 `ambient-dock.tsx:191`、`session-views.tsx:397`、`sidebar-slots.tsx:540`、`workflow-routes.ts:100` 与 `routines-panel.tsx:181`，A 与 B 并非互斥）：
   - **推荐方案（B + A 组合）**：默认将 `inbox-finance-check` 改为 `enabled: false`（新装默认走 `chief` 分诊，不静默污染 `finance` 空白态）；**同时**让 `ambient-dock` 与 `session-views` 的收件箱按钮按当前已启用的 `desk-inbox` 例行动态显示真实落点（无例行显示「交给主理人拆解」，若用户日后手动启用某 `desk-inbox` 例行则显示「按例行交「<席位名>」」并附去向 Toast/跳转），彻底杜绝「按钮写主理人、实际静默塞给财务官」的割裂。
   - **备选方案**：维持 `inbox-finance-check` 默认开启，只做动态文案 + 去向 Toast。
3. **Q3 — 专席右栏「成果速览」是否纳入已归档事项的成果**：
   - **选项 A（推荐）**：活跃事项成果与 1v1 成果置顶，已归档事项成果标「已归档」置底折叠。
   - **选项 B**：仅展示活跃事项与 1v1 成果，已归档统一去左栏「已归档」保险箱找回。

## 七、零意外施工蓝图（可直接 Promote 为收口卡的 4 个垂直切片）

| 切片 | 改动文件（owner 面） | 关键变更点 | 必守测试 / 门禁 |
|---|---|---|---|
| **S1 宿主真源收口（去截断 + 除违约正则 + 时序闭环 + 归属解耦）** | `src/host/dispatch-coordinator.ts`、`src/host/roster-bridge.ts`、`src/host/matter-coordinator.ts`、`src/host/routes/state-and-seat.ts`、`src/host/routes/deliverable-routes.ts`、`src/host/host-fs-gateway.ts`、`src/shared/cabinet-api.ts` | ① 删除 `:541,1574` 两处回复正文正则抠 `deliverableDir` 违约逻辑；② 修复 `tool/call` 早于写盘执行导致首次单文件 `write` 被 `dirHasFiles` 漏记的时序缺陷（`tool/call` 暂存 `(sid, callId) -> dirs`，`tool/result` 非错误时复核 `dirHasFiles` 落账，同时保留既有已存在目录的即时观察兼容性）；③ 在 `host-fs-gateway.ts` 新增宿主独占的轻量归属台账 `<cabinetHome>/shared/deliverable-provenance.json`（已被 `core/ifc/guard.ts:594` `shared/*.json` 围栏天然保护，与 `verification-receipts.json` SHA-256 核验彻底解耦，fail-closed、原子写、有界 LRU，并接入 `bundleCache` 失效签名），补齐 1v1 直聊、Topic、零算式定性报告、核验后编辑、多席共办与超过 50 条派单淘汰后的永久归属；④ `state-and-seat.ts:408` 取消 `.slice(-10)`，改为下发全量有界 `dispatches.json`（实机 33 条紧凑 JSON 约 31 KB，上限 `MAX_DISPATCH_RECORDS = 50` 约 47 KB，本地 HTTP 负载可控）或增发 `dispatchesBySeat`/`matterId` 索引；⑤ `deliverable-routes.ts` 列表与 `handleDeliverable`（`:367` / 返回体）同步将「作者归属」与「SHA-256 核验有效性」解耦，并补齐 `authorSeatId` / `authorLabel` / `contributorSeatIds` / `contributorLabels` / `verifierLabel` 返回（避免右栏列表与阅读器脱节）；⑥ 按 Q2 决定调整 `workflow-routes.ts` 与 `packs/executive-cabinet/advisors/finance/seat.yaml`（若选 B+A 或 B 需一并调整 `tests/host/inbox-memory-routes.spec.ts:50-108` 默认开启 `inbox-finance-check` 的并发测试及另外 4 处引用点）。 | `tests/host/cabinet-routes.spec.ts`、`tests/host/inbox-memory-routes.spec.ts`、`tests/host/dispatch-lifecycle-invariants.spec.ts`、`tests/host/real-loop-replay-and-chaos.spec.ts`、`tests/core/roster-and-rotation.spec.ts`、Gate 8/12 |
| **S2 共享投影与成果作用域对齐** | `src/client/contract/api.ts`、`src/client/contract/role-projection.ts`、`src/client/contract/cards.tsx`、`src/client/reader/reader-tab.tsx`、`src/client/reader/reader-model.ts`、`src/client/conversation/subagent-preview-composer.tsx`、`src/client/conversation/matter-cards.tsx` | ① `scopeDeliverablesForSession` 统一区分「本席直产/核验」与「参与协作的事项成果（如 `mtr-aeed47b7-2` 等由主理人汇编的包）」，并用 `sourceSessionIds` 同步补齐 `isTopic` 分话题直产；② `canOpenDispatchDeliverable`（`cards.tsx:330`）支持 `contributorSeatIds`，修复共办包被另一席核验后隐去本席「打开成果阅读器」按钮（同时保持 `action-board-and-native-ux.spec.ts:1676-1684` 单席防串标绿灯）；③ `cards.tsx:818` 的 `renderDeliverableCard` 增加可选署名/协作角标入参，让 `reader-tab.tsx` / `session-views.tsx` / `matter-cards.tsx` 共享同一卡片实现，不复制代码（守 `jscpd` 与 Gate 2 `contractMirrorProblems`）；④ `reader-tab.tsx` & `reader-model.ts` 启用已预留的 `verifierLabels`（不再把核验席错写成「起草」）、用最新 `state.deliverables`/API 元数据刷新 `localStorage` 旧缓存，并修正 `toggle-golden`（`reader-tab.tsx:211,358`、`session-views.tsx:160`）传参；⑤ `buildRoleEngagements` 的 `eng.deliverableDirs` 不再因缺回执而丢徽章（按 Q3 决定已归档展示分层）。 | `tests/client/action-board-and-native-ux.spec.ts`、`tests/client/matter-attention-parity.spec.ts`、`tests/client/reader-and-markdown.spec.ts` |
| **S3 空白专席 Hero 与兄弟面同步** | `src/client/conversation/sidebar-slots.tsx`、`src/client/conversation/conversation.module.css`、`src/client/conversation/ambient-dock.tsx`、`src/client/panels/cabinet-panel.tsx`、`src/client/reader/reader-tab.tsx`、`src/client/conversation/session-views.tsx` | ① `createHeroSeatChip` 接出 `GlobalStandardProps`（`useSessions`/`useSessionStatus`/`useWorkspaces`）调 `buildRoleEngagements`，按 E1/E2/E3 三分支渲染，空白判断与 `buildRoleBoardEntries` 对齐（`seatBlankById || sessionsById[activeSid]?.blank === true`）；② Hero 活跃事项入口限定为 `dsha-specialist-intro` 内的**单行紧凑胶囊**（最新 1 件直达 + 过程预览 + `N > 1` 走原生 `NMenu`「其余 N-1 件 ▾」），**严禁带 `data-dsha-hero-starter`** 且确保总高度不超过原 3 行说明文案以硬守 `webui-ux-walk.ts:330-342` 窄视口 `heroClearance >= 0`；③ 三处 `cabinet-general` 专席文案同步按 `seat.canDispatch` / `seat.primary` 分支（`cabinet-panel.tsx:693`、`sidebar-slots.tsx:491`、`session-views.tsx:38`），修复「主控席」与越权文案；④ `cabinet-panel.tsx:696` 修复「按需唤醒/就绪」同源投影；⑤ `ambient-dock.tsx:191` / `session-views.tsx:397` 同步按 Q2 实装动态收件箱按钮与去向提示；⑥ `reader-tab.tsx` 按主笔 vs 协作标注卡片署名。 | `tests/client/companion-and-provenance.spec.ts`、`tests/client/slot-runtime-integration.spec.ts`、`tests/client/ux-invariants-contracts.spec.ts`、`probes/cdp/webui-frozen-journeys.ts` (J8e)、`probes/cdp/webui-ux-walk.ts` (`heroProbe` + `heroClearance` + 5 视口) |
| **S4 回归证据与文档同步** | `docs/contracts/product.md`、`docs/contracts/data-model.md`（若 Q2/线协议变化） | 跑通全量验证：`pnpm check`（build → typecheck → lint → dup → test → verify）+ `pnpm check:ui`（含真浏览器 J1–J12 与 5 视口 `walk:dirty`）；如涉现有 dev home 的历史脏派单（`dsp-c0eda24a-d1a` 等）是否清理另按用户指示执行。 | `pnpm check` + `pnpm check:ui` 全绿 |

## 八、第三轮红队自查补遗（动手前最后排雷）

动手前对本蓝图做了一轮反向红队自查，又挖出 **1 个险些引发回归的时序坑、1 个架构级归属盲区、1 处既定测试契约影响**，同时排除了 **2 个假警报** 并划清了现有脏 dev home 的预期边界：

### 8.1 真红队捕雷（已合入 §七 S1/S2）

1. **`tool/call` 先于落盘导致的首次 `write` 漏归属（险些引发回归）**
   - `vendor/dsh/packages/core/agent-loop` 先发 `tool/call` 再执行工具；`src/host/roster-bridge.ts:249-256` 仅在 `tool/call` 调用 `matters.noteDeliverableArgs`；`src/host/matter-coordinator.ts:371-372` 立刻用 `dirHasFiles` 过滤；而 `tool/result` 从不确认待定写入。
   - 此前该缺口一直被 `dispatch-coordinator.ts:541,1574` 的违约正文正则兜底掩盖；`tests/host/dispatch-lifecycle-invariants.spec.ts:403-427` 也因测试预先 `writeFileSync` 建好目录而未暴露。
   - 若直接删掉正则而未补 `tool/call → tool/result` 确认闭环，任何首次单文件 `write`（未再调 `present` / `verify_deliverable`）都会丢 `deliverableDir`。因此 S1 必须先在 `tool/call` 暂存 `(sid, callId) -> dirs`、在非错误 `tool/result` 时复核 `dirHasFiles` 落账，同时保留既有已存在目录的即时观察兼容。

2. **1v1 直聊 / Topic 产出与第 51 条派单淘汰后的归属盲区**
   - 仅靠 `dispatches.json`（`MAX_DISPATCH_RECORDS = 50`）+ `MatterRecord.specialistChildren` 仍无法覆盖两类场景：① 1v1 直聊或 `primary-topic` 产出的纯文字定性交付物（既无派单、无事项、又无算式回执）；② 超过 50 条派单后被淘汰的老派单。
   - 根治方案：在 `host-fs-gateway.ts` 落宿主独占的轻量台账 `<cabinetHome>/shared/deliverable-provenance.json`（已被 `src/core/ifc/guard.ts:594` 的 `inside(canonical, sharedRoot) && foldedCanonical.endsWith('.json')` 写围栏天然保护，零新增安全面；fail-closed、原子写、有界 LRU，并接入 `bundleCache` 失效签名）。
   - 在 `write`/`edit`（`tool/result` 成功）、`present`/`deliverables/presented`、`verify_deliverable` 落盘时，经 `host.getSubagentSeatBinding(sid)` / `getMatterBySessionId(sid)` / `resolveEffectiveSeat` 记下 `creatorSeatId` + `contributorSeatIds[]` + `sourceSessionIds[]` + `matterIds[]`；读侧与历史 `verification-receipts.json`（仅取元信息，绝不影响 `verified` 绿标）、`dispatches.json`、`matters.json` 合并兼容老数据。

3. **Q2 涉及既定真集成测试契约**
   - `tests/host/inbox-memory-routes.spec.ts:50-108` 明确断言新装真实 harness 下 `POST /api/cabinet.inbox { action: 'dispatch' }` 会触发已启用的 `desk-inbox` 例行（另检出 4 处单测引用 `inbox-finance-check` / `findEnabledInboxRoutine`：`action-board-and-native-ux.spec.ts`、`cabinet-ui-slots.spec.ts`、`brain-and-verify.spec.ts`、`cabinet-host-and-roster.spec.ts`）。
   - 若 Q2 采纳选项 B，需同步按新契约改写该测试（在「并发走例行」用例里显式启用例行，其余 4 处同步核对），不可留红灯或误删并发守卫。

### 8.2 预期边界与已排除的 2 个假警报

- **现有脏 dev home 的预期边界（动手前说清）**：代码全修完后，在当前已有 `runtime/harness-home` 里，`finance` 已落盘 `turns=1`（`2026-11-30` 例行），按上游硬律 U1/U2 仍会保持激活对话页与顶栏双 Tab；`secretary` / `research`（`turns=0`）仍走 Hero 页（但 Hero 已升级为诚实展示在办事项与直达/预览入口，右栏成果速览对齐完整），直到 `secretary` / `research` 发出第 1 轮 1v1 消息或 `finance` 执行「开启新篇章」；右栏开合态按 U5 仍由各会话独立 `localStorage` 记住。历史 `dispatches.json` 里的误贴路径（如 `dsp-c0eda24a-d1a` 等）是否清理需单独拍板。
- **假警报 1 已排除**：`research` 会话里的 42 条 `agent-preset/selected` 事件经 `.zstd` 时间戳解码全部发生在 `2026-12-01`–`2026-12-02`，`12-02` 之后零新增，非活跃循环故障。
- **假警报 2 已排除**：`packages/dsh-smart-assistant/src/client/panels/cabinet-panel.tsx:1205-1209` 的 `maybeFocusPrimaryOnDay0` 已把 `st.manifest.seats.some(s => s.currentSessionId === mounted)` 计入 `known`，在空白专席页刷新浏览器不会把用户踢回主理人首页。
- **UI 卡片与 Gate 2 契约已核验**：`packages/dsh-smart-assistant/src/client/contract/cards.tsx:818` 的 `renderDeliverableCard` 统管 3 处交付物卡片渲染（`matter-cards.tsx:214`、`session-views.tsx:149`、`reader-tab.tsx:339`），加一个可选署名/协作角标入参即可 DRY 复用，无需扩宽 `contract/contracts.ts`（守住 Gate 2 `contractMirrorProblems` 与 `jscpd`）。

## 九、第四轮全链路终审补遗（全槽位源码 + 实机协作态 + 窄视口几何 + ADR/合同核对）

追问后把客户端全槽位、阅读器、收件箱三处入口、实机 17 事项 × 33 派单、窄视口 CDP 探针、合同与 `notes/rejected/` 逐条拉通复核，又挖出 5 个此前漏掉的真实问题与关键约束（均已合入 §六/§七）：

1. **实机 `hub-and-spoke` 协作态真相与 `canOpenDispatchDeliverable` 隐藏按钮缺陷**
   - 实机 17 事项 × 33 派单全量核对表明：用户截图头号在办事项 `mtr-aeed47b7-2`（`太太聚会：上海火锅 32 人`）中 `research`×5、`finance`×2 共 7 条派单全部没有 `deliverableDir`，因为专席通过子代理回报结论、最终由 `chief` 合成并核验 `2026-12-09-wife-party-chassis-shell`（同模式亦见 `研发投入总账`、`AI收购谈判打法`、`芭比主题派对`）。因此专席右栏「成果速览」必须同时覆盖「本席直产/核验」与「参与协作的事项成果」两层并明确区分标签。
   - 连带发现 `packages/dsh-smart-assistant/src/client/contract/cards.tsx:330-336` 的 `canOpenDispatchDeliverable` 仅比对单值 `authorSeatId === dispatch.toSeatId`，导致 `southwest-sales-pilot`、`shanghai-sichuan-banquet`、`ai-ma-financing-sequence` 的协作者派单卡静默隐藏「打开成果阅读器」按钮；引入 `contributorSeatIds` 后即可精准修复，且保留 `tests/client/action-board-and-native-ux.spec.ts:1676-1684` 单席防串标行为。

2. **阅读器与范例标记的 3 处隐藏归属断层**
   - `packages/dsh-smart-assistant/src/host/routes/deliverable-routes.ts:367`（`GET /api/cabinet.deliverable`）响应体未返回任何作者/协作者/核验者元信息；
   - `packages/dsh-smart-assistant/src/client/reader/reader-tab.tsx:40,90-124` 把旧 `authorLabel` 缓存在 `localStorage` 且刷新不覆盖；
   - `packages/dsh-smart-assistant/src/client/reader/reader-model.ts:224-225,318-320` 早已预留 `verifierLabels`（`${author}起草 · ${verifiers.join('/')}复核 ✓`）却从未接线，反而把最后核验席塞进 `authorLabel` 造成「财务与数据官起草」串标；同时 `toggle-golden`（`reader-tab.tsx:211,358`、`session-views.tsx:160`）在无回执包丢 `seatId`、在共办包错记给核验席。

3. **第三处 `cabinet-general` 专席越权文案与 `effort` 差异结案**
   - 除 `cabinet-panel.tsx:693` 与 `sidebar-slots.tsx:491` 外，`packages/dsh-smart-assistant/src/client/conversation/session-views.tsx:38` 的 `plainBoundarySummary` 也会在 `secretary` 进入激活态后谎称「可单跳请托后台隔离专席」。三处均需按 `seat.canDispatch` / `seat.primary` 分支（天然兼容非默认自定义蓝图包）。
   - 首轮观察到的 `effort` 差异（`secretary` 为 `low`、`research`/`finance` 为 `high`）已对照 `seat.yaml` 与 `packages/dsh-smart-assistant/src/core/roster/capabilities.ts:61` 确认属于设计内行为（`secretary` 声明 `medium`，在 `['off','low','high','max']` 模型上确定性落档为 `low`），非 bug。

4. **收件箱三处入口不一致与 Q2 组合解**
   - Hero 收件箱卡（`sidebar-slots.tsx:540`）直接发消息给 `chief` 绕过 `handleInbox`；Dock（`ambient-dock.tsx:191`）与进展视图（`session-views.tsx:397`）硬编码「交给主理人拆解」走 `handleInbox` 却被默认开启的 `inbox-finance-check` 静默塞进 `finance` 且无跳转/Toast；`routines-panel.tsx:181` 允许用户自建/启用 `desk-inbox` 例行，故必须「默认关 `inbox-finance-check` + 动态按已启用的 `desk-inbox` 例行诚实显示文案与去向提示」组合根治。

5. **`heroClearance` 窄视口硬锁、`isTopic` 直产与基础设施核验**
   - `probes/cdp/webui-ux-walk.ts:330-342` 在 `720×450`/`1024×560` 视口强制断言 `heroClearance >= 0`（Hero 底部不能撞悬浮输入框），因此空白专席 Hero 的在办事项入口只能做成 `dsha-specialist-intro` 内的单行紧凑胶囊 + `NMenu` 下拉，绝不能纵向平铺多条卡片。
   - `packages/dsh-smart-assistant/src/client/contract/api.ts:602` 的 `isTopic`（分话题）直接产出的交付物同样因无 `sourceSessionIds` 不可见，由 `deliverable-provenance.json` 同步兜底。
   - 载荷与持久化核验通过：实机 33 条派单紧凑 JSON 约 31 KB（上限 50 条约 47 KB，原盘带缩进约 51 KB）；`packages/dsh-smart-assistant/src/host/service.ts:554-563` 的 `getSubagentSeatBinding` 重启后从 `shared/matters.json` 的 `specialistChildren` 自动恢复；`docs/contracts/product.md`、`docs/contracts/data-model.md`、`notes/rejected/`（含 `2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md`）与 `_backlog/triggers.md` 均逐条核对零冲突。
