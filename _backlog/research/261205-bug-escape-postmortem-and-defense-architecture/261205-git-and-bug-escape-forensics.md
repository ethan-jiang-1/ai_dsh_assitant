---
topic: Git 演进、UI/UX 改版与 BUG-118..394 逃逸根因实证取证
intent: 基于仓内真实提交、缺陷卡与测试/门禁源码，量化还原「测试与门禁全绿却仍高频漏出缺陷」的七条结构性逃逸通道
---

# Git 演进、UI/UX 改版与缺陷逃逸实证取证（`BUG-118`–`BUG-394`）

## 一、时间线反差：测试基建越完备，为何漏出的 Bug 越多？

梳理 `git log` 与 `_backlog/_archive/fixed_bugs/`（总计 298 张已修缺陷卡）可以发现一个表面反常的事实：**测试与治理基建的建设强度，与随后一周暴露出的真实缺陷数量同步攀升**：

| 日期 / 提交锚点 | 工程基建 / 产品演进动作 | 紧随其后暴露的缺陷波次 |
|---|---|---|
| 2026-11-29 ~ 11-30 (`261129-testing-harness`, `261130-dsh-test-ladder`) | 确立四平面测试架构、插件五级台阶、`dsh-llm-replay` + `assertConsumed()`、`cabinet-composition.spec.ts`、`cdp:journeys`、`checks/eval/` | 奠定了基础防线，但此时对「跨模块真实集成」和「UI 减法副作用」的探测仍薄 |
| 2026-12-01 ~ 12-03 (`2bc24bd`, `6d44095`, `f897a77`, `9ee8f13`, `4c0c50d`) | 12 维健康度收口、禁止宿主 `FakeAgent`、上线 `walk:dirty` 脏态走查、预置 `pre-push` 钩子与 Gate 7b 90% 预警 | **Wave 1 (`BUG-118`–`BUG-175`)**：58 个（4 P0 / 30 P1 / 24 P2），自主审计+实测发现<br>**Wave 2 (`BUG-176`–`BUG-208`)**：33 个（5 P0 / 19 P1 / 9 P2），Charter `c1..c5` 探索测试发现 |
| 2026-12-04 02:31 (`0696533`) | **V5 DSH-Native UX 大改版上线**：左栏 `sidebar.workspaces`（`priority: -10`）替代原生 `WorkspaceBrowser`、暖纸卷宗双境、单点告警、原生 `ui-user-questions` 拍板桥接（+3,913 / -190 行） | **Wave 3 (`BUG-209`–`BUG-218`, `deb8afd`/`b547845`)**：10 个（4 P1 / 6 P2），紧随上线的 exploratory CDP 立刻抓出<br>**Wave 4 (`BUG-219`–`BUG-241`, `24b3a1c`)**：23 个（10 P1 / 13 P2），第二轮 exploratory CDP + 源码对照 `vendor/dsh` 抓出 |
| 2026-12-04 (`72a2829`, `52e1e96`) | 全仓深度审计与门禁引擎自审 | **Wave 5 (`BUG-242`–`BUG-364`)**：101 个（5 P0 / 72 P1 / 24 P2），全仓源码审计抓出<br>**Wave 6 (`BUG-365`–`BUG-366`)**：2 个文档/门禁 P2 |
| 2026-12-05 (`4e6c7d9`) | 在 **367/367 测试、17/17 门禁、`cdp:journeys` 5/5、`walk:dirty` 全绿**的基线上，再跑 Charter 1–6 分面探索 | **Wave 7 (`BUG-367`–`BUG-394`)**：28 个（4 P0 / 24 P1 / 0 P2），Charter 1–6 源码审计 + 真实宿主/Chrome CDP/E2E 抓出 |

### 关键统计（`BUG-118`–`BUG-394` 共 **255 个缺陷**）

- **严重级分布**：**P0 18 个（7.1%） · P1 159 个（62.4%） · P2 78 个（30.6%）**。直到最后一轮（`BUG-367`–`BUG-394`），仍能抓出 4 个 P0 与 24 个 P1，说明问题不是「边角体验打磨」，而是实质性功能断链与安全漏洞。
- **域分布（按缺陷卡文件名与根因归纳）**：
  - **客户端与 UI/UX 交互（77 项，~30.2%）**
  - **宿主编排、状态机与日程/派单生命周期（78 项，~30.6%）**
  - **安全围栏、IFC 污点与记忆防投毒（55 项，~21.6%）**
  - **门禁/脚本/打包/安装/引导（23 项，~9.0%）**
  - **纯核核验、算术与文档解析（22 项，~8.6%）**
