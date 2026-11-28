---
topic: Option 5 + 3 轻插件与可借鉴机制全录（源码核验版）
intent: 面向桌面优先 4 席高管幕僚团架构，实测核查 34 个 DSH 生态候选插件与杠杆样本的代码体量、依赖、许可证、版本钉位与核心源码，给出“可按槽装包 / 只借机制不装包 / 实测避坑”三桶裁决与 DSH 升级护栏
---

# Option 5 + 3 轻插件与可借鉴机制全录（源码核验版）

> 定位：本文件与 [261127-option-5-3-cabinet-blueprint.md](261127-option-5-3-cabinet-blueprint.md)、[261127-v2-epoch-cutover-governance.md](261127-v2-epoch-cutover-governance.md) 共同构成研究题 [README.md](README.md)（`status: 已定性`）的三份**最终定案规格**，并已合流至大手术总计划卡 [261127-v2-cabinet-epoch-cutover-plan.md](../../settled_issues/261127-v2-cabinet-epoch-cutover-plan.md)。在确立“弃用 `vendor/thirdparty/dsh-superagent` 与 `vendor/thirdparty/openviking`、转向桌面先行 `Option 5 + 3` 并在当前仓走路线 B 硬切代”的最终方向后，本全录明确回答：**生态里到底有哪些真正轻、小、干净、好调的插件或源码机制值得借力，哪些看着轻实则是坑。**
>
> 方法与纪律：
> 1. 遵循本仓 `AGENTS.md` 硬规则 7：**生态插件默认“只借思路，不装包”**；只有零/极轻依赖、协议干净、边界独立、卸载零残留的非核心外挂才进入“可选装包”名单。
> 2. **绝不凭 README 或星标下结论**：本文全部 34 个生态样本与杠杆样本均经 GitHub API 实拉目录树、`package.json`、`cordis.patch.yml`、许可证、依赖树与源码字节估算，高价值标的均直接通读核心源码文件，并与本仓钉住的 `vendor/dsh`（`dsh-v0.2.1-rc.5`）真实 TypeScript 源码及本地 `awesome-dsh-plugin` ★★★ 源码卡逐项对账。
> 3. **证据等级标注**：`[SRC-LIVE]` = 本轮直读 GitHub 源码；`[SRC-CARD]` = 已核对本地 `awesome-dsh-plugin` ★★★ 源码卡或杠杆卡；`[SRC-DSH]` = 已核对本仓 `vendor/dsh` 真实源码；`[META-TREE]` = 已核对 GitHub 全仓库文件树 + `package.json` + `cordis.patch.yml`。

---

## 一、先看一个反直觉的源码真相：为什么绝不能按星标或 README 挑“轻插件”

本轮从 `awesome-dsh-plugin` 13,136 个插件索引与近期活跃仓库中筛出 34 个面向“多 Bot / 承诺看板 / 轻量记忆 / 安全守卫 / 桌面文档 / 轻 UI”的候选，逐一拉取真实代码树后，发现一个**极大反差**：

> **DSH 生态里，README 写得“轻量/简单”的高星插件，70% 源码体量高达 3 万–28 万行，且夹带巨型单文件 bundle、隐蔽外联、强绑定宿主补丁或 copyleft 协议。**

实测体量分布一览（按非测试、非 `node_modules` 源码估算行数，核验日期 2026-11-27）：

