# bugs/ · 这次不修的缺陷

当场修掉的不建卡（同类清扫写进该轮交付记录或提交说明）。建卡表示发现时决定这次不修。

提交只改这个目录：新建 `BUG-<NNN>-<slug>.md`，并在下面的表加一行。号在本文件取，不和 [`../issues/`](../issues/README.md) 的推敲卡混。

**下一个缺陷号**：已分配到 BUG-117，Next BUG ID = 118。本目录、[`../_archive/fixed_bugs/`](../_archive/fixed_bugs/README.md) 和 [`../_archive/suspended_bugs/`](../_archive/suspended_bugs/README.md) 一起算，取最大号加一。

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
| [BUG-109](BUG-109-matter-status-delivery-contract.md) | 事项「已交付」与交付契约脱节：draft 被虚标 delivered ＋ 派单目录靠散文正则丢失 | P1 | 2026-12-01 |
| [BUG-110](BUG-110-pending-decisions-invisible-in-lobby.md) | 专事「待主人拍板 / 待回填项」在客厅、事项卡与顶栏完全隐身，回合结束强清 `pendingQuestion` | P1 | 2026-12-01 |
| [BUG-111](BUG-111-matter-cards-no-direct-deliverable-and-corrupted-summary.md) | 事项卡与总览板缺少交付物直达入口、摘要被对话碎片覆盖且多面口径割裂（「跳窗探案」） | P1 | 2026-12-01 |
| [BUG-112](BUG-112-memory-silent-write-fake-explicit-and-crud-ui.md) | 长期记忆静默直写且将模型引申虚标为 `user-explicit`，面板缺来源质询并退化为纯文本行 CRUD | P1 | 2026-12-01 |
| [BUG-113](BUG-113-opaque-dispatch-progress-and-blank-specialist-onboarding.md) | 后台多专席执行期呈「黑盒干等」，首次点开懒启专席空窗缺少自述与引导 | P2 | 2026-12-01 |
| [BUG-114](BUG-114-routines-schedules-no-provenance-and-opaque-trigger.md) | 常规流程（例程）与日程缺少来源反查，触发原因与空收件箱试跑不透明 | P2 | 2026-12-01 |
| [BUG-115](BUG-115-arithmetic-gate-never-recomputes-scripts.md) | 算术闸只比对自报数字：`verify_deliverable` 从不执行 `script`，`missing-script` 生产不可达 | P1 | 2026-12-01 |
| [BUG-116](BUG-116-reader-trusts-seat-written-verification-json.md) | 阅读器「机械复核结果」采信席位自写的 `verification.json`，宿主不复算、不签名 | P1 | 2026-12-01 |
| [BUG-117](BUG-117-memo-gate-english-only-headings-and-daibu-placeholder.md) | 决策备忘结构门只认英文小标题、把「待补」判成占位违规，中文交付一次挂 17 条 | P2 | 2026-12-01 |
