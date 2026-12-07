# bugs/ · 这次不修的缺陷

> **动手前先读 [`report-bug`](../../.agents/skills/report-bug/SKILL.md)**：它记的是最容易踩错的判断（号从哪取、为什么停在 `排查中`、严重级只有 `P0`–`P2`、什么算「已修」）。格式与状态机以本文件为准。

当场修掉的不建卡（同类清扫写进该轮交付记录或提交说明）。建卡表示发现时决定这次不修。

提交只改这个目录：新建 `BUG-<NNN>-<slug>.md`，并在下面的表加一行。号在本文件取，不和 [`../issues/`](../issues/README.md) 的推敲卡混。

**下一个缺陷号**：已分配到 BUG-476，Next BUG ID = 477。本目录、[`../_archive/fixed_bugs/`](../_archive/fixed_bugs/README.md) 和 [`../_archive/suspended_bugs/`](../_archive/suspended_bugs/README.md) 一起算，取最大号加一。

## 缺陷卡模板

```markdown
---
status: 排查中
severity: P2
opened: YYYY-MM-DD
---

# BUG-<NNN>：<一句话标题>

> 严重级别：P2（…）｜发现：YYYY-MM-DD（证据来源）｜状态：排查中

## 现象与现场证据
- 读过什么、跑过什么命令、看到什么输出（没跑过的不写）。

## 根因（读码确认 / 假设）
- 已确认证据或待验证假设；被证伪的假设保留在卡上，不擦掉。

## 复现
1. …

## 修复方案（候选，未选定）
- 方案 A：…（代价：…）
- 方案 B：…（代价：…）

## 修好定义
<!-- 翻 `修复就绪` 时必填：客观验收判据，不是计划；`排查中` 阶段留空或暂不建此节 -->
```

## frontmatter

- `status`：唯一权威阶段值；活跃值 `排查中` / `修复就绪` / `修复落地` / `等人拍板`，归档出口值 `已修` / `待修`（Gate 15 禁止带出口值或 `可关闭：是` 的卡滞留本目录）。
- `severity`：闭集 `P0` / `P1` / `P2`（Gate 15 机械校核，严禁自造 `P3` 等值）。
- `opened`：建卡日期（`YYYY-MM-DD`）。

## 修复通道与授权

