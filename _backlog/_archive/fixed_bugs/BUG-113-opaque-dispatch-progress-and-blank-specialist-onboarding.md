---
status: 已修
severity: P2
opened: 2026-12-01
---

# BUG-113：后台多专席执行期呈「黑盒干等」，且首次点开懒启专席空窗缺少自述与引导

> 严重级别：P2（过程可感知性与新手指引级）｜发现：2026-12-01（00:20–00:35 旅程实录 + 源码核查）｜状态：已修（审查：agent — 里程碑事件源与空窗引导复核 + 全量测试与门禁 ｜ 去向：none）

后台 4 位幕僚并行执行 2–5 分钟期间，客厅只给一句笼统的「后台消化中 (4)」，用户看不到谁在干什么、进行到哪一步、算术校验是否通过；此外首次点开懒启专席（如调研官）时，落入一个只有一行冷冰冰安全声明的空白窗口，用户不知从何下手。

## 现象与现场证据

1. **并行执行 2–5 分钟完全黑盒**：
   - 2026-12-01 00:20–00:22 四张派单后台并行运行时，客厅 Dock 仅显示 `后台消化中 (4)`，专事派单卡仅显示静态的 `◉ 隔离执行中`，没有任何阶段推进（搜索中 / `cabinet_calc` 测算中 / 生成文档中 / `verify_deliverable` 校验通过 79 条金额）。
2. **首次点开懒启专席面对空白窗口**：
   - 00:35:07 用户点击调研官席位，系统懒创建空会话打开；页面顶部只显示席位名称与一行「🌐 外联情报隔离区 · 物理禁 Shell · 外部来源自动标记污点」，主区域完全空白，既不解释「为什么这里是空的」，也没有任何可点击的开场任务卡。

## 根因（已确认，读码）

1. **派单步骤轨未订阅执行期工具/阶段事件，客厅也未展开实时旅程**：
   - [roster-bridge.ts:201-216, 670-675](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts#L201-L216) 仅在 `queued`、`running`（固定文案 `${toDisplayName} 执行中`）与 `settled`（固定文案 `复核完成并回流…`）三个时间点向 `dispatch.steps` 追加记录；子席执行期间调用 `web_search`、`cabinet_calc`、`write`、`verify_deliverable` 等关键里程碑与核验指标完全未写入 `steps`。
   - [ambient-dock.ts:54, 79-83](../../../packages/dsh-smart-assistant/src/client/ambient-dock.ts#L54) 将全部活跃派单压成单句 `后台消化中 (N)`，既不展示按席位/事项分组的当前阶段，也无法原地展开查看。
2. **非 primary 专席在空会话 Hero 槽位缺少引导卡**：
   - [sidebar-slots.ts:194-203](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts#L194-L203) 仅给 primary 客厅渲染了 3 张 `HERO_STARTERS` 卡片（`:214-234`），而对所有非 primary 专席提前 `return`，只渲染了窄席位胶囊和 `dsha-specialist-boundary` 权限条，未在空会话（`seatBlankById[seat.id] === true`）提供人话自述与 2–3 个可直接填入的任务示例。

## 复现

1. 在客厅同时交办 2–4 件重事项，观察 1–3 分钟执行期内的客厅 Dock 与「进展与成果 → 交接轨」；
2. 点击「我的幕僚」中从未对话过的专席（如调研官）的「1v1 直连」；
3. 实际：执行期内进度文案始终停在「后台消化中 / 执行中」无阶段变化；懒启专席打开后除顶部一条权限声明外通篇空白。

## 修复方案（已选）

1. `roster-bridge.ts`：`tool/call` 期间把关键里程碑（`web_search` 检索、`cabinet_calc` 测算、`write` 成文、`verify_deliverable` 校验）写进执行中派单的 `steps`；`tool/result` 补「核验通过 N 条」等结果文案。
2. `ambient-dock.ts`：后台胶囊改显示当前活跃派单的最新阶段（`席位 · 阶段`），多单折叠计数可原地展开。
3. `sidebar-slots.ts`：非 primary 专席空会话 Hero 渲染身份自述（擅长什么 / 为何为空 / 与主理人关系）+ 2–3 个按 preset 生成的点击即填示例；开聊后自然收敛。
4. 测试：host steps 断言 + client 空窗引导断言（primary 不回归）。

## 修好定义（判据，非计划）

- **执行期可感知**：后台派单执行过程中，宿主将关键阶段事件（如资料检索、离线测算、成文落盘、`verify_deliverable` 通过与核验条数）实时写入 `dispatch.steps` / 摘要，客厅与交接轨无需跳窗即可看到每个活跃专席当前所处阶段及核验结果。
- **专席空窗引导**：当非 primary 专席首次懒启为空会话时，Hero 区展示一句人话身份自述（擅长什么、为什么当前为空、以及与客厅主理人的关系）和 2–3 个基于该席位能力的点击即填开场示例；开始对话后自然收敛不占屏。

## 关联

- 来源研究：`runtime/tmp/ux-research/cabinet-ux-research.html`（00:20–00:22 / 00:35:07 旅程节点、原则三）。
- 关联兄弟卡：[BUG-111](BUG-111-matter-cards-no-direct-deliverable-and-corrupted-summary.md)（客厅真相面板与状态一致性）。

## 修复落地（证据）

- `roster-bridge.ts`：`tool/call` 期间把 `web_search` / `read_document` / `cabinet_calc` / `verify_deliverable` / 交付物 `write`·`edit` 写成执行中派单的 `steps` 里程碑；`tool/result` 收尾写入真实核验结论（`交付核验通过（79 项金额 · 3 处引用）`）。
- `ambient-dock.ts`：单张在途派单显示「后台消化中 (N) · 当前阶段」，多单保留折叠计数。
- `sidebar-slots.ts`：非 primary 专席空会话（`seatBlankById`）渲染人话自述（擅长什么 / 为何为空 / 与主理人关系）+ 按 preset（外联 / 内密 / 综合）生成的 3 个点击即填示例；开聊后自然收敛，primary 不受影响。
- 证据：host 用例（`verify_deliverable` 调用 → `交付核验中`，结果 → `交付核验通过（79 项金额 · 3 处引用）`）；client 用例（空白调研官出现 onboarding 与 3 张 starter，primary 不出现）。
- 回归：`appendDispatchStep` 7 步窗口与既有交接轨渲染不变。
