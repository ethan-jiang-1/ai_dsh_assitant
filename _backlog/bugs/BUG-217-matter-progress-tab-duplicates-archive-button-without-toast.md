---
status: 排查中
severity: P2
opened: 2026-12-04
---

# BUG-217：专项「进展与成果」页顶部重复出现第二个「✓ 办完归档」按钮，且触发后缺少归档成功 Toast 反馈

> 严重级别：P2（同屏出现两个完全同名的主操作按钮且行为反馈不一致）｜发现：2026-12-04（exploratory CDP 测试）｜状态：排查中

## 现象与现场证据

1. 进入真实专项 `太太的 BBQ Party` 后切换至「进展与成果」页签（`live-04-matter-progress.png`）：
   - 顶栏右侧已有 `待你拍板` + `✓ 办完归档`（`dsha-header-archive-matter`）；
   - 正下方仅相隔 ~50px 的 `dsha-view-matter-scope` 卡片右上角又渲染了第二个一模一样的 `✓ 办完归档`（`dsha-view-close-matter`），且卡片标题旁再次重复了 `太太的 BBQ Party` 与 `待你拍板` 徽章。
2. 两者行为不一致：点击顶栏 `dsha-header-archive-matter` 会弹出绿色 Toast `已办完归档「…」`，而点击页内 `dsha-view-close-matter`（以及主场进展页 `dsha-board-close-*`）直接静默归档，无任何 Toast 反馈。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/sidebar-slots.ts`](../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts) 第 261–280 行新增了顶栏 `dsha-header-archive-matter`（带 `showCabinetToast`）；
- [`packages/dsh-smart-assistant/src/client/session-views.ts`](../../packages/dsh-smart-assistant/src/client/session-views.ts) 第 101–105 行与第 119 行保留了旧版 `dsha-view-close-matter` / `dsha-board-close-*` 按钮，既未去重也未复用带 Toast 的归档动作。

## 复现

1. 打开任意活跃专项（如 `太太的 BBQ Party`）。
2. 点击顶部二级页签「进展与成果」。
3. 观察顶栏右侧与正文首卡右上角同时出现两个 `✓ 办完归档` 按钮。

## 修复方案（候选，未选定）

- **方案 A（抽出统一 `archiveMatterWithFeedback` 动作，并移除专项「进展与成果」页内重复按钮）**：专项归档动作统一收口到顶栏 `dsha-header-archive-matter`，删掉 `dsha-view-matter-scope` 中重复的 `✓ 办完归档` 按钮；若其他位置（如主场「进展与成果」）保留归档入口，统一复用带 Toast 的 helper。代价：需核对依赖 `dsha-view-close-matter` testid 的单测并同步迁移。
- **方案 B（保留页内按钮但改弱视觉并统一补 Toast）**：保留 `dsha-view-close-matter` 供在「进展与成果」通览完成果后就地归档，但将其与顶栏状态标签差异化（避免顶部重复标题+标签+按钮三连），并统一接入 `showCabinetToast`。代价：同屏依然存在两个归档入口。
