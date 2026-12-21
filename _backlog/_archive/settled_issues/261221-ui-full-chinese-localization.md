---
status: 已结
opened: 2026-12-21
---

# 收口：UX/UI 全界面地道中文化、术语统一与零英汉混杂治理

> 立卡：2026-12-21 ｜ 状态：已结 ｜ 类型：Feature ｜ 毕业：做现在（用户委托以资深 UI/UX 与智力体视角拍板 4 项口径） ｜ 去向：none ｜ 审查：agent — `pnpm check`（999/999 + 17/17）+ `pnpm cdp:journeys`（12/12）+ `pnpm walk:dirty`（6 视口 + 深色 + `en-US` 零中文）+ `zh-CN` 实机多屏截图与 `pnpm start` 语言自检全绿（待用户实机目视确认后结卡归档） ｜ 可关闭：是 ｜ 结案：2026-12-21 用户指示收尾归档；Round-3 补修中文化残留 BUG-749/753–764/772/773 后 `pnpm check` 1031/1031 + verify 17/17 全绿

## 外部结果三要素

- **触发**：产品面向中文管理者，但实机与源码层面仍存在大面积英汉混杂、生硬译文、内部工程黑话与一词多义（叠加本地 `dev` profile 语言覆盖导致整壳渲染英文、运行态动态英文数据与宿主报错直出）。
- **用户得到**：一套「私人幕僚班子」语气统一、克制自然、母语级清晰的中文界面——底栏三键严格两字对仗（`记忆` / `例行` / `幕僚`），无英汉夹杂、无工程黑话、无裸枚举/路径/UTC、宿主错误友好中文可读，且保留双语架构与 `zh-CN` / `en-US` 对称纯度防线。
- **完成条件**：`S1`–`S5` 全部完成，`pnpm check`、`pnpm cdp:journeys`、`pnpm walk:dirty` 与真实 `zh-CN` 实机多屏截屏验收全绿，且 `vendor/dsh/` 与 Gate 16 模型侧纯英文约束保持零破损。

## 已知与未决

- **历史 ADR 与否决边界核对**：
  - 已查 [docs/contracts/product.md](../../docs/contracts/product.md)（`locale.preference: zh` 为产品默认、`ui-sidebar` 永不禁用、P0 静默运行要求审批提示中文可懂）、[面向普通用户的桌面 UX 与薄壳行动看板](../../notes/implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md)（面向非技术中文管理者去工程黑话）与 [同屏双聊天框右抽屉与脱离 DSH 原生的自造 UI 壳](../../notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md)（不造平行壳，中文化在原生槽位与本包适配层内完成）；
  - 已查 [_backlog/triggers.md](../triggers.md)：**BUG-129 边界**——`ctx.locale.register` 对同名上游 namespace 会抛错，本仓不得重复注册覆盖上游原生字典（如 `placeholder.hero` 或 `common`）；
  - 已查 `checks/gates/docs-collab.ts` **Gate 16**：面向模型的 `presets/assistant/skills/*/SKILL.md`（及 `personas/general.md`、工具 schema）必须保持纯英文，中文化**不得**改写模型可见提示文件，只在前端展示层维护人类可读中文映射；
  - 严守根 `AGENTS.md` 硬规则 1：`vendor/dsh/` 绝对只读，一切上游限制仅在本仓适配层处理。

### 已定 4 项 UI/UX 与架构裁决（D1–D4）

- **D1 · 智力体语气与术语「一词一义」**：
  - 定位为**「私人幕僚班子」**，不是 SaaS 后台、不是 IM 群聊、也不是 IDE：拟人有度、结果与信任显性、底层机制隐身、一词一义零撞车。
  - 底栏三键严格两字对仗：**`记忆`**（清退 `记忆与成果`）· **`例行`**（面板标题 **`例行事务`**，与记忆冲突里的 **`约定`** 解耦，彻底消除 `规矩 / 流程规则 / 例行事务 / 自动化任务` 四词撞车；`自动化任务` 仅在明确指向原生定时日程页时使用）· **`幕僚`**（面板 **`我的幕僚`**）。
  - 全链路统一主称 **`私人主理人`**（清退 `私人助理`、`幕僚长`）；`1v1 直连/对话` → **`单独对话`**（操作按钮 **`直接对话`**，状态 **`待命 · 可直接对话`**）；其余见下方定稿表。
