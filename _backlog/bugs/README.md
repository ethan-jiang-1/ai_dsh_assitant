# bugs/ · 这次不修的缺陷

> **动手前先读 [`report-bug`](../../.agents/skills/report-bug/SKILL.md)**：它记的是最容易踩错的判断（号从哪取、为什么停在 `排查中`、严重级只有 `P0`–`P2`、什么算「已修」）。格式与状态机以本文件为准。

当场修掉的不建卡（同类清扫写进该轮交付记录或提交说明）。建卡表示发现时决定这次不修。

提交只改这个目录：新建 `BUG-<NNN>-<slug>.md`，并在下面的表加一行。号在本文件取，不和 [`../issues/`](../issues/README.md) 的推敲卡混。

**下一个缺陷号**：已分配到 BUG-488，Next BUG ID = 489。本目录、[`../_archive/fixed_bugs/`](../_archive/fixed_bugs/README.md) 和 [`../_archive/suspended_bugs/`](../_archive/suspended_bugs/README.md) 一起算，取最大号加一。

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
| [BUG-477](BUG-477-session-reference-bypasses-external-seat-isolation.md) | DSH 0.2.2 `@session` 引用绕过 `cabinet-external` 物理隔离与临时对话隔离 | P0 | 2026-12-07 |
| [BUG-478](BUG-478-orphaned-growth-proposals-badge-mismatch-and-dead-end.md) | 待批准进修提案在「记忆与成果」缺失导致左栏角标虚高，且外源提案在 `AmbientDock` 陷入死胡同 | P1 | 2026-12-07 |
| [BUG-479](BUG-479-raw-file-save-and-sibling-actions-lack-sync-busy-lock.md) | 「原始档案编辑」保存文件与伴生页签/卡片操作缺少同步 `busyRef` 单飞锁，双击并发触发 `HTTP 409` | P1 | 2026-12-07 |
| [BUG-480](BUG-480-seat-form-auth-dir-validation-bypass-and-collapsed-error.md) | 「我的幕僚」席位表单添加授权目录绕过校验爆英文 `HTTP 400`，且高级区报错后 `<details>` 不自动展开 | P1 | 2026-12-07 |
| [BUG-481](BUG-481-overdue-restate-inline-editor-missing-save-cancel-buttons.md) | 「记忆与成果」逾期承诺「改口径」渲染裸文本框且无保存/取消按钮 | P1 | 2026-12-07 |
| [BUG-482](BUG-482-skills-editor-discards-dirty-draft-and-submits-empty-400.md) | 「记忆与成果 → 打法库」编辑器切页签静默丢弃未保存草稿，且空正文提交触发英文 `HTTP 400` | P1 | 2026-12-07 |
| [BUG-483](BUG-483-mobile-crushes-kb-search-and-routine-title-inputs.md) | DSH 0.2.2 移动端（`390×844`）压扁资料库搜索框与新建规则标题框，且移动端输入巡检存在盲区 | P1 | 2026-12-07 |
| [BUG-484](BUG-484-routine-slash-command-locale-leak-and-isolation-bypass.md) | `/routine` 斜杠指令泄露中英混杂文案、英文模式回复中文，且越界暴露于隔离专席与临时对话 | P1 | 2026-12-07 |
| [BUG-485](BUG-485-english-reader-malformed-verification-cjk-leak.md) | 英文/非中文 0.2.2 语言下「溯源阅读器」核验降级原因泄露中文，且「沉淀打法」硬编码中文后缀 | P1 | 2026-12-07 |
| [BUG-486](BUG-486-chinese-seat-form-english-enums-and-picker-cancel-false-error.md) | 「我的幕僚」中文表单泄露原始英文枚举值，且取消系统目录弹窗误触发错误横幅 | P1 | 2026-12-07 |
| [BUG-487](BUG-487-fallback-overlays-missing-drag-exclude-and-dead-dsw-token.md) | DSH 0.2.2 降级浮层缺失 `data-window-drag-exclude` 且 `.dsha-toast-fb` 引用不存在的 `--dsw-bg-elevated` | P1 | 2026-12-07 |
| [BUG-488](BUG-488-per-seat-memory-silent-error-and-closed-details-probe-false-red.md) | 「按席位查看专属记忆」静默吞错伪装为空状态且不刷新，且几何探针误报闭合 `<details>` 隐藏控件 | P1 | 2026-12-07 |