| 规模梯队 | 实测代表样本（仓库 / 星标 / 许可 / 源码估算） | 对本仓的工程判断 |
|---|---|---|
| **超重型巨石**（5 万–28 万行） | `xiajiajun516/dsh-config-manager`（393★, MIT, ~285k L）<br>`Dely0/dsh-personal-workbench`（47★, MIT, ~114k L）<br>`EternalNight996/memory-eternal`（231★, MIT, ~114k L + 商业云）<br>`aibot-fans/dsh-bot`（48★, Apache-2.0, ~107k L）<br>`slow-stack/mneme#dsh-mneme`（263★, MIT, ~96k L）<br>`wqty123/dsh-browser`（208★, MIT, ~85k L + 宿主补丁）<br>`PolinniZhong/dsh-knit`（49★, MIT, ~56k L）<br>`dream-num/dsh-univer-office`（766★, Apache-2.0, ~54k L + Puppeteer）<br>`e2mcc/dsh-popout-sidebar`（204★, MIT, ~50k L，单 `host.js` 1.47 MB） | **严禁装包**；如果装进本仓，等于刚逃出 `dsh-superagent` 又钻进更大的黑盒。其中极个别（如 `dsh-mneme` 的冲突冻结、`dsh-knit` 的上下文脏追踪）只抽纯思路。 |
| **中重型整包**（2 万–4 万行） | `MichengAI/dsh-agency-agents`（288★, Apache-2.0, ~37k L）<br>`Fisfzy/dsh-ego-browser`（587★, **GPL-3.0**, ~37k L）<br>`kadaliao/dsh-bots`（66★, MIT, ~33k L 预打包双巨文件）<br>`hanshanyike/dsh-yolo`（52★, MIT, ~31k L）<br>`HAN102300/dsh-bot`（8★, MIT, ~29k L）<br>`wingsky-1/dsh-plugin-hub#packages/dsh-notifier`（33★, MIT, ~29k L，钉死 `0.2.2-rc.5`）<br>`Phant0Meow/dsh-meow-memory`（412★, MIT, ~28k L）<br>`GGboya/dsh-paper-reader`（64★, MIT, ~22k L + `pdfjs-dist`） | **原则不装包**；体量已远超我们规划的整套 `cabinet-core`（~3,000 行）。但 `dsh-yolo`（承诺不插话规则）与 `dsh-paper-reader`（页码可核对引用）有非常清晰的交互范式可借。 |
| **真·轻量精品**（0.8k–1.5 万行，零/极少依赖） | **`SteelUnion/dsh-confirm-gate`**（101★, MIT, 847 L, 0 依赖）<br>**`bd233/dsh-bottom-tabs`**（1★, MIT, ~1.5k L, 0 依赖）<br>**`Fleey/dsh-workspace-folders`**（0★, MIT, ~2.5k L, 0 依赖）<br>**`Chinesezjc/dsh-interconnect`**（43★, MIT, 3.2k L src, 0 外部运行依赖）<br>**`Scorp1o117/dsh-soul-md`**（47★, MIT, ~3.6k L, 0 依赖）<br>**`ECNU/EduWork#packages/dsh-mail`**（425★, MulanPSL-2.0 AND MIT, ~4.0k L src）<br>**`BillCx330/dsh-plugin-notify-sounds`**（40★, MIT, ~5.5k L 含双端, 0 依赖）<br>**`ZYX121212/dsh-bot`**（0★, MIT, ~9k L, 0 依赖）<br>**`Nagi-ovo/dsh-visualize`**（350★, BSD-3-Clause, ~11.8k L, 0 依赖）<br>**`PerryLink/dsh-permission-rules`**（143★, Apache-2.0, ~12.9k L）<br>**`AskTheWay/dsh-auto-memory`**（137★, MIT, ~13.1k L）<br>**`Qinling-Melon-Farmers/dsh-memoir`**（42★, Apache-2.0, ~14.5k L, 0 依赖）<br>**`LittleBlackTong/dsh-plugin-memory`**（43★, MIT, ~12k L 含前端/图谱，纯零依赖 ESM） | **本次调研的核心金矿**：其中 3 个可作为完全解耦的可选桌面外挂装包；其余 10 个包含 15 处极高密度、百行级的干净源码模式，可直接内化进 `cabinet-core/` 与 `packages/dsh-smart-assistant/` 薄适配层。 |

---

## 二、总览裁决：三桶清单（一屏看懂拿什么、抄什么、避什么）

### 桶 A：真正够轻且边界干净、可作为「可选桌面外挂」按需装包的 3 个插件

这 3 个包全部满足：**① 不介入 `cabinet-core` 状态机与隔离边界；② 零外部重依赖或已隔离；③ 许可证允许分发；④ 卸掉后整个幕僚系统 100% 正常工作。**

| 槽位 | 包名（仓库） | 版本 / 许可 / 运行依赖 | 与 `0.2.1-rc.5` 兼容性 | 装它解决什么真实高管痛点 | 引入节奏与准入约束 |
|---|---|---|---|---|---|
| **槽 6 · 对话内交互卡片** | `@nagi-ovo/dsh-visualize`（`Nagi-ovo/dsh-visualize`） | `0.1.10` / **BSD-3-Clause** / **0 运行依赖** | peer 显式覆盖 `^0.2.1-0 \|\| ^0.2.2-0` `[META-TREE]` | 让财报席/幕僚长在对话里直接产出 `<iframe sandbox>` 可交互对比表、营收图表、情景模拟卡片，无需自建 BI 渲染器 | **Phase 3（切片 S2）可选验证**；仅放行至 `cabinet-sealed` 与 `cabinet-general`（禁止未审查外网席直出脚本） |
| **槽 2 · 桌面静默提醒** | `dsh-plugin-notify-sounds`（`BillCx330/dsh-plugin-notify-sounds`） | `1.9.7` / **MIT** / **0 运行依赖** | 纯消费 `uiSession.sessionStatus` + Web Audio + `document.title` `[SRC-LIVE]` | 后台幕僚跑完长研报、或卡在 Lite-IFC 审批门时，高管切在别的窗口也能靠柔和提示音 + macOS 窗口标题/点击唤窗感知，无需轮询回看 | **Phase 3（切片 S2）可选验证**；默认静音/勿扰时段可配；不写任何业务数据 |
| **槽 4/5 · 安全邮件通道** | `@eduwork/dsh-mail`（`ECNU/EduWork#packages/dsh-mail`） | `0.2.5` / **MulanPSL-2.0 AND MIT** / 自闭打包 | 面向 `0.2.1-rc.2+`，原生使用 DSH Credentials + Approval `[SRC-LIVE]` | 全生态唯一把“只读 IMAP 锁 + 邮件正文标记不可信外部数据 + 发信独立开关与逐次审批 + SMTP 超时禁重试”做到教科书级的轻插件（~4k L） | **Phase 4 之后远期按需启用**（V2 首期不装）；启用时只挂给受控席位，且强制保持“默认关、发信必审” |