- **D2 · 双语策略与对称纯度防线**：
  - 保留现有 `zh`/`en` 双语同源架构与既有 `en-US` 零 CJK 护栏（零破坏、保留国际化退路）；
  - 把默认中文体验做到 100% 母语级，并补齐对称的 **`zh-CN` 中文纯度单测与 CDP 巡检**（显式白名单外零意外英文词、裸枚举、裸路径或工程黑话回流）。
- **D3 · 快捷键与标点尺度（Apple macOS 中文规范）**：
  - 独立快捷键徽章保留视觉符号（如 `⌥⌘K`）；
  - 中文提示句一律使用全角中文标点与自然键名（如 `回车保存 · Esc 取消`、`关闭搜索（Esc）`、`按回车提交`），不在中文句子里混入 `Enter` 或半角英文括号。
- **D4 · 浏览器页签后缀 `DSH 本地构建`（源码实证裁决）**：
  - 实查编译产物 `vendor/dsh/packages/client/ui-layout/lib/client.js` 证实：`process.env.DSH_CLIENT_TITLE` 已在 vendor 构建期被折叠为 `{}.DSH_CLIENT_TITLE`（运行时恒为 `undefined`），无法靠外部环境变量注入；加之 `vendor/dsh/` 绝对只读且 `ctx.locale.register` 禁止覆写 `common` namespace（BUG-129）。
  - 因此切回 `locale.preference: zh` 后，浏览器页签自然呈现中文 `私人主理人 — DSH 本地构建`；**不写脆弱的 `<title>` MutationObserver 去与 React `DocumentTitle` 抢写**；在 `_backlog/triggers.md` 登记上游触发项，待上游暴露运行时标题配置或槽位时再优雅接入 `私人幕僚台`。
- **未决**：无（待用户授权启动 `S1`–`S5` 实施）。

### 五层全量源码与实机盘点摘要（L0–L4）

- **L0 · 环境默认语言漂移与启动自检盲区**：`patches/cabinet-core.patch.yml` 已声明 `locale.preference: zh`，但 `pnpm dsh --profile dev --dump-config` 显示 `runtime/harness-home/profiles/dev/cordis.patch.yml` 将其覆盖为 `preference: en`（实机 `lang="en-US"`、标题 `私人主理人 — DSH Local Build`）；`tools/dev/start.sh`（`appearance_line`）与 `probes/cdp/preflight-core.ts` 目前只报 `theme` 覆盖，不报 `locale` 覆盖。
- **L1 · 前端 `src/client/` 残留与漂移**：全量多行扫描 **950 处** `t()`/`tr()`，检出 **43 处**中文分支含拉丁字符、内部文件名或黑话（含 9 处 `1v1`、3 处 `Lite-IFC`、`SOUL`/`SOUL.md`/`MEMORY.md`、`只读（禁 write/edit）`、`席位 ID`/`自定义 ID` + 英文示例、`inbox`、`Markdown`、`UTC`、`Enter`/`Esc`/`Alt+⌘K` 等），并存在 `记忆与成果` / `私人助理` / 四词混用与翻译腔表达。
- **L2 · 运行态动态数据直出英文**：13 项内置策展打法（`presets/assistant/skills/*/SKILL.md` 受 Gate 16 保护须保持纯英文）直接透出英文标题/简介；`dream-tab.tsx` 直出 `trigger`/`indexCorruptReason`/`last.error.message`；`cabinet-panel.tsx` 审计表直出 `seatId`/`toolName`/英文 `detail`；`memory-remembered-view.tsx` 直出 `作用域 preference`；`source-linked-reader.tsx` 直出 `verificationTrustReason`；预设/蓝图含双语后缀（如 `综合协调档 · General`）。
- **L3 · 宿主接口错误与协调器报错断层**：`src/host/` 检出 **287 处**英文错误/原因/详情字面量，而 `src/client/contract/i18n.ts` 的 `fmtErr()` 仅翻译 **6 条**业务正则 + **1 条**网络兜底；`dispatch-coordinator.ts:98` 使用 `幕僚长派发任务` 与主称不一致。
- **L4 · DSH 原生壳中文态核查与上游边界**：切回真实 `locale.preference: zh` 后需逐屏走查原生菜单/对话元数据/斜杠菜单/提问/交付/日程/子代理/审批/设置/右键菜单；`DSH 本地构建` 页签后缀按 **D4** 登记触发项、零侵入上游。