- **发现方式揭示的事实**：在这 255 个缺陷里，**没有一个是靠 PR 既有单元测试拦截住的**——几乎全部由 **Exploratory CDP 走查** 或 **Charter 分面探索 + 对照 `vendor/dsh` 真实源码审计** 捕获。换言之，现有自动化防线在**回归防守（防止修过的旧 Bug 复发）**上很强，但在**捕捉跨边界集成错配与改版引入的新语义断链**上存在系统性失明。

---

## 二、七大结构性逃逸通道（逐条附仓库实证）

### 逃逸通道 1 · 客户端「手造假服务 + `happy-dom`」掩盖真实 DSH 运行时组合（典型：`BUG-393`、`BUG-385`、`BUG-386`、`BUG-219`）

- **现象**：`261204-executive-ux-lobby-and-matter-brief.md` 将「原生 `ui-user-questions` 拍板流」作为 V5 UX 的核心卖点交付，结卡时 `action-board-and-native-ux.spec.ts`（Rung 2）、`slot-runtime-integration.spec.ts`（Rung 3）、`pnpm check`（339/339）、`cdp:journeys`（5/5）与 `walk:dirty` **全部绿灯**。但在 **Charter 5 真实 Chrome CDP + `dsh-llm-replay` 实测**中，主场事项卡内联 `ui-user-questions` 芯片与跳转按钮 **100% 永不渲染**（`BUG-393`）。
- **根因链条**：
  1. `packages/dsh-smart-assistant/cordis.patch.yml` 挂载 `@deepseek-ai/dsh-tool-ask-user` 时未配 `config: { mode: 'timed' }`，上游默认以 `'legacy'` 阻塞模式运行，而上游 `userQuestions` 投影只追踪 `'timed'` 模式问题；
  2. `packages/dsh-smart-assistant/src/client/index.ts` 的 `inject` 未声明 `'sessions'` 与 `'remote'`，在真实 Web 启动时序下服务未稳定注入；
  3. **为何测试全部放行？**
     - 门禁 2（`checks/gates/architecture-boundary.mjs`）只禁止了**宿主测试**里的 `FakeAgent` 和 `ctx.provide('tools'|'agents'|'systemPrompt', fake)`，**对客户端测试零约束**；
     - `tests/client/action-board-and-native-ux.spec.ts`（第 269、287、657、1023 行）全部通过**手写假 `ClientContext`** 或 `provideOptionalService(ctx, 'remote', ...)` 直接喂入假 `faceOf('userQuestions')` 与假 `remote.userQuestions.answer`；
     - `tests/client/slot-runtime-integration.spec.ts` 虽然加载了真实产物 `lib/client/index.js`，但只向 `SlotTestRuntime` 注入了 `{ sidebarRightTabs, sidebarRight, uiWorkspace, layout, locale, theme }` 6 个模拟服务，**没有挂载 `ui-workspace`、`ui-user-questions`、`ui-model-selection` 等真实上游客户端插件**。
- **同类逃逸**：`BUG-386`（`composer-controls` 早于 `ui-model-selection` 挂载时漏订晚绑定 `modelDirectories`）、`BUG-385`（未对齐原生 `ui-user-questions` 订阅 `inbox` 投影过滤 `user-question-reply` 的规则导致双击触发 `REPLY_QUEUED`）、`BUG-219`（不了解上游 `sessions.list.projectionsBySession` 对未挂载会话的投影语义）。

### 逃逸通道 2 · UI/UX 做「减法与覆盖」缺少「原生能力与快捷键平权核对」（典型：`BUG-209`–`BUG-225`、`BUG-387`）

- **现象**：`0696533` 一次提交落地 V5 UX 减法（隐藏 `⊕ 新会话`、以 `sidebar.workspaces priority: -10` 取代原生 `WorkspaceBrowser`、撤掉 `dsha-dock-matter` 提示条、改用原生 `uiWorkspace.archiveSession`），随后的两轮 exploratory CDP 连续爆出 `BUG-209`–`BUG-241` 中绝大部分 P1/P2 UI 缺陷。
- **根因链条**：DSH 的原生客户端组件不是纯视觉外壳，而是**自带隐藏状态机、键盘快捷键订阅与数据归属**的耦合体。本仓只替换了视觉层，却没有系统盘点被替换/隐藏的原生组件还附带承担了什么职责：
  - **CSS 隐藏按钮 ≠ 禁用快捷键**：`theme.ts` 用 `display: none!important` 藏掉 `.newSession` 按钮，但 `ui-workspace` 仍监听 `Alt+Meta+N` (`session.new`)，按快捷键直接跳入左栏不可见的孤儿会话（`BUG-212`）；补拦截后又忘了在弹窗打开期间放行（`BUG-225`）。
  - **槽位阴影覆盖整棵组件树 ≠ 只换列表 UI**：用 `action-board` 阴影覆盖 `sidebar.workspaces` 后，把原 `WorkspaceBrowser` 内部持有的 `shortcutState.searchRequest`（`Alt+Cmd+K` 全局搜索）以及分支/分话题入口（`primaryTopicSessionIds`）一并遮死（`BUG-220`）。
  - **撤旧提示条时未核对全量数据源**：撤掉 `dsha-dock-matter`、指望 `ui-user-questions` 接管拍板，却漏掉 `README` 解析派生的 `pendingItems` 不走原生 `ask_user_question`，导致专项内部完全看不到待拍板项（`BUG-209`）。
  - **原生状态变更未双向闭环**：接上原生归档能力与 `Alt+Cmd+A`，但 `RosterBridge` 未订阅 `domain/changed ('workspace')`，原生快捷键归档/解档直接撕裂 `matters.json` 与 DSH 工作区状态（`BUG-211`、`BUG-224`）；`CabinetHeroSeat` 与 `CabinetHeaderUtility` 双写 `document.documentElement.dataset.dshaSurface`，首条消息卸载 Hero 即误删 `'specialist'` 表面态（`BUG-387`）。