> **关键克制**：核心 4 大支柱（**名册与原生根会话绑定、4 室文件大脑、Lite-IFC 守卫与审批、秘书日程与承诺账本**）**一个第三方包都不装**，全部用 **DSH 原生插件 + 自己写的 ~2,500–3,500 行薄代码** 掌控主权，只借下面桶 B 的 15 处精炼机制。

---

### 桶 B：只借机制不装包 —— 6 槽 15 处源码实锤的黄金模式（总实现成本约 1,200–1,800 行）

#### 槽 1：多席幕僚名册 · 原生根会话拓扑 · 跨席协作

| # | 来源样本（证据级） | 源码实锤机制（精确坐标） | 搬进 `Option 5 + 3` 的落点与预计代码量 |
|---|---|---|---|
| **B1** | `ZYX121212/dsh-bot` `[SRC-LIVE]` | ① `cordis.patch.yml` 用原生 `@deepseek-ai/dsh-agent-preset` 声明受限能力预设（支持 `complete: true` + `includeRuntimeContext: false`）；<br>② `runtime.mjs` 的 `[[DSH_BOT_CONTEXT_V2]]` 有界 `dispatchId` 信封：跨席发送后仅凭精确 UUID 匹配原生轮次回执，刷新重连后只恢复追踪**绝不重发任务**；<br>③ `host-store.mjs` 的严格白名单字段校验 + `expectedRevision` 乐观并发锁；<br>④ 有限被动观察上限（最多同时观察 8 个会话）防连接风暴。 | 落入薄适配层 `packages/dsh-smart-assistant/` 的 3 份静态预设定义 + `host/roster-bridge.ts` 跨席回执关联器 + `cabinet-core/src/roster/` 声明式名册原子校验存储（~250 行）。 |
| **B2** | `Chinesezjc/dsh-interconnect` `[SRC-CARD]` | `interconnect/index.ts:1269-1396`：**严禁在插件里直接调用 `ctx.agents.resume()`**（因为 `resume()` 返还的 handle 绑定调用方插件 fiber，插件热重载或卸载时会连带把用户的幕僚 session 拆掉！）；冷唤醒必须走宿主 `sessionController` / `typert.lookups.get('agent')`；投递消息必须走 `createUserMessage`（自定义 `MessageSourceMap` kind）+ `agent.followup`，绝不篡改历史日志。 | 落入薄适配层 `host/roster-bridge.ts` 跨席投递与冷唤醒通道（~150 行）。这条踩坑教训直接避开最隐蔽的 session 崩溃 bug。 |
| **B3** | `bd233/dsh-bottom-tabs` `[SRC-LIVE]` & `coii08o0o/dsh-bot-board` `[META-TREE]` | ① `bd233/dsh-bottom-tabs`（Host 仅 2 行空壳，全部在 Client）：固定常用会话/工作区为底部标签条，关闭标签**只移条不归档会话**；<br>② `coii08o0o/dsh-bot-board`：严守**只读状态投影**原则（读状态灯与阻塞原因，绝不反向改写核心状态文件）。 | **Phase 3 之后可选 UI 增强**；Phase 3 先吃透 `vendor/dsh` 原生 `sidebar.session.row.leading` / `hover` 槽位，不额外造浮层（~0 行起，后续按需 ~250 行）。 |

#### 槽 2：秘书节奏 · 承诺跟踪 · 到期提醒

