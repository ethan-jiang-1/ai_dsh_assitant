# bugs/ · 这次不修的缺陷

> **动手前先读 [`report-bug`](../../.agents/skills/report-bug/SKILL.md)**：它记的是最容易踩错的判断（号从哪取、为什么停在 `排查中`、严重级只有 `P0`–`P2`、什么算「已修」）。格式与状态机以本文件为准。

当场修掉的不建卡（同类清扫写进该轮交付记录或提交说明）。建卡表示发现时决定这次不修。

提交只改这个目录：新建 `BUG-<NNN>-<slug>.md`，并在下面的表加一行。号在本文件取，不和 [`../issues/`](../issues/README.md) 的推敲卡混。

**下一个缺陷号**：已分配到 BUG-218，Next BUG ID = 219。本目录、[`../_archive/fixed_bugs/`](../_archive/fixed_bugs/README.md) 和 [`../_archive/suspended_bugs/`](../_archive/suspended_bugs/README.md) 一起算，取最大号加一。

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
| [BUG-209](BUG-209-matter-pending-items-invisible-inside-matter.md) | 专项会话内无法查看或答复 README 派生待拍板项（`pendingItems` 双失踪） | P1 | 2026-12-04 |
| [BUG-210](BUG-210-matter-header-title-loss-and-overlap-with-right-reader.md) | 打开右侧「溯源阅读」时专项顶栏标题被挤没（1440px）且窄屏（1024px/900px）控件文字重叠 | P1 | 2026-12-04 |
| [BUG-211](BUG-211-archived-matter-click-desyncs-workspace-and-matters-json.md) | 点击「已归档」专项仅解档 DSH 会话未同步 `matters.json`，缺失会话时抛未捕获异常 | P1 | 2026-12-04 |
| [BUG-212](BUG-212-alt-meta-n-shortcut-creates-orphan-session-invisible-in-board.md) | 快捷键 `Alt+Meta+N` 绕过 CSS 隐藏的「新建会话」按钮，创建看板不可见的孤儿会话 | P1 | 2026-12-04 |
| [BUG-213](BUG-213-footer-utility-badge-occludes-icon.md) | 左栏底部工具栏角标（`.dsha-nav-badge`）直接压住并遮挡「记忆」「规矩」图标本体 | P2 | 2026-12-04 |
| [BUG-214](BUG-214-collapsed-rail-drops-matter-alert-and-silently-truncates-items.md) | 侧栏收起态漏报：专项内顶栏「N 件等你拍板」消失，且窄栏超过 6 项静默截断无溢出提示 | P2 | 2026-12-04 |
| [BUG-215](BUG-215-legacy-brand-and-engineering-jargon-leftovers-across-ui.md) | 多处界面残留旧品牌名「高管幕僚台」与内部工程术语（`SEALED`/`EXT`/`COORD`、`进入主对话`、`客厅`等） | P2 | 2026-12-04 |
| [BUG-216](BUG-216-deliverable-free-delivered-matter-downgraded-to-active.md) | 无独立目录交付物的 `delivered` 专项被静默降级为 `turned` 归入「办理中」 | P2 | 2026-12-04 |
| [BUG-217](BUG-217-matter-progress-tab-duplicates-archive-button-without-toast.md) | 专项「进展与成果」页顶部重复出现第二个「✓ 办完归档」按钮且缺 Toast 反馈 | P2 | 2026-12-04 |
| [BUG-218](BUG-218-specialist-1v1-session-loses-sidebar-orientation.md) | 进入后台幕僚 1v1 直连会话后左栏所有导航项均失焦 | P2 | 2026-12-04 |