### 逃逸通道 3 · `cdp:journeys` 固化于旧流程，且 `walk:dirty` 缺少视口矩阵与交互态覆盖（典型：`BUG-210`、`BUG-213`、`BUG-214`、`BUG-221`、`BUG-230`、`BUG-393`、`BUG-394`）

- **现状核对**：
  - `probes/cdp/webui-frozen-journeys.mjs`（CI 阻断门）只跑 5 条自 V3 起步的固定剧本：开专事 → 打开已有交付物阅读器 → 点 Dock 提案确认 → 开闭/试跑预设流程 → 归档专事。**它从未覆盖**：① V5 新增的 `ask_user_question` 芯片拍板流；② 专项内嵌 `pendingItems` 与 `reopen` 归档恢复；③ 分支会话与键盘快捷键（`Alt+Cmd+N`/`K`/`A`）；④ 1v1 专席首条消息从 Hero 切对话态；⑤ 带右栏展开的窄视口布局。
  - `probes/cdp/webui-ux-walk.mjs`（`walk:dirty`）虽然有很好的 DOM↔磁盘绊线（`dsha-classes-defined`、`occlusionProbe`、`composerClearanceProbe`、`restate-and-undo-disk-roundtrip`），但：① **默认只跑 `1600x1000` 单视口**且未接入 CI；② 只走查固定一级页面，不会打开右栏后回到专项顶栏检查宽度挤压（因此漏掉 `BUG-210` 1440px 标题挤没 / 1024px 叠字、`BUG-221` 1024×560 窄轨与底栏重叠、`BUG-213` 角标压住图标、`BUG-230` 900px 孤立数字胶囊）；③ 没有测试加载失败/网络错误/连续连击场景（`BUG-231`、`BUG-383`）。

### 逃逸通道 4 · Gate 7b 的 `3,000` LOC 客户端硬预算产生「防御性代码压缩压力」