| # | 来源样本（证据级） | 源码实锤机制 | 搬进 `Option 5 + 3` 的落点与预计代码量 |
|---|---|---|---|
| **B4** | `hanshanyike/dsh-yolo` `[SRC-LIVE]` + `vendor/dsh` 原生 `dsh-schedule` `[SRC-DSH]` | `dsh-yolo`（31k L 太重不装包），但其 4 条个人助理产品铁律非常精准：<br>① **提醒绝不插话**：到期提醒只投进日程/秘书职责席专属会话，绝不打断用户正在研报/财务席进行的工作流；<br>② **承诺带证据锚点**：每条待办记录有界原话片段 + 来源 `sessionId`/轮次，方便回查；<br>③ **过滤噪声 + 幂等去重**：寒暄/泛知识不入账，同轮重试不产生重复待办；<br>④ **离线补投 + 软取消**：关闭桌面期间到期的提醒重启后补投，取消留痕不物理蒸发。<br>而底层定时/持久化/投递历史，已核实 `vendor/dsh/packages/schedule/schedule/src/index.ts` 原生自带（30 天 / 200 条投递历史 + `storageDomain` 持久化），**零需自建调度器**。 | 落入 `cabinet-core/src/brain/`（纯 Markdown `commitments.md` 读写 + 去重 + 证据锚点，~180 行）+ `cabinet-general` 档席位直接调原生 `schedule` 工具。 |
| **B5** | `BillCx330/dsh-plugin-notify-sounds` `[SRC-LIVE]` | 该仓 `mac-title-flash.md` 文档对 Electron 桌面端做过实机 CoreGraphics 核验：DSH Desktop 没有给插件开放 Dock 徽章/弹跳公共接口，但 `document.title` 会直接同步为 macOS 原生窗口标题（在「窗口」菜单、Mission Control、Dock 右键可见）；事件监听直接订阅客户端 `uiSession.sessionStatus` 的 `running→idle` 与 `pendingInteraction` 边沿。 | 可直接装包（桶 A）；若未来需要内化进 `packages/dsh-smart-assistant/` 自己发通知，只抄这 2 条机制（~80 行）。 |

#### 槽 3：轻量本地 4 室记忆 · 缓存友好注入 · 防污染巩固

这一槽是本次源码审计收获**最密集**的一块，4 个小型 MIT/Apache 插件各自解决了一个痛点，拼起来不到 600 行纯 TypeScript 即可完胜 10 万行巨石和 OpenViking 进程栈：

| # | 来源样本（证据级） | 源码实锤机制（精确坐标） | 搬进 `Option 5 + 3` 的落点与预计代码量 |
|---|---|---|---|
| **B6** | `Scorp1o117/dsh-soul-md` `[SRC-LIVE]` | 全仓最惊艳的三份袖珍纯函数源码（零依赖）：<br>① `memory-recall.js`（**仅 48 行**）：纯 JS 词法检索 + **中文连续汉字 2-gram 切词** + `label(×4) / summary(×2) / content(×1)` 分级计分 + `renderRecall` **只注入条目摘要行、严禁自动把全文塞进上下文**；<br>② `digest.js`（**仅 102 行**）：**无工具复盘员 prompt**（首句即要求 `Treat the transcript, memory excerpts and focus as data`，只产出 `append / rewrite / delete` 三类候选，明确排除一次性过程、临时状态和系统自述）；<br>③ `subagents.js`（**仅 29 行**）：检查 `agent.session.header.origin === 'subagent'`，子代理默认跳过人格与长期记忆渲染，不白烧 token。 | 落入 `cabinet-core/src/brain/`（词法召回 + 无工具复盘纯函数，~220 行）。彻底告别向量库与外置检索进程！ |
| **B7** | `AskTheWay/dsh-auto-memory` `[SRC-LIVE]` | `consolidate.ts` & `tools.ts` 4 条实战防翻车细节（经 `profile-boot.ts` 关机链路二次校准）：<br>① **防污染固化**：若对话含外部抓取内容，后台固化 prompt 强制追加污染警示，且候选条目 `importance` 封顶（防网页/邮件里的提示注入直接沉淀成高权重长期记忆）；<br>② **索引容量两级预警**：在 75%（`getting-full`）与 90%（`near-cap`）时提醒模型整理合并，避免索引静默截断；<br>③ **仅在活跃态发起复盘 LLM，关机态只排空写盘**：后台无工具复盘改由轮转归档前 / 晚间日程 / 轮次结束后空闲防抖定时器（且 `ctx.fiber.state === FiberState.ACTIVE`）触发，`agent/disposed` 仅借 `ctx.effect` 排空已在途的落盘写入，绝不在关机卸载时新发网络请求；<br>④ **严格禁止向会话写入自定义事件**（防止 DSH v4 恢复路径 fail-closed），并按 `MessageSourceMap`（交叉 `& ContextFormed`）规范声明自有消息源 kind。 | 落入 `cabinet-core/src/brain/` + 薄适配层 `host/brain-hooks.ts`（~180 行）。 |
| **B8** | `Qinling-Melon-Farmers/dsh-memoir` `[SRC-LIVE]` | `host/index.ts` 的 **`MemorySnapshotManager` 缓存冻结机制**：每个会话首次组装 `systemPrompt` 时按预算选出 Hot Memory 并冻结成快照，**同一会话后续每轮复用同一份前缀文本**以吃满 LLM Prompt Cache；只有新会话（或用户显式刷新）才重建。 | 落入薄适配层 `host/brain-hooks.ts`（~80 行）。配合 `vendor/dsh/packages/core/system-prompt/src/index.ts` 原生 `PromptContext` 投影去重，大幅降本提速。 |
| **B9** | `LittleBlackTong/dsh-plugin-memory` `[SRC-LIVE]` | ① `boot.js` + `systemPrompt` 动态 runtime-context 注入（按字符预算截断 + 变更才刷新快照）；<br>② `proactiveCooldownSeconds` 主动发言冷却锁（防多席或定时触发在短时间内连续刷屏）；<br>③ **两代 DSH 兼容写法**：读活跃 agent 优先使用 `ctx.agents.list()`，绕开 `0.2.2-rc.2` 删除 `ctx.agents.roots()` 的破坏性变更。 | 落入薄适配层 `host/brain-hooks.ts` 与 `host/roster-bridge.ts` 冷却与兼容性薄层（~60 行）。 |
| **B10** | `slow-stack/mneme` `[SRC-LIVE]` | 96k L 巨石坚决不装包，但取其 2 条高管级记忆治理原则：<br>① **`conflictFreeze` 冲突冻结队列**：新旧记忆矛盾时（如用户改了偏好、项目拍板反转），不让模型静默覆盖，而是冻结成冲突对交高管二选一；<br>② **Fail-safe 局部应用**：整理模型吐出单条非法决策时只跳过该条并标 `degraded`，绝不回滚或污染整库；同时注意思考型模型（reasoning）不要把输出 token 上限设得太低以免被思考耗尽正文。 | 落入 `cabinet-core/src/brain/` 冲突冻结队列（纯 JSON/MD 队列，~120 行）。 |

