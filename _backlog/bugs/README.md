# bugs/ · 这次不修的缺陷

> **动手前先读 [`report-bug`](../../.agents/skills/report-bug/SKILL.md)**：它记的是最容易踩错的判断（号从哪取、为什么停在 `排查中`、严重级只有 `P0`–`P2`、什么算「已修」）。格式与状态机以本文件为准。

当场修掉的不建卡（同类清扫写进该轮交付记录或提交说明）。建卡表示发现时决定这次不修。

提交只改这个目录：新建 `BUG-<NNN>-<slug>.md`，并在下面的表加一行。号在本文件取，不和 [`../issues/`](../issues/README.md) 的推敲卡混。

**下一个缺陷号**：已分配到 BUG-133，Next BUG ID = 134。本目录、[`../_archive/fixed_bugs/`](../_archive/fixed_bugs/README.md) 和 [`../_archive/suspended_bugs/`](../_archive/suspended_bugs/README.md) 一起算，取最大号加一。

## 修复通道与授权

- **修复就绪自带修复授权**：根因有证据确认、修复路径已选、`## 修好定义` 已写——翻到 `修复就绪` 那一刻，卡既是车票也是授权，不必再请示。
- **`## 修好定义` 是判据，不是计划**：`修复就绪` 与 `修复落地` 期间必须非空；空节 = 没定义「修好」，门禁红。
- **例外（severity 的消费方）**：P0，或修复触及 根 [`AGENTS.md`](../../AGENTS.md) 常设指令 / 入口链 / 门禁与验收合同 / [`docs/`](../../docs/AGENTS.md) 合同 / 包的公开行为 / 已记录决定（notes）→ 不自授权，翻 `等人拍板` 走本人，或并进问题卡。P1/P2 修复型自授权。
- **根因纪律**：「根因（假设）」到确认要有证据——一个 bundle、一段 git 历史、一次对照；被证伪的假设留在卡上，不擦掉。
- **审查**：`修复落地` 出口前在状态行记 `审查：agent — …` / `审查：user — …` / `审查：跳过 — 理由`；机械检查不跳，`跳过` 不写成 verified，P0 不跳。
- **去向**：`修复落地` 出口前在状态行记 `去向：implemented | proposed | rejected | deferred | none`；note/trigger 的写入时机见 [`notes/AGENTS.md`](../../notes/AGENTS.md)。
- **riding 依赖**：验证若随另一件工作走（如沿用某张卡的判据），在 `## 修好定义` 里点名那件工作，不写即兴句子。

## 状态怎么翻

frontmatter `status` 是当前阶段的唯一家；状态行镜像它（`状态：` 记号）并拥有历史。守卫到位才翻，翻的人与记录如下：

| From | 守卫 | To | 谁 |
|---|---|---|---|
| （开卡） | 分诊后——确认是缺陷、决定这次不修 | 排查中 | agent |
| 排查中 | 根因有证据确认 + 修复路径已选 + `## 修好定义` 已写；P1/P2 修复型 | 修复就绪 | agent（翻转即票即授权） |
| 排查中 | 同样就绪，但 P0 或触及上面例外清单 | 等人拍板 | agent（把通道问题写清楚） |
| 排查中 | 查明但决定不修/延后 | 待修（归档） | agent |
| 排查中 | 查明**不是缺陷**（症状为测量/环境假象等） | 待修（归档）——卡首行必须写明「查明为非缺陷」与证伪证据 | agent |
| 修复就绪 | 修复落进树 | 修复落地 | agent |
| 修复就绪 / 修复落地 | 根因或路径被证伪——验收失败或新证据 | 排查中（向后翻，撤回留在卡上） | agent |
| 修复落地 | `## 修好定义` 满足、证据已记、`审查：` 与 `去向` 已记 | 已修（归档） | agent |
| 任意活跃值 | 下一步是本人的选择 | 等人拍板 | agent（🔒 仅本人可判时） |
| 任意活跃值 | 本人叫停、无结论 | 待修（归档） | 仅本人 |
| 等人拍板 | 本人明确答复 | 回等待前状态，或出口 | 仅本人 |
| 已修 | 永不重开——回归/复发＝引用旧卡开新卡 | — | — |

