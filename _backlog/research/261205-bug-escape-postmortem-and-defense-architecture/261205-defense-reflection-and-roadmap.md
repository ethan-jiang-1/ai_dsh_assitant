---
topic: 防御体系深层反思与高 ROI 长期工程建设计划
intent: 区分「哪些已有投入真正创造了价值」与「哪些地方制造了假安全」，给出不违背本仓极简/DSH-First 宪法的长期增强方案
---

# 深层反思与长期防御增强路线图

## 一、必须先破除的三个认知误区

复盘 `BUG-118`–`BUG-394` 的教训，最危险的错误结论是「加更多测试」或「再加十个门禁」。真正需要反思的是下面三件事：

### 反思 1：我们把「回归防线（防旧 Bug 复发）」当成了「发布准出防线（抓新集成错配）」
- 仓库现有的 381 个单元测试与 17 个门禁，**绝大多数来自修 Bug 后的补测**（`BUG-109-114`、`BUG-138`、`BUG-154`、`BUG-157`、`BUG-158`、`BUG-165..167`、`BUG-176` 等）。它们极其擅长保证**昨天修好的那个点不退化**。
- 但只要做一次架构/UX 大改版（如 `0696533`），新引入的是**跨插件边界的隐式契约**（客户端 `inject` 时序、`cordis.patch.yml` 默认值、`ui-workspace` 快捷键归属、`agent/pre-step` 事件时序）。回归测试天然看不见这些新边界——因为旧测试里压根没有这条链路，或者测试用假对象把边界短接了。

### 反思 2：同一套测试哲学（DSH-First、禁脆 Mock），在宿主侧严格落地了，在客户端与探索探针侧却开了后门
- 在宿主侧，`docs/testing.md` 与 Gate 2 机械禁止 `FakeAgent` 和 `ctx.provide('tools'|'agents'|'systemPrompt', fake)`，强制走 `createRealCabinetHarness` + `boot()` + `dsh-llm-replay`。
- 但在**客户端侧**，`tests/client/` 依然大量手工拼装假的 `ClientContext`（手传 `faceOf('userQuestions')`、手传 `remote.userQuestions.answer`），`slot-runtime-integration.spec.ts` 也未接入上游真实 `ui-workspace` / `ui-user-questions` / `ui-model-selection` 插件包或真实配置校验。这就是为什么 **P1 级整条功能完全死掉（`BUG-393`）时，`tests/client/` 照样 100% 绿灯**。

### 反思 3：「指标约束」与「治理洁癖」在局部出现了目标替代（Goodhart's Law）
1. **Gate 7b（客户端 `<= 3,000` LOC）**：当代码增长到 `2,996 / 3,000` 时，继续死守「物理行数」已经不再代表「极薄原生适配」，反而逼出了 `theme.ts` 的 5,000 字符单行 minified CSS，并诱发开发者为了省几行代码而跳过加载守卫、错误 Toast、并发互斥与回滚补偿（`BUG-231`、`BUG-383`、`BUG-385`、`BUG-386`）。
2. **门禁与文档治理投入密度**：`261204-gate-engine` 连跑 5 轮对抗审计把文档/Markdown 门禁打磨到 0 漏洞，投入非常扎实；但相比之下，面向真实用户高频路径的 **Browser CDP 旅程（`cdp:journeys`）与多视口脏态走查（`walk:dirty`）** 长期停留在「V3 时期写的 5 条旅程 + 单视口 `1600x1000`」，投入产出比明显倒挂。

---

## 二、哪些现有做法证明是真有效的（必须保留并放大）

反思不是否定既有体系——恰恰相反，本次 255 个缺陷能在发版前全数截获，全靠仓库已有体系中最硬核的四块资产：
1. **限时分面探索（SBTM Charters `c1..c5` / `1..6`）**：每轮 Charter 都按安全/IFC、路由并发、核验解析、客户端状态、真实 Chrome CDP 交互、打包运维六个切面深挖，命中率极高（最后一轮直接打出 28 个 P0/P1）。
2. **真实 DOM ↔ 磁盘双核对绊线（`walk:dirty` + `cdp:journeys`）**：用真实 Chrome CDP 点击后直接 `readFileSync` 核对磁盘终态（`matters.json`、`USER.md`、`commitments.md`、`session.v4.jsonl`），彻底消灭了「前端弹了绿标实际清盘/未落盘」的假象。
3. **DSH 原生测试底座 + `assertConsumed()` + 归一化转录不动点**：`dsh-llm-replay` 与 `dsh-app-boot` 让我们以 0 LLM 费用跑通真实 `AgentLoop` 与 `Cordis Loader` 组合。
4. **反假绿跑器纪律**：禁 `retry`、禁非 `live` 跳过、要求负控「见过红」、禁重型外部 Eval 框架（维持 [`notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`](../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md) 已否决边界）。

---

## 三、今后怎么建：高 ROI 的六项结构性增强方案

以下六项按「防漏收益 / 维护成本」比排序，全部严格遵守 `vendor/dsh` 只读（Gate 5）与不引入外部重框架原则：