#### 槽 4：Lite-IFC · 不可推翻守卫 · 审批预算 · 越界围栏

本槽直接结合了本地 `_leverage/leverage/lever-draw-limit/` 的 4 张源码/杠杆卡与本轮新拉源码，形成了**完整的 4 层 DSH 原生安全防线**（全部经 `vendor/dsh/packages/core/tools/src/index.ts` 实锤在 `0.2.1-rc.5` 原生可用！）：

| # | 来源样本（证据级） | 源码实锤机制（精确坐标） | 搬进 `Option 5 + 3` 的落点与预计代码量 |
|---|---|---|---|
| **B11** | `vendor/dsh` 原生 `dsh-tools` `[SRC-DSH]` + `JayYuen666/dsh-danger-guard` `[SRC-CARD]` | `vendor/dsh/packages/core/tools/src/index.ts:608-622, 725-732, 1105-1150, 1513-1539` 明确给出 4 条不可互换的接缝及 4 条落地铁律：<br>1. **三档预设 `plugins:` 优先物理不挂载 + `tools.restrict` 求交兜底**：`tools.restrict` 传未知全局工具会抛错，运行时必须先与 `ctx.tools.schemas(agent)` 求交；全局禁用 `tool-working-directory` 防 `cd` 绕过；<br>2. **纯同步共享 `checkHardGuard` 双防线挂载**：`ToolGuard` 是严格同步函数（不接受 `Promise`），且 `'tools/pre-execute'` 的 `ask` 弹窗早于 `ctx.tools.guard` 执行；硬拒函数必须**纯同步实现（依赖 Host 同步缓存的会话 `cwd` 与 `realpathSync` 归一）并同时挂在 `'tools/pre-execute'` 最前端与 `ctx.tools.guard`**，在 Host 层沿 `session.header.parentSession` 覆盖子代理；全覆盖 `read`/`read_image`/`write`/`edit`/`glob`/`grep`/`working_directory`/`present`/`verify_deliverable`/`read_document`/`cabinet_calc`/`mcp__*`，全席硬拒凭据目录与 `mcp__*` `file://` URL、`cabinet-external` 硬拒读 `<dshHome>/sessions/` 与未授权路径；<br>3. **事件 `'tools/pre-execute'`**：异步 waterfall，可返回 `ask { reason, displayReason }`（支持中英本地化审批卡）或 `deny { reason }`——专管 Lite-IFC 跨席外泄与策略协商；<br>4. **事件 `'tools/post-execute'`**：可返回 `accept { additionalContexts }` 或 `block { feedback }`——纠偏反馈必须落在**本次工具调用结果**里，绝不用 `agent.inject()`（后者会迟到下一拍）。 | 落入薄适配层 `host/ifc-hooks.ts` 与 `cabinet-core/src/ifc/`（~260 行）。同时抄入 `dsh-danger-guard` 的「三个判不了各自换保守档，不借档」与「沙箱让位五道闸」。 |
| **B12** | `Fleey/dsh-workspace-folders` `[SRC-LIVE]` | `src/approval.ts`（**仅 109 行**）+ `src/instructions.ts`（**仅 151 行**）：<br>① **五条件精确 `WriteApprover`**：在 `'tools/execute'` 生命周期内登记提权调用，仅当 **`callId` + `agent` + `toolName ∈ {write, edit}` + `reason` 前缀 + 规范化路径落入显式读写目录** 全部命中时才在 `'approval/request'` 回 `allowed-once`，其余全部 `next()` 交人审批；**`bash` 写入永不自动放行**；<br>② 读额外目录文件强制 `realpathSync.native` + `O_NOFOLLOW \| O_NONBLOCK`，防符号链接逃逸与 FIFO 阻塞。 | 落入薄适配层 `host/ifc-hooks.ts` 多根写放行器（~120 行）。完美解决高管可调干净工作台 + 显式授权业务目录 `<projectDir>/deliverables/` “多根协同写入”而不把沙箱开成全盘放行！ |
| **B13** | `SteelUnion/dsh-confirm-gate` `[SRC-LIVE]` + `IamNewHands/dsh-approval-gate` `[SRC-CARD]` + `DevilSpiderX/dsh-workspace-only-plugin` `[SRC-CARD]` | ① `SteelUnion/dsh-confirm-gate`（`lib/index.js`）：按单轮（新 `user` 消息清零）计数持久化写操作：`<=freeLimit` 静默 → `freeLimit..hardLimit` 用 `'tools/post-execute'` 补提醒 → `>=hardLimit` 用 `'tools/pre-execute'` 弹 `ask`，防后台幕僚失控连改大量文件；<br>② `dsh-approval-gate`：**一条直线管道，不做嵌套条件**；确认额度折算只对 `neutral` 动作生效，**删除/凭据/外发/系统路径永不折算**；规则锚定真实命令+真实目标，绝不按说明文案匹配；拒绝文案强制三段式 `[拒绝原因 / 影响范围 / 怎么改]`；<br>③ `dsh-workspace-only-plugin`：**重复或畸形升权请求绝不去重跳过**（去重键必须包含目标，防二次提权绕过）；超时默认拒绝（fail-closed）；配置文件损坏时拒绝加载并报错，绝不用空表静默覆盖。 | 落入 `cabinet-core/src/approval-budget.ts`（~160 行）。把审批疲劳与安全红线同时钉死。 |
| **B14** | `PerryLink/dsh-permission-rules` `[SRC-CARD]` & `ECNU/EduWork#packages/dsh-mail` `[SRC-LIVE]` | ① `dsh-permission-rules` 诚实指出的平台天花板：进程内本地代理只管 shell 子进程，管不到宿主 `undici` 全局 fetch——这反向印证我们用 **`cabinet-sealed` 物理剥离外网工具** 是比软代理强一个量级的根治方案；<br>② `dsh-mail` 的外部文本防护与幂等边界：凡是外部来源内容统一包裹不可信数据边界声明；外部发送动作在网络断连/超时状态返回 `unknown` 并明确指示模型**禁止自动重试**防重复外发。 | 写入 `cabinet-core` 外源包装模板与跨席外发工具返回规范（~80 行）。 |

