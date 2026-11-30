---
status: 已修
severity: P1
opened: 2026-12-01
---

# BUG-110：专事内「待主人拍板 / 待回填项」在客厅、事项卡与顶栏完全隐身，回合结束还强清 `pendingQuestion`

> 严重级别：P1（信任与可达性级）｜发现：2026-12-01（4 单盯审 + 11-30 缺陷单复核）｜状态：已修（审查：agent — 数据层/客厅/端到端作答链路复核 + 全量测试与门禁 ｜ 去向：none）

继 [BUG-109](BUG-109-matter-status-delivery-contract.md)（完成信号虚标）之后，另一半导致用户「不知所措」的核心缺陷是：**专事里明明埋着大量等主人拍板/回填的问题，客厅界面上却风平浪静，用户只能一个个点进子窗口破案。**

## 现象与现场证据

1. **7 个活跃专事全部有待拍板/待回填项，但客厅零提示**：
   - `runtime/harness-home/cabinet/shared/matters.json` 中 11-29 三件（收购 17 项、研发 8+4 项、BBQ 5 项）与 12-01 四件（销售 3 项、运营 3 块板、研发设备待拍板、户外 Party 待补参数）全部处于 `pendingQuestion: false`（或缺失）。
   - 客厅顶栏右侧胶囊此时显示平静的「`幕僚团 · 3 位待命`」，不提示有事项正等主人拍板。
2. **客厅事项卡与总览板不展示待答状态，Dock 仅露出单条且强制跳窗**：
   - 客厅对话里的事项卡与「进展与成果 → 活跃专事总览」卡面上没有任何「待你拍板 N 项 / 待回答」角标或原地展开问题列表。
   - 客厅输入框上方 `ambient-dock` 即使命中未读/待答事项，也只折叠成单个 `1/N` 药丸，且唯一动作是跳进子窗口，无法在客厅总览并处理全部待答项。
3. **11-30 主理人缺陷单已明确指出同问题**（`runtime/harness-home/cabinet/desk/cabinet-ux-defects-2026-11-30.md` 缺陷 2），至今未在代码侧闭环。

## 根因（已确认，读码）