### 建设 1（P0 · 客户端真边界补齐）：「客户端真实组合 + 原生插件契约测试」
- **要解决的逃逸**：`BUG-393`、`BUG-385`、`BUG-386`、`BUG-219`、`BUG-220`、`BUG-387`。
- **做法**：
  1. **补齐客户端 Rung 4 真实 `cordis.patch.yml` → 客户端服务契约断言**：在 `cabinet-composition.spec.ts` 或新 `client-composition` spec 中，不仅检查 `cabinet-host` 挂载，还直接断言前端依赖的每一项上游配置与注入契约（例如：`tool-ask-user` 必须配 `mode: 'timed'`；`src/client/index.ts` 的 `inject` + 可选服务订阅表必须覆盖所有 `getOptionalService` 消费的服务名；`headless.patch.yml` 与 `profile-patch-headless.yml` 核心禁用列表同源派生或机械对账）。
  2. **清理或约束客户端测试里的手造 `ClientContext`**：在 `tests/client/` 中为常用 DSH 投影（`userQuestions`、`inbox`、`sessions.list`、`modelDirectories`、`uiWorkspace`）提供一份**经上游 `vendor/dsh` 类型与真实 Reducer/Projection 逻辑对齐的 `TestClientHost` 夹具**（明确区分「单元布局测试」与「基于真实 DSH `createClientStore` / `SlotTestRuntime` 的集成测试」），并在测试中强制覆盖「服务晚于组件绑定（`BUG-386`）」「组件卸载不误伤跨组件持有属性（`BUG-387`）」与「请求失败回滚（`BUG-383`/`386`）」。

### 建设 2（P0 · UX 改版硬规则）：「UI 减法 / 槽位覆盖平权清单」与「Feature-Exit Exploratory Gate」
- **要解决的逃逸**：`BUG-209`–`BUG-225`、`BUG-229`–`BUG-230`、`BUG-393`。
- **做法**：
  1. **在 `client-ui-contribution` 技能与 `docs/testing.md` §三固化「UI 减法平权三问」**（每次阴影覆盖原生槽位、CSS 隐藏原生按钮、或替换原生提示条时必答）：
     - **快捷键归属**：被隐藏或替换的原生组件（如 `WorkspaceBrowser`、`.newSession`、`archiveSession`）是否注册了全局快捷键（`Alt+Cmd+N/K/A/F`）？新界面是否接管或安全拦截，且放行模态弹窗？
     - **数据源覆盖**：被撤下的旧表面（如 `ambient-dock`）是否承担了某类非原生数据源（如 `pendingItems`、分支 `primaryTopicSessionIds`）的唯一入口？
     - **双向事件闭环**：借用原生能力（归档、解档、切模型、提问回答）后，服务端 `RosterBridge` 是否订阅了对应的上游 `domain/changed` / `inbox` 投影变更？
  2. **把「限时探索走查」从「事后大扫除」前移为「大改版准出闸门」**：凡改动 `src/client/` 布局/路由、槽位覆盖或 `cordis.patch.yml` 交互行，在 issue 卡进入 `可关闭：是` 前**强制完成一次带多视口 + 真实快捷键 + 原生提问/归档实机走查的探索切片**，并把新功能的关键路径当场追加进 `cdp:journeys` 或 `walk:dirty`，不留到下一个独立 bug 清仓轮。

### 建设 3（P0 · 浏览器探针升级）：扩充 `cdp:journeys`（V5 UX 全闭环）+ `walk:dirty` 多视口几何矩与 CI 接入
- **要解决的逃逸**：`BUG-210`、`BUG-213`、`BUG-214`、`BUG-221`、`BUG-230`、`BUG-392`、`BUG-393`、`BUG-394`。
- **做法**：
  1. **将 `cdp:journeys` 从 5 条 V3 旅程升级为 V5 全 UX 冻结旅程（J1–J8）**：增补 `J6`（主场选中深想+指定幕僚发送首步消息 → 核验 `session.v4.jsonl` 首步含 `[Turn Intent Guidance]` 且 UI 清除 `delegateSeatId`，防 `BUG-392`）、`J7`（专事发起 `ask_user_question` → 主场事项卡渲染原生芯片、点击提交并验证 `inbox` 与防重，防 `BUG-393`/`385`）、`J8`（`Alt+Cmd+N`/`Alt+Cmd+K`/`Alt+Cmd+A` 快捷键闭环 + 已归档专项点击恢复 + 1v1 专席发送首条消息保持表面态，防 `BUG-211`/`212`/`220`/`224`/`387`）。
  2. **给 `walk:dirty` 增加视口矩阵与几何碰撞通用探针（并接入 CI 或发版前必跑）**：在 `1440×900`、`1024×768`（含打开右栏）、`1024×560`（矮视口收起窄轨）自动巡检通用几何不变量——**顶栏标题非零宽、兄弟控件 `getBoundingClientRect()` 零交叉重叠、徽章不遮挡图标中心、窄轨溢出入口与底栏零碰撞**。这一组纯几何不变量不依赖截图和 VLM，0 误报且能一次性消灭一整类响应布局回归。