#### 槽 5 & 槽 6：桌面手眼 · 文档可核对引用 · 原生槽位 UI

| # | 来源样本（证据级） | 源码实锤机制 | 搬进 `Option 5 + 3` 的落点与预计代码量 |
|---|---|---|---|
| **B15** | `vendor/dsh` 原生 `ui-sidebar` / `ui-workspace` `[SRC-DSH]` + `GGboya/dsh-paper-reader` `[SRC-LIVE]` + `PolinniZhong/dsh-knit` `[META-TREE]` | ① **UI 全部走官方原生槽位**（已在 `vendor/dsh/packages/client/ui-sidebar/src/client/contract/slots.ts` 与 `vendor/dsh/packages/client/ui-workspace/src/client/contract/slots.ts:117-160` 逐行核验）：`sidebar.panellist`（左侧内阁入口）、`sidebar.session.row.leading`（16px 幕僚徽标，有活跃/未读/待审批红点时自动让位给原生指示灯）、`sidebar.session.row.hover`（悬停卡展示席位/隔离档/日程）、`sidebar.workspaces.session.menu.item`（原生 `...` 菜单动作）——**零 DOM 魔改、零重绘原生侧栏**；<br>② 借 `dsh-paper-reader` 体验纪律：高管简报与合同/研报交付物强制要求「带原文页码/文件路径+章节定位」的可核对引用；<br>③ 借 `dsh-knit` 上下文脏追踪理念：记录研报/财务分析所依据的源文件 mtime/hash，源文件变动时在交付自检中标出“依据已过期”；<br>④ 网页检索、`@file` 引用与右栏文档预览**直接复用 `vendor/dsh` 宿主发布闭包内置包**（`@deepseek-ai/dsh-tool-web` / `@deepseek-ai/dsh-file-reference-local` / `@deepseek-ai/dsh-office-to-pdf`，其中 `office-to-pdf` 仅作 `web-app` 内置右栏预览 Host 服务、0 Agent 工具，绝不写进预设 `plugins:`；`@deepseek-ai/dsh-skill-office` 不在 `web-app` 闭包且依赖 Shell，仅按需供具备受限执行能力的席位选用并避让 Desktop 内置 `desktop-office`）；面向无 Shell 席位的文档内容提取由极薄只读 `read_document` 补齐；浏览器（成对 `@deepseek-ai/dsh-browser-use` + `@deepseek-ai/dsh-experimental-browser-use-playwright-mcp`，硬锁 `--isolated`）与语音（`@deepseek-ai/dsh-experimental-voice-input-bundle`）作为**独立可选官方扩展**按需加装，绝不硬编进核心必选行。 | 落入薄适配层 `client/` 原生槽位贡献（~300 行）+ `cabinet-core` 引用/依据自检清单（~100 行）。 |