- **实证数据**：
  - `BUG-209..218` 前客户端 `2,949 / 3,000` LOC → 修完 `2,995 / 3,000`；
  - `BUG-219..241` 中触顶 `2,997 / 3,000`，边重构边修压到 `2,924 / 3,000`；
  - `BUG-242..364` 收口 `2,955 / 3,000`；
  - `HEAD 4e6c7d9`（`BUG-367..394`）收口于 **`2,996 / 3,000` LOC**（仅余 **4 行**余量！）。
  - 同时 [`packages/dsh-smart-assistant/src/client/chrome/theme.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts) 用 6 个巨型单行压缩 CSS 字符串（每行最长超 5,000 字符）塞进 50 行 TS 文件。
- **结构性副作用**：Gate 7b 初衷是防止像 V1 那样在客户端重造平行 UI 壳，但当客户端真实功能不断叠加而物理行数硬顶在 `3,000` 时：
  1. 维护者/Agent 在只剩几行预算时本能地省略异常分支、加载态守卫、操作互斥锁（`busy`）、回滚补偿与失败 Toast（直接促成 `BUG-231`、`BUG-237`、`BUG-383`、`BUG-385`、`BUG-386`）；
  2. 将 CSS 全压缩成单行字符串，不仅**让物理行数统计失真**，也让容器查询（`@container`）、选择器优先级冲突（`.selected` vs `.active`）和响应式布局在代码审查中极难肉眼察觉（`BUG-210`、`BUG-221`、`BUG-239`）。

### 逃逸通道 5 · 宿主/编排测试的「友好夹具偏置」与「绕过入口测试」（典型：`BUG-379`、`BUG-388`、`BUG-392`、`BUG-377`、`BUG-381`）

- **友好夹具偏置**：`tests/host/real-loop-replay-and-chaos.spec.ts:262` 手工构造的例程夹具写的是 `time: '09:00:00'`（合规 6 位格式），从而永远不会触发 `morning-brief/SKILL.md` 教模型写的 `'09:00'`（`BUG-388`）或 UI 表单提交 `'09:00'` 后 `ctx.schedule.create` 抛 `invalid_rule` 被 `toggleRoutine` 静默吞掉假报 200 OK（`BUG-379`）。
- **绕过真实调用链路测试**：`tests/host/cabinet-host-and-roster.spec.ts:537` 通过直接调 `env.host.setTurnIntent(...)` + 手动触发 `waterfall('agent/request', ...)` 来测深想/指派逻辑，跳过了真实 `agent.followup(userMessage)` 触发 `agent/pre-step` 的第一步。结果 `brain-hooks.ts` 扫描 `ownEvents()` 而不是 `payload.messages`，在实机首步与单步轮次全军覆没（`BUG-392`）——直到 Charter 5 用 Chrome + replay 真实发消息才现形。
- **缺「步骤间失败/并发重入」状态机矩阵**：`RosterBridge` 的异步多步操作（`cabinet_ask` 派单/等待、`handlePostSeat` 4 步切档轮转、`openMatter` 复用/创建、`activeRoutineRunBySession` 并发例程、`handleMatterTurnEnd` 与 `pendingAnsweredAt` 对账）单元测试只测快乐路径或单一报错点，漏掉了「第 3 步失败回滚写脏第 2 步状态」（`BUG-381`）与「跨 `await` 状态竞争」（`BUG-268..281`、`BUG-377`、`BUG-378`、`BUG-382`）。

### 逃逸通道 6 · 安全/核验/CLI 的「单点补丁未横向封堵同源路径」（典型：`BUG-369`、`BUG-372`–`BUG-376`、`BUG-389`–`BUG-391`）

- **同源能力多入口漂移**：当修复或新增一个安全不变量时，往往只修了「当时被点名」的那个工具或路由，没有用调用图枚举所有同源消费者：
  - `read` 工具修了相对路径软链穿越，但 `verify_deliverable` 传 `workspace` 或相对软链走 `process.cwd()` 绕过围栏（`BUG-369`、`BUG-373`）；
  - `remember_preference` 与 `consolidate.ts` 共写记忆文件，修一处漏另一处导致干净轮绕过 `normalizeMemoryBullet` 注入系统提示（`BUG-375`、`BUG-376`）；
  - `confidentialRead` 污点追踪漏掉他席 `authorizedDirs`、`advisors/<sealed>/` 与 `<dshHome>/sessions/`，且 `resolveLazyParent` 错绑 `originSessionId` 造成跨专事污点回流（`BUG-372`、`BUG-374`）；
  - `tools/dev/overlays/profile-patch-headless.yml` 与 `packages/dsh-smart-assistant` 随包 `README.md` / `export-dist.mjs` 脱节（`BUG-390`），`bootstrap.mjs --workspace` 参数未在 `cabinet-host` 接线（`BUG-389`）。
- **解析器与算术核验的「手写小样本」盲区**：`cabinet-core` 的文档提取与核验正则（XLSX 稀疏/自闭 `<si/>`、PDF `TJ`、Unicode 负号 `−`、会计括号 `(100)`、复合量词 `5万3千`、超限二进制静默截断、`checks[]` 劫持绿标，`BUG-367/368/370/371`、`BUG-242/252..255/293..299`）缺乏**基于真实畸形样本与属性不变量的对抗语料库**，导致每轮审计都能构造出新的绕过串。

### 逃逸通道 7 · 门禁建设重心偏斜 + 探索测试滞后于交付节拍

- **门禁结构透视**：现有 17 项机械门禁中，Gate 13–16（以及 Round-1 ~ Round-5 投入巨大精力的 `261204-gate-engine-and-cross-doc-coherence`）重度守卫 Markdown 文档、Note 链接与账本一致性；Gate 1–12 守卫包边界、构建与路径安全。然而 **没有任何门禁或 CI 检查守卫**：
  1. 客户端测试不得对核心 DSH 运行时服务（`sessions`、`remote`、`userQuestions`、`modelDirectories`）做无保真的单边假替换；
  2. `cordis.patch.yml` / `headless.patch.yml` / `tools/dev/overlays/` / `README.md` 关键配置（如 `tool-ask-user` 模式、headless 裁剪行）之间的单源一致性；
  3. UX 改版时，新交付的交互契约是否已被写入可自动复跑的浏览器探针（而非停留在人工看完截图）。
- **节拍错位**：探索测试（Charter `c1..c5`、Charter `1..6`、exploratory CDP）都是在**大改版或大批量合并之后**才集中出击。改版本身缺少「**Feature-Exit 探索闸门**」（改版合并前先跑面向新交互面的限时 SBTM 探索，当场把发现冻结成回归测试），导致先宣布「12 维全绿 / UX 收口」，再在第二天集中爆发 10–101 个缺陷的大清仓。