## 中文术语与语气规范（定稿）

### 核心界面术语定稿表

| 原混用 / 生硬表达 | 定稿中文表达 | 使用位置与说明 |
|---|---|---|
| `记忆与成果` / `记忆` | **`记忆`** | 左栏底键与面板标题统一；成果归右栏与「进展与成果」 |
| `规矩` / `流程规则` / `例行事务` / `自动化任务` | **`例行`**（底键）· **`例行事务`**（面板标题） | 与记忆冲突里的 **`约定`** 彻底解耦；`自动化任务` 仅在引用原生定时日程页面时使用 |
| `我的幕僚` / `幕僚角色` | **`幕僚`**（底键）· **`我的幕僚`**（面板标题）· **`幕僚角色`**（左栏分舱） | 两字底键对仗，分舱与管理页职责清晰 |
| `私人助理` / `幕僚长` / `私人主理人` | **`私人主理人`** | 全链路唯一主称（含兜底文案与 `dispatch-coordinator.ts`） |
| `1v1 直连` / `1v1 对话` | **`单独对话`**（概念）/ **`直接对话`**（按钮）/ **`待命 · 可直接对话`**（状态） | 去掉数字字母混排与 IM/游戏黑话 |
| `Lite-IFC 审批与隔离审计流水` | **`安全与审批记录`** | 隐藏内部协议缩写 |
| `机械复核结果` | **`系统复算结果`** | 去掉翻译腔 |
| `席位自报（未经宿主复算）` | **`幕僚自报（未经系统复算）`** | 弱化「宿主」等底层实现词 |
| `进修提案` | **`能力建议`** | 更符合高管幕僚团队语境 |
| `标杆案例` | **`范例参考`**（按钮 `设为范例` / `已设为范例`） | 自然克制，去汇报腔 |
| `交付溯源阅读器` | **`成果核验阅读`**（Tab 短名 **`核验阅读`**） | 缩短名词栈，直观易懂 |
| `过滤全部视图…` | **`搜事项、话题或幕僚…`** | 贴合 Bento 搜索舱语境 |
| `SOUL` / `SOUL.md` / `advisors/.../MEMORY.md` | **`角色设定`** / **`记忆文件`** | 默认界面不露路径与扩展名；仅高级原始文件视图保留文件名 |
| `只读（禁 write/edit）` | **`只读（不可改写文件）`** | 去掉内部工具名 |
| `桌台 inbox 新文件` | **`收件箱新文件`** | 与 `seat.yaml` 现有文案统一 |
| `原始 Markdown 记忆文件完好` | **`原始记忆文件完好`** | 去掉文档格式术语 |
| `降级运行` / `检查点` | **`基础整理（未连模型）`** / **`断点进度`** | 去掉分布式系统黑话 |
| `上次运行（UTC）` | **`上次运行：`**（本地时间） | 对齐 BUG-407 不裸露 UTC |
| `作用域 preference` | **`适用范围：个人偏好`** | 全部枚举经映射表输出，零裸英文枚举 |
| `Enter 保存 / Esc 取消` / `(Esc)` | **`回车保存 · Esc 取消`** / **`（Esc）`** | 遵循 D3：独立徽章留 `⌥⌘K`，中文句内用全角标点与「回车」 |

### 13 项内置策展打法中文展示映射（不改英文 `SKILL.md`）