- **修复就绪自带修复授权**：根因有证据确认、修复路径已选、`## 修好定义` 已写——翻到 `修复就绪` 那一刻，卡既是车票也是授权，不必再请示。
- **`## 修好定义` 是判据，不是计划**：`修复就绪` 与 `修复落地` 期间必须非空；空节 = 没定义「修好」，不满足翻转守卫。
- **例外（severity 的消费方）**：P0，或修复触及 根 [`AGENTS.md`](../../AGENTS.md) 常设指令 / 入口链 / 门禁与验收合同 / [`docs/`](../../docs/AGENTS.md) 合同 / 包的公开行为 / 已记录决定（notes）→ 不自授权，翻 `等人拍板` 走本人，或并进问题卡。P1/P2 修复型自授权。
- **根因纪律**：「根因（假设）」到确认要有证据——一个 bundle、一段 git 历史、一次对照；被证伪的假设留在卡上，不擦掉。
- **审查**：`修复落地` 出口前在状态行记 `审查：agent — …` / `审查：user — …` / `审查：跳过 — 理由`；机械检查不跳，`跳过` 不写成 verified，P0 不跳。
- **去向**：`修复落地` 出口前在状态行记 `去向：implemented | proposed | rejected | deferred | none`（默认 `none`，本地判据出处见 [Note 收件去向默认 none 与 owner 优先](../../notes/implemented/process/2026-11-30-note-intake-owner-first.md)；若排查实证证伪一类诱人绕行或平台假设，就地补充所属 owner Note 或按 [`notes/rejected/AGENTS.md`](../../notes/rejected/AGENTS.md) 吐出负知识并挂回活 `docs/`）；写入时机见 [`notes/AGENTS.md`](../../notes/AGENTS.md)。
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
| [BUG-464](BUG-464-automations-active-filter-tab-hijacked-by-new-btn-guard.md) | 「自动化任务」页点击「已开启」状态筛选标签被 `brand-and-home.ts` 误拦截，用户被踢回主理人对话 | P1 | 2026-12-07 |
| [BUG-465](BUG-465-mod-p-file-search-bypasses-ephemeral-isolation.md) | DSH 0.2.2 全局文件搜索快捷键 `Alt+⌘P` / `⌘P` 绕过临时对话隔离，直接打开工作台文件树 | P1 | 2026-12-07 |
| [BUG-466](BUG-466-matter-and-manual-schedules-missing-and-raw-utc.md) | 专事、分话题及 DSH 0.2.2 手动创建的活跃定时提醒在「规矩 / 记忆 / 进展」三处全面隐身，且 `scheduledAt` 裸露原始 ISO UTC 时间 | P1 | 2026-12-07 |
| [BUG-467](BUG-467-specialist-composer-hides-effort-without-depth-toggle.md) | 1v1 专席与临时对话未挂载「日常快答 / 深度研判」，原生模型按钮却仍被全局隐藏推理深度标识 | P1 | 2026-12-07 |
| [BUG-468](BUG-468-external-seat-dir-classification-state-dom-desync.md) | 「我的幕僚」新增/编辑席位切到「情报外联档」时授权目录密级状态与下拉显示脱节，错误写入禁止的 `confidential` 导致保存失败 | P1 | 2026-12-07 |
| [BUG-469](BUG-469-add-seat-empty-submit-blames-hidden-seat-id.md) | 「我的幕僚」新增席位空表单点「保存」报错指向折叠隐藏的技术字段「席位 ID」，而非可见必填项「显示名」 | P1 | 2026-12-07 |
| [BUG-470](BUG-470-memory-hub-manual-entries-missing-forget-button.md) | 「记忆与成果」手动/快速记住的条目缺失「别记」按钮，行内清空保存却反指用户去点不存在的「别记」 | P1 | 2026-12-07 |
| [BUG-471](BUG-471-focus-ring-clipped-in-action-board-and-reader-tabs.md) | 左栏行动看板 `.dsha-board-scroll` 与右栏溯源阅读器 `.dsha-reader-tabs` 裁切键盘焦点环（`ringCutBy` 命中） | P1 | 2026-12-07 |
| [BUG-472](BUG-472-reader-parses-horizontal-rule-as-clickable-dead-fact.md) | 右栏「溯源阅读」将 Markdown 分隔线 `---` 与 Frontmatter 误解析为可点击「事实」按钮，导致死点击与脏正文 | P1 | 2026-12-07 |
| [BUG-473](BUG-473-untrusted-conflict-accept-dead-end-across-three-surfaces.md) | 外源不可信记忆冲突在 `AmbientDock`、`TA 记得的` 与「原始档案」三处均呈主按钮「采纳」，点击必报死胡同错误且无跳转入口 | P1 | 2026-12-07 |
| [BUG-474](BUG-474-routines-delete-no-confirmation-next-to-run.md) | 「流程规则」卡片破坏性「删除」按钮紧贴「立即试跑」且零二次确认，误点即永久删毁规则（含内置默认例程） | P1 | 2026-12-07 |
| [BUG-475](BUG-475-action-board-empty-search-blank-no-feedback.md) | 左栏行动看板搜索无匹配时呈现整片纯空白无反馈，缺少空态提示与一键清空入口 | P1 | 2026-12-07 |
| [BUG-476](BUG-476-memory-hub-quick-bar-crushes-input-on-mobile.md) | DSH 0.2.2 窄屏/移动端（`390×844`）下「记忆与成果」顶部「快速记住」栏不换行，输入框被压扁至 `128px` | P1 | 2026-12-07 |
