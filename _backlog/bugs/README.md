# bugs/ · 这次不修的缺陷

当场修掉的不建卡（同类清扫写进该轮交付记录或提交说明）。建卡表示发现时决定这次不修。

提交只改这个目录：新建 `BUG-<NNN>-<slug>.md`，并在下面的表加一行。号在本文件取，不和 [`../issues/`](../issues/README.md) 的推敲卡混。

**下一个缺陷号**：已分配到 BUG-108，Next BUG ID = 109。本目录、[`../_archive/fixed_bugs/`](../_archive/fixed_bugs/README.md) 和 [`../_archive/suspended_bugs/`](../_archive/suspended_bugs/README.md) 一起算，取最大号加一。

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
| [BUG-095](BUG-095-auto-rejected-approval-reported-as-pending.md) | 专席审批 0–1000ms 内自动拒绝，派单层仍广播「等待主人审批」，把主人指向不存在的批准按钮 | P0 | 2026-11-30 |
| [BUG-096](BUG-096-turn-write-budget-hard-wall-splits-deliverables.md) | 每回合 6 次写盘硬墙 + 专席无提权通道，多文件交付被从中间砍断，逼出跨席拼接 | P1 | 2026-11-30 |
| [BUG-097](BUG-097-lobby-no-unread-signal-for-matter-replies.md) | 客厅对专事「有新回复 / 在等你回答」零感知——无未读状态、无待答复信号 | P1 | 2026-11-30 |
| [BUG-098](BUG-098-matter-done-status-means-turn-end-not-delivered.md) | 专事 `done` 的语义是「这一轮跑完了」，却被渲染成「已交付」 | P1 | 2026-11-30 |
| [BUG-099](BUG-099-dispatch-timeline-says-approved-on-rejection.md) | 派单时间线把「审批被拒」写成「审批通过，继续执行」 | P1 | 2026-11-30 |
| [BUG-100](BUG-100-verify-deliverable-ignores-broken-relative-links.md) | `verify_deliverable` 对断链、缺文件、编号断档一律返回 VERIFIED OK | P1 | 2026-11-30 |
| [BUG-101](BUG-101-glob-path-plus-slashed-pattern-returns-empty.md) | `glob` 同时给 `path` 与含 `/` 的 `pattern` 时静默返回空，诱导出「源码不存在」的错误结论 | P1 | 2026-11-30 |
| [BUG-102](BUG-102-cross-seat-stitched-deliverable-numbering-gaps.md) | 跨席拼接交付物出现编号断档（04→06→07）与 README 标签错位（05-/06- 指向 06/07） | P1 | 2026-11-30 |
| [BUG-103](BUG-103-matter-summary-first-line-fragment.md) | `matter.summary` 取「最后一条回复的第一行」，卡片/悬浮卡/dock 常显示半句话 | P2 | 2026-11-30 |
| [BUG-104](BUG-104-glob-wildcard-whole-tree-raw-output-overflow.md) | `glob` 用无分隔符的 `*` 在大树根上触发 20MB 原始输出溢出，错误信息不指向可用解法 | P2 | 2026-11-30 |
| [BUG-105](BUG-105-internal-protocol-text-rendered-as-inject-rows.md) | 面向模型的内部协议文本以 inject 行进入用户会话流（`cabinet-dispatch-result` / `cabinet-memory-notice`） | P2 | 2026-11-30 |
| [BUG-106](BUG-106-duplicate-wakeup-per-dispatch-approval-wait.md) | 同一派单连续两次等待态各自立即唤醒专事，产生两条重复的「去审批」回复 | P2 | 2026-11-30 |
| [BUG-107](BUG-107-matter-thread-has-no-identity-anchor.md) | 专事会话没有身份锚点，用户不知道自己在「独立专事」里 | P2 | 2026-11-30 |
| [BUG-108](BUG-108-lobby-chief-attempts-product-gui-edit-from-desk.md) | 客厅主理人在 desk 工作区尝试修改产品 GUI，连撞 13 次空 glob 后宣布「改不了」 | P2 | 2026-11-30 |

## frontmatter

新卡照这个写。文件第一行是 `---`，字段顺序固定，第一项是 `status`。

```yaml
---
status: 排查中
severity: P1
opened: YYYY-MM-DD
---
```

| 字段 | 写什么 |
|---|---|
| `status` | 活跃四值：`排查中` / `修复就绪` / `修复落地` / `等人拍板`，何时翻见上面的表 |
| `severity` | `P0` 阻断，`P1` 重要，`P2` 次要——它是修复通道的分岔口（P0 走本人）。此 P 编号是**缺陷严重级**，与 [`README.md`](../../README.md) 的 P1–P3 产品判据无关 |
| `opened` | `YYYY-MM-DD`，与正文发现日相同 |

离开本目录时只改 `status`。修好了改成 `已修`，卡进 [`fixed_bugs/`](../_archive/fixed_bugs/README.md)。查明了、还没修，改成 `待修`，卡进 [`suspended_bugs/`](../_archive/suspended_bugs/README.md)。`severity` 和 `opened` 不动。正文里的状态句留着，不抄进 frontmatter。

## 模板

```markdown
---
status: 排查中
severity: P1
opened: YYYY-MM-DD
---

# BUG-<NNN>：<一句话标题>

> 严重级别：P0（阻断）/ P1（重要）/ P2（次要）｜发现：YYYY-MM-DD｜状态：排查中 ｜ 审查：—（出口前填）｜ 去向：—（出口前填）

## 症状

## 根因（假设）

## 复现

## 修复关联

## 修好定义
```

`## 修好定义` 在 `修复就绪` 前必须非空；`审查：` 与 `去向：` 在出口前补，记录在状态行。