### 建设 4（P1 · 宿主与纯核防线升级）：「跨 `await` 状态机失败矩阵」+「同源入口枚举」+「对抗语料库扩展」
- **要解决的逃逸**：`BUG-367..382`、`BUG-388..392`。
- **做法**：
  1. **状态机「分步注入失败 + 并发重入」测试模板**：对 `RosterBridge` 跨 `await` 多步编排（`cabinet_ask`、`handlePostSeat` 切档轮转、`openMatter`、`closeAndArchiveMatter`/`reopenMatter`、`toggleRoutine`/调度同步、`turn-intent` 首步注入）建立「**Step-K 失败注入表**」：强制测试「第 1/2/3/4 步抛错时状态回滚不写脏」「同一 session/matter 并发双调用（single-flight）」「停用席位/归档专事对下游定时器与派单的级联清理」。
  2. **安全/记忆写路径「单点网关 + 调用方枚举守卫」**：对敏感边界（文件读取与软链解析、记忆落盘标准化 `normalizeMemoryBullet` + `withBrainWriteLock`、IFC 污点跨席传播）抽出唯一强制门面；在测试或 Gate 中断言不存在绕过该门面直接读写目标文件的第二通道（如 `verify_deliverable` / `consolidate.ts` / `remember_preference`）。
  3. **持续扩充 `cabinet-core` 共享对抗语料库**：将 `BUG-367/368/370/371` 等暴露出的真实脏样本（稀疏/自闭 `<si/>` XLSX、Unicode 负号 `−`、会计括号 `(1,200)`、`5万3千`、超限二进制文件、伪造 `checks[]`）固化进 [`tests/core/helpers/executive-corpus.ts`](../../../tests/core/helpers/executive-corpus.ts) 与矩阵测试，让每次解析器改动一次性过全量恶意语料；并按 [`docs/testing.md`](../../../docs/testing.md) §八已留口评估对 `packages/cabinet-core/src` 开启**只作参考探测、不作阻断 KPI 的未执行死代码覆盖率扫描**。

### 建设 5（P1 · 解除逆向激励）：重新校准 Gate 7b 的客户端度量口径
- **要解决的逃逸**：压缩到 4 行余量导致跳过错误守卫/回滚逻辑 + `theme.ts` 单行 minified CSS 规避行数统计。
- **做法**：
  1. **将纯静态样式表（CSS）从 TS 逻辑行数预算中分离（或单列可读 CSS 单独配额）**：把 `theme.ts` 里 6 行 2 万多字节的单行压缩 CSS 拆成格式规范、可读、可 `git diff` 逐行审查的样式定义（避免 1 行 CSS 改动在 diff 里完全不可读）；
  2. **Gate 7b 从「全客户端死卡 3,000 物理行（含注释与状态类型声明）」调整为更诚实的「逻辑代码行数预算 / 非注释非样式代码行数 + 客户端零平行重造边界门禁」**（例如按文件/模块监控：绝不允许重造聊天框/文件预览/设置框架，同时为必要的错误处理、并发锁、回滚与可访问性留出合理呼吸空间，避免 4 行余量逼出脆弱代码）。

### 建设 6（P2 · 配置与脚本单一事实源）：消除双份配置文件与技能示例漂移
- **要解决的逃逸**：`BUG-388`（技能示例 `'09:00'` 与运行时 `HH:mm:ss` 脱节）、`BUG-389`（CLI flag 与宿主配置断链）、`BUG-390`（`headless.patch.yml` 与说明/安装脚本漂移）。
- **做法**：
  - `headless.patch.yml` 既已落地为单一正本，Gate 8 应校验 `tools/dev/overlays/profile-patch-headless.yml` 与随包 `./headless.patch.yml` 的派生一致性；
  - 对技能正文（`presets/assistant/skills/**/SKILL.md`）中的工具参数示例（如 `schedule` 时间格式），补充轻量级契约校验测试（提取技能示例 JSON/YAML 参数并用真实 tool schema 校验），防止文档/技能教模型调用注定被下游工具拒收的参数（`BUG-388`）。

---

## 四、明确不采纳的伪方案（对齐既有 `rejected/` 边界）

对照 [`notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`](../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md)，以下看似诱人的做法**不在建议之列**：
1. **不引入 VLM 看截图打分或在线 Browser Agent 进 PR 阻断门**：它们的检出率与一致性远不如确定性几何碰撞探针（`getBoundingClientRect` 交集检查 + DOM↔磁盘核对）。
2. **不引入全仓行覆盖率硬阈值 KPI 或 CI `retry`**：`BUG-392`/`393`/`386` 所在行本身都「被执行过」，但因为测试夹具绕过了真实边界或手传了假对象，行覆盖率 100% 依然漏网。
3. **不停止定时/改版后的探索测试（Charter SBTM）**：没有任何静态自动化能替代人/Agent 对照上游真实代码做对抗性探索；改进的目标是**把探索窗口前移到改版准出前，并让每次探索发现自动沉淀为确定性绊线，逐步压缩同构漏洞的复发空间**。