**「查明为非缺陷」不是第三个终态**：出口越少越守得住，它记 `待修`，含义由卡首行那句话限定（首行必须写明「查明为非缺陷」与证伪证据）。

**沉默不翻转；出口值只在归档的那次改动里翻。** 共享翻转法在[入口 README](../README.md#卡的生命周期)。

修完就 `git mv` 到 [`../_archive/fixed_bugs/`](../_archive/fixed_bugs/README.md)，文件名不变，frontmatter 的 `status` 改成 `已修`，状态行补修复结论与 `审查：`。查明了、还没修的，进 [`../_archive/suspended_bugs/`](../_archive/suspended_bugs/README.md)，`status` 改 `待修`——挂起不是修好。卡与去向载体（note/trigger）同变更；写入时机见 [`notes/AGENTS.md`](../../notes/AGENTS.md)。

## 活跃清单

| Bug | 标题 | 严重级 | 发现 |
|---|---|---|---|
| [BUG-125](BUG-125-stale-matters-never-rehydrated-on-boot-or-read.md) | 存量事项启动与读取时从不按交付物契约回检，历史草稿继续虚标「✓ 已交付」且待拍板聚合永不亮起 | P1 | 2026-12-01 |
| [BUG-126](BUG-126-progress-tab-auto-scrolls-to-bottom.md) | 点开「进展与成果」页签时滚动容器自动贴底（`scrollTop = 2688px`），首屏直接藏掉「活跃专事总览」 | P1 | 2026-12-01 |
| [BUG-127](BUG-127-memory-provenance-truncates-to-session-and-missing-css.md) | 「记忆与成果」来源会话被截成 `session-`，且 7 个新增 `dsha-*` 类缺 CSS 定义、记忆质询按钮默认 `opacity: 0` 隐身 | P1 | 2026-12-01 |
| [BUG-128](BUG-128-sidebar-duplicate-routines-schedules-and-mixed-sessions.md) | 左栏导航并存「常规流程」与「自动化任务」、顶栏「私人助理」与「首 私人主理人」分叉，工作区混排四类会话致用户迷路 | P1 | 2026-12-01 |
| [BUG-129](BUG-129-composer-depth-conflicts-with-native-low-and-dev-jargon.md) | 输入框「快答 / 深想」与原生模型栏「`Low`」脱节打架，且暴露「`工作区内修改`」「`Custom`」「`描述你想要构建的内容`」等开发者文案 | P1 | 2026-12-01 |
| [BUG-130](BUG-130-blank-specialist-hero-broken-grid-double-period-and-new-chat-row.md) | 空白专席首屏呈 4 格残缺网格、残留「探索未至之境 预览版」与双重句号，刚懒启的专席左栏显示「新会话」 | P2 | 2026-12-01 |
| [BUG-131](BUG-131-companion-tabs-occluded-by-composer-and-raw-markdown-leak.md) | 「进展与成果 / TA 记得的」底部被悬浮输入框遮挡正文，交接轨摘要泄漏截断 Markdown 表格与半截链接 | P2 | 2026-12-01 |
| [BUG-132](BUG-132-diagnose-cabinet-misses-topic-originated-matters.md) | `pnpm diagnose --cabinet` 只追 `chief.currentSessionId` 单根，100% 漏检从「分话题 (`话`)」发起的全部专事并误报 `none (clean)` | P2 | 2026-12-01 |
| [BUG-133](BUG-133-e2e-cdp-driver-async-eval-and-ux-walk-gaps.md) | 端到端 CDP 探针工具缺口：`cdp-driver.mjs` 异步 `evaluate` 静默返回 `{}` 且不抓网络错误，缺多页面交互巡检闭环 | P2 | 2026-12-01 |