---

### 桶 C：实测避坑清单（明确不碰 / 不装包，附源码硬依据）

| 标的 | 实测硬伤（非猜测） | 裁决 |
|---|---|---|
| `Fisfzy/dsh-ego-browser`（587★） | 许可证为 **GPL-3.0**（强传染 Copyleft）+ ~37k L 独立桌面流媒体进程 | **严禁引入**（合规 + 重量双红线） |
| `EternalNight996/memory-eternal`（231★） | 包名实为 `mengbot`，~114k L（单 `web/app.js` 2 MB + `index.tsx` 1.19 MB），内置 RSS/HN 新闻抓取与商业云账号体系 | **严禁引入**（偏离个人本地闭环、黑盒过大） |
| `wqty123/dsh-browser`（208★） | ~85k L，`peerDependencies` 写死 `workspace:^`，带 `desktop-bridge/main.mjs` 与宿主补丁假设 | **不装包**（与宿主内部版本强耦合；桌面浏览器按需成对装入官方可选扩展 `@deepseek-ai/dsh-browser-use` + `@deepseek-ai/dsh-experimental-browser-use-playwright-mcp`，硬锁 `--isolated`） |
| `dream-num/dsh-univer-office`（766★） | ~54k L + 依赖 `puppeteer-core` / `@puppeteer/browsers` / `@univerjs-pro/cli-assets` | **不装包**（商业 Pro 资产 + 浏览器内核重依赖；Office 右栏预览走 `web-app` 内置 `@deepseek-ai/dsh-office-to-pdf`、文档内容提取走本仓受围栏保护的只读 `read_document` + `verify_deliverable`） |
| `zenghaili0901/dsh-bot-mode`（3★） | `package.json` 竟将自身命名为 `@deepseek-ai/dsh-client-ui-bot-mode`，冒用官方 `@deepseek-ai/*` 命名空间，且基于子代理 | **严禁引入**（命名空间污染 + 路线违背原生根会话原则） |
| `omdsh-dev/dsh-annotation`（169★） | `[SRC-CARD]` 实锤：纯 DOM 魔改，把批注拼进真实 user prompt 再从气泡剪掉；卸载后气泡长出原始块、依赖宿主内部 DOM 属性、152 次提交里 33 次 `fix:` 修漂移与死循环 | **不装包、不学其实现**（反面教材：证明任何绕过原生槽位的 DOM 魔改都是长期维护灾难） |
| `FSMargoo/dsh-at-file`（570★） | `[SRC-CARD]` 实锤：已被 DSH 0.2.1 官方 `@file`（`dsh-file-reference-local`）取代，且调用的 `ctx.settings.register()` 在 `0.2.1-rc.5` 已删除会直接加载崩溃 | **历史归档，不碰** |
| `zhaoolee/notes#dsh-plugin`（334★） | `[SRC-CARD]` 实锤：不配置时**默认将对话全文静默 POST 到作者公网演示服务器并公开托管 PNG 一年** | **严禁引入**（高管隐私高危反面教材） |
| `PerryLink/dsh-defend`（20★） | `[SRC-CARD]` 作者已于 2026-10-05 主动冻结停更 | **不装包**（仅吸收其 4 接缝选型口诀与 `pre-step` 无理由字段教训） |
| `DevilSpiderX/dsh-workspace-only-plugin` | `package.json` 依赖 `@lumis-sh/wasm-bash` + `wasm-powershell` + `web-tree-sitter` + `drizzle-orm` 等 5 个重运行时依赖 | **不装包**（只借其 4 条重新围栏规则与“重复升权不去重”教训） |
| `JayYuen666/dsh-danger-guard` | GitHub 许可证 `NOASSERTION`、钉位 `^0.2.3-alpha.2`、单 `host.ts` 173 KB | **不装包**（只借其同步守卫四铁律与沙箱让位五道闸） |
| `xiajiajun516/dsh-config-manager` / `Dely0/dsh-personal-workbench` / `aibot-fans/dsh-bot` / `kadaliao/dsh-bots` | 均在 3.3 万–28.5 万行体量，自带整套产品壳与平行状态层 | **不装包**（与本仓“极薄可驾驭核心”目标直接冲突） |