1. **后端只认 `ask_user_question` 工具调用，且回合结束强清状态**：
   - [roster-bridge.ts:250-268](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L250-L268) 仅在捕获 `ask_user_question` / `ask_user` 工具调用时置 `pendingQuestion: true`；而实际幕僚工作流为避免阻塞子席，将待确认/待回填项写入交付物 README/正文与收口总结，不触发该工具调用。
   - 更糟的是 [roster-bridge.ts:484](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L484)（`handleMatterTurnEnd`）在专事任一回合结束时无条件写入 `pendingQuestion: false`，直接抹掉待答标记。
   - `MatterRecord`（[matters.ts:34-48](../../../packages/cabinet-core/src/roster/matters.ts#L34-L48)）只有布尔值 `pendingQuestion?: boolean`，无法承载结构化的待答项清单（问题标题、选项、默认假设、条数）。
2. **客厅事项卡与总览板完全未消费待答态**：
   - [matter-cards.ts:62-76](../../../packages/dsh-smart-assistant/src/client/matter-cards.ts#L62-L76) 仅依据 `matter.status` 渲染标签，忽略 `pendingQuestion`；
   - [session-views.ts:59-72](../../../packages/dsh-smart-assistant/src/client/session-views.ts#L59-L72)「活跃专事总览」同样只读 `m.status`，无待答角标、无原地展开区；
   - [sidebar-slots.ts:245-251](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts#L245-L251) 顶栏 `alertCount = pendingConflicts + pendingProposals + waitingCount`，完全未计入需要主人拍板/回答的专事。
3. **客厅 Dock 单条吞没且只能跳窗**：
   - [ambient-dock.ts:27-36, 69-73](../../../packages/dsh-smart-assistant/src/client/ambient-dock.ts#L27-L36) 仅选 1 条 `topMatter` 渲染药丸，点击按钮直接 `openSession(topMatter.sessionId)`，缺乏「N 个事项在等你，共 M 项」的汇总展开与原地作答/按默认确认闭环。

## 复现

1. 在客厅一次交办 2–3 件重事项，各专席产出含「待主人拍板 / 待回填」项的交付草案并回流专事；
2. 停留在客厅主界面观察顶栏胶囊、事项跳转卡、「进展与成果 → 活跃专事总览」与底部 Dock；
3. 实际：顶栏仍显示「待命」，事项卡与总览板无任何「待你拍板 N 项」提示，必须逐个切进专事子窗口并在正文里翻找问题。

## 修复方案（已选）

1. `matters.ts`：`MatterRecord` 增 `pendingItems`（`{ id, label, source }`）；新增 `extractPendingItems()`（识别「待主人拍板 / 待确认 / 待回填 / 待补」小节下的列表项与行内「N 项待拍板」，去重、上限 20）与 `mergePendingItems()`（契约仍非 confirmed 时并入，已确认项不复活）。
2. `roster-bridge.ts`：结算与回合结束时从交付契约文本抽取待答项并持久化；`handleMatterTurnEnd` 仅在无 `pendingItems` 时清 `pendingQuestion`。
3. 宿主动作 `api/cabinet.matter { action: 'answer-pending', matterId, itemId?, answer? }`：把回答（缺省「按默认建议方案确认，继续推进」）以 `followup` 送回专事续跑，并消掉对应项。
4. 客户端：顶栏 `alertCount` 计入待拍板项；事项卡与活跃专事总览加「待你拍板 N 项」角标 + 原地展开清单（逐项回复 / 一键按默认确认）；Dock 汇总为「N 个事项在等你，共 M 项」并可原地展开。
5. 测试：core 抽取用例；host「回合结束不清零 + answer 回路」；client 角标与原地提交。

## 修好定义（判据，非计划）

- **数据层**：专事能够从交付契约/结构化回流中提取并持久化待主人拍板/回填项（含条数、简要问题与可选默认项），`handleMatterTurnEnd` 不得在存在未决待拍板项时将其误清零。
- **客厅汇总与卡片层**：
  1. 客厅常驻可见汇总入口（如「N 个事项在等你，共 M 项」），客厅顶栏计数与事项卡、活跃专事总览板统一显示待拍板/待回答角标；
  2. 支持在客厅按事项原地展开待答清单并提交回复（或按默认假设一键确认），提交后实时回写专事续跑并消掉角标，处理全部待答项「进入子窗口次数 = 0」。
- **回归判据**：原有 `ask_user_question` 触发的 `pendingQuestion` 链路不退化，无待答项时客厅保持零噪音。

## 关联

- 关联兄弟卡：[BUG-109](BUG-109-matter-status-delivery-contract.md)（交付状态契约）、[BUG-111](BUG-111-matter-cards-no-direct-deliverable-and-corrupted-summary.md)（事项卡直达与摘要失真）。
- 来源口径：`runtime/harness-home/cabinet/desk/cabinet-ux-defects-2026-11-30.md`（缺陷 2）与 `runtime/tmp/ux-research/cabinet-ux-research.html`（根源 B / 原则二）。

## 修复落地（证据）

- `matters.ts`：`MatterPendingItem` + `extractPendingItems`（识别「待主人拍板 / 待确认 / 待回填」小节下的嵌套标题与列表项，止于同级下一个标题；无小节时退化为「N 项」句）与 `mergePendingItems`（同标签保留原 id，契约转正即清空）。
- `roster-bridge.ts`：结算与回合结束时从交付契约文本抽取并持久化；`handleMatterTurnEnd` 只在无待答项时清 `pendingQuestion`；新增 `answerMatterPendingItems()`，把回答（或「按默认方案确认」）以真实 user 回合 `followup` 回专事并消项。
- 宿主动作 `api/cabinet.matter { action: 'answer-pending' }`；客户端顶栏 `alertCount`/`liveLabel`、事项卡、活跃专事总览板与 Dock 统一显示「N 个事项在等你，共 M 项」，事项卡与总览板原地展开清单（逐项回复 / 全部按默认确认），Dock 展开逐事项「全部按默认确认」。
- 证据：`tests/core/bug-109-114-contracts.spec.ts`（抽取与合并）；host 用例（回合结束不清零 → 客厅作答 → 项清空、`pendingQuestion` 归零、`followup` 计数 +1）；client 用例（⚠ 角标、原地提交打到 `answer-pending`、Dock 汇总与展开确认）。
- 回归：`ask_user_question` 触发链路不变（BUG-097 用例保持绿）；无待答项时客厅零噪音。