| 技能标识（仅内部/Gate 16 英文源） | 人读中文名 | 一句话中文说明 |
|---|---|---|
| `action-plan` | 行动方案拆解 | 把已敲定的拆解转成可执行计划：每项写清负责人、时间、验收标准与止损线 |
| `decision-routing` | 决策分诊与升级 | 判断议题归哪条专业线、哪些可自行拍板、哪些须升级请你定夺 |
| `finance-compliance` | 财务合规筛查 | 涉及付款、开票、报销与入账依据时，核查职责分离、留痕与 AI 数值红线 |
| `first-conversation` | 首次开场引导 | 新幕僚台空档且只有打招呼时，一问定方向，不做连环盘问 |
| `management-breakdown` | 复杂议题拆解 | 将杂乱业务问题拆成观察事实、待证假设、各视角判据与行动项 |
| `market-sizing` | 市场与商机评估 | 用显式假设与双路测算评估市场体量、敏感性与值不值得跟进 |
| `memory-hygiene` | 长期记忆整理 | 判定什么值得记入长期记忆、怎么写得精炼并控制携带预算 |
| `morning-brief` | 晨报与周期复盘 | 创建定时提醒或周复盘，并在触发时结合记忆与承诺输出精炼简报 |
| `project-economics` | 项目经济测算 | 对报价、预算与方案测算回款节奏、人周成本、毛利底线与现金风险 |
| `self-reflection` | 经验复盘沉淀 | 从对话中提炼可复用经验，沉淀进记忆或起草可复用打法 |
| `session-recall` | 历史对话召回 | 在权限边界内检索过往会话原话、决策与关键数字 |
| `work-delivery` | 正式成果交付 | 将需留存或传阅的工作产出整理为带说明、证据与复核结果的交付包 |
| `workspace-discovery` | 工作台文件排查 | 避免空搜误判，规范在工作台内查找、核实文件与目录 |

## 方案与取舍

1. **单一术语表先行**：在 `src/client/contract/` 下集中维护枚举标签、13 项内置打法中文映射、工具中文名与结构化错误码字典，避免同一名词散落各处各自翻译。
2. **双语架构不变 + 对称纯度门禁**：保留 `zh`/`en` 双语与 `en-US` 零 CJK 断言，新增 `zh-CN` 中文纯度测试与 CDP 巡检（显式白名单外零意外英文词/裸枚举/裸路径）。
3. **模型层与用户层物理分离**：严守 Gate 16，`presets/assistant/skills/*/SKILL.md`、`personas/general.md` 与工具 schema 保持纯英文；人类可见中文只在展示映射层维护。
4. **不碰 `vendor/dsh/` 与脆弱 Hack**：`DSH 本地构建` 页签后缀按 **D4** 走 `_backlog/triggers.md` 登记，绝不写 DOM 抢写 hack，也不修改上游子模块。

## 验收标准

1. 默认 `zh` 启动下，页面 `lang="zh-CN"` 且启动自检/preflight 能显式提示 profile 是否覆盖了 `locale.preference`（不再静默滑入英文）。
2. 全界面严格执行「中文术语与语气规范（定稿）」，底栏三键为 `记忆 / 例行 / 幕僚`，无 `记忆与成果` / `私人助理` / `幕僚长` / `规矩·流程规则` 四词混用或 `1v1` 残留。
3. 在 `zh-CN` 模式下，客户端核心视图（左栏三视角与已归档、主画布与顶栏、记忆双透镜与后台整理、例行事务、我的幕僚与安全记录、成果核验阅读）不出现未经白名单豁免的英文枚举、英文报错、英文打法标题、内部路径/文件名（`SOUL.md`、`MEMORY.md`、`inbox/`、`write/edit`、`Lite-IFC` 等）或裸 UTC 时间戳。
4. 宿主常见业务与校验错误通过结构化 `errorCode` 经客户端 `fmtErr()` 输出地道中文；未知错误给出友好中文兜底而非原始英文句子/堆栈；`dispatch-coordinator.ts` 与 `ifc-hooks.ts` 提示口径同步统一。
5. `vendor/dsh/` 零改动；`_backlog/triggers.md` 已登记 `DSH 本地构建` 页签后缀上游触发项；Gate 16 模型侧纯英文与既有 `en-US` 零 CJK 契约全部保持全绿。
6. 新增 `zh-CN` 中文纯度单测与 CDP 巡检通过；`pnpm check`、`pnpm cdp:journeys`、`pnpm walk:dirty` 与真实 `zh-CN` 实机多屏截屏经用户目视验收确认。