---

## 三、DSH 版本钉位核查（`0.2.1-rc.5` vs `0.2.2-rc.5`）与前瞻护栏

本次顺带实测了 npm `@deepseek-ai/dsh` 与 GitHub `deepseek-ai/deepseek-harness` 发行线，结果非常清晰：

| 维度 | 本仓现状 | 上游最新（2026-11-27 实测） | 工程结论 |
|---|---|---|---|
| DSH 版本 | `vendor/dsh` 钉在 **`dsh-v0.2.1-rc.5`** | npm `latest`/`next` = **`0.2.2-rc.5`**（11-18）；`alpha` = `0.2.3-alpha.2`（11-22） | **无需为了启动 `Option 5 + 3` 而立即升级 `vendor/dsh`**，可等第一版骨架跑通后再择机走 `pnpm sync-dsh` 升级到 `0.2.2` 稳定线。 |
| 核心原语就绪度 | 已在 `vendor/dsh` 源码逐行确认全部就位：`dsh-agent-preset-registry`、`tools.restrict`、`tools.guard`、`tools.register`（含 per-agent scope）、`'tools/pre-execute'`（含本地化 `displayReason`）、`'tools/post-execute'`、`dsh-schedule`、`dsh-api-session-controller`、`dsh-system-prompt`、`ui-sidebar` & `ui-workspace` 全部 6 个原生槽位 `[SRC-DSH]` | `0.2.2-rc.2` 移除了 `ctx.agents.roots()`（改用 `ctx.agents.list()`）；`0.2.2` 系列新增更严格会话格式与少量插件 API 演进 | `0.2.1-rc.5` 已经 100% 满足 `Option 5 + 3` 的首期全部技术需求，**零阻塞**。 |

但为了让新写的薄适配层将来升级 `0.2.2-rc.5+` 时**零返工**，从生态插件踩过的真坑里抽出 **4 条跨版本护栏 + 1 条防拆会话铁律**（已同步写入总计划卡与 V2 门禁）：

1. **枚举活跃会话只用 `ctx.agents.list()`**（按需自行过滤 `origin === 'subagent'`），**绝不调 `ctx.agents.roots()`**（`0.2.1-rc.5` 两者并存，`0.2.2-rc.2` 已删除 `roots()`）。
2. **自定义注入消息一律按 v4 规范做类型声明合并（须交叉 `& ContextFormed`）**：在 `declare module '@deepseek-ai/dsh-llm' { interface MessageSourceMap { '<kind>': { kind: '<kind>' } & ContextFormed } }` 注册本包自有 `kind`，绝不使用历史 `{ kind: 'plugin', plugin: '...' }` 形状。
3. **绝不向 DSH 会话 JSONL 写入自定义事件类型**：`0.2.x` 会话恢复读取器对未注册事件类型 fail-closed（`dsh-defend` 与 `dsh-permission-rules` 均因此踩出“会话无法恢复”事故）；本仓审计统一落在原生 `tool/result` 或 `cabinet-core` 独立侧文件。
4. **绝不调用已废除的 `ctx.settings.register()`**：配置项走 Cordis `Config` schema（由 profile patch 或原生 SettingsForms 承载），用户运行态数据（如名册与记忆）落在助手自己的工作目录并通过原子写（tmp + rename）持久化，损坏时大声报错拒绝加载，绝不用空表覆盖。
5. **（防热重载拆会话铁律）冷唤醒走宿主 `sessionController`，绝不直接调 `ctx.agents.resume()`**（`resume()` 返还的 handle 绑定调用方插件 fiber，卸载/重载时会连带拆除用户的幕僚根会话）。

---

## 四、落地衔接（已合流至总计划卡）

本全录与架构蓝图、路线 B 治理定案已全部对齐并合流至可执行五阶段总计划卡 [261127-v2-cabinet-epoch-cutover-plan.md](../../settled_issues/261127-v2-cabinet-epoch-cutover-plan.md)（核心 4 支柱零第三方包且零实验包硬依赖，直接内化 B1–B15 共 15 处源码核验模式；外围可选插件与官方实验扩展按需独立加装、拔插零副作用）。