## 切片台账

| 切片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| S1 基线与单一术语表 | 补 `tools/dev/start.sh` 与 `probes/cdp/preflight-core.ts` 语言覆盖自检；在 `src/client/contract/` 建立单一术语/枚举/13 项内置打法/工具中文名映射模块；在 `_backlog/triggers.md` 登记 `DSH 本地构建` 触发项 | 已完成 | `preflight-core.ts`、`webui-preflight.ts`（修 `args: {}` 后实机 `pnpm start` 报出 `语言：用户覆盖为 en（偏离默认中文；Settings → Language → 中文 可恢复）`）、`start.sh`、`i18n-labels.ts`、`preflight-core.test.ts` 与 `_backlog/triggers.md` 落地 |
| S2 前端 `src/client/` 文案全量精修 | 清理全部 43 处中文分支拉丁/路径/黑话，统一底栏 `记忆 / 例行 / 幕僚`、`私人主理人`、`单独对话`、Apple 快捷键标点与全部定稿术语（同步 `en` 对等表达与受影响单测/atlas） | 已完成 | 全量客户端域（`board/`、`contract/`、`conversation/`、`panels/`、`reader/`）统一完毕（含补修 `dream-tab.tsx` 剩余 `Markdown`），`docs/contracts/product.md` 与 `pnpm docs:atlas` 已同步 |
| S3 动态数据中文映射 | 接入 13 项内置打法中文展示、审计表席位中文名/工具中文名/详情人话化、记忆 `scope` 枚举中文映射、`dream-tab` 原因与阅读器核验原因翻译、预设/蓝图展示后缀收敛 | 已完成 | `memory-playbooks-view.tsx`、`cabinet-panel.tsx`、`memory-remembered-view.tsx`、`dream-tab.tsx`、`reader-model.ts`、`pack.yaml`、`finance/seat.yaml`、`cabinet-core.patch.yml` 落地（Gate 16 英文 `SKILL.md` 与 `persona.prefix` 零改动） |
| S4 宿主 `errorCode` 与 `fmtErr()` 全覆盖 | 宿主路由补充结构化 `errorCode`（+ 安全参数）并收口 `dispatch-coordinator.ts` / `ifc-hooks.ts` 提示；客户端 `fmtErr()` 覆盖全部业务错误并提供友好中文兜底（保留 `en-US` 零 CJK） | 已完成 | 5 份宿主路由（`brain`/`dream`/`growth`/`workflow`/`state-and-seat`）补齐 `errorCode`，`dispatch-coordinator.ts` 改为 `主理人派发任务`，`ifc-hooks.ts` 中文提示去内部英文标识，`i18n.ts` `fmtErr()` 双语防泄漏闭环 |
| S5 原生壳 `zh-CN` 走查、对称纯度防线与验收 | 切回真实 `locale.preference: zh` 逐屏走查 DSH 原生壳；新增 `zh-CN` 中文纯度单测与 CDP 巡检；跑通 `pnpm check`、`pnpm cdp:journeys`、`pnpm walk:dirty` 与实机截屏验收 | 已完成 | 新增 `tests/client/chinese-locale-purity.spec.ts`（含负控与 `fmtErr` 双向防泄漏）；`pnpm check` 999/999 + 17/17、`pnpm cdp:journeys` 12/12（`approvalAsks=0`）、`pnpm walk:dirty` 6 视口 + 深色 + `en-US` 零中文绿；已目视复核 `run-QULZuN` 6 张 `zh-CN` 实机截图并清理 runs |

## 关闭条件

全部 5 个切片达标、机械门禁、`zh-CN` / `en-US` 双向纯度检查与用户实机目视验收全绿后，翻 `status: 已结`、`可关闭：是` 并移入 `_backlog/_archive/settled_issues/`。
