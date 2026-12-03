---
status: 已修
severity: P1
opened: 2026-12-04
---

# BUG-210：打开右侧「溯源阅读」时专项顶栏标题被挤没（1440px）且窄屏（1024px/900px）控件文字直接重叠

> 严重级别：P1（核心「专项对话 + 右栏核验文档」并排场景顶栏直接穿帮重叠）｜发现：2026-12-04（exploratory CDP 测试）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `pnpm check` + `pnpm cdp:journeys` + 1024px 实机 CDP 几何验证｜去向：none
> 可关闭：是

## 现象与现场证据

在包含真实专项与交付物的隔离克隆实例中打开 `太太的 BBQ Party`，并从「进展与成果」点击「右栏溯源阅读」展开右侧边栏后，分别在三种常见笔记本/窗口视口下实测并截图：

1. **1440×900**（中栏顶栏实际宽度 `hdrWidth: 512px`）：
   - 专项标题 `太太的 BBQ Party` 被挤压至完全不可见；顶栏仅剩 `← 私人主理人`、`1 个子智能体 v`、`...`、`待你拍板`、`✓ 办完归档`、`我的幕僚`。
2. **1024×768**（`hdrWidth: 400px`）与 **900×700**：
   - `待你拍板` 橙色徽章直接压盖在原生 `1 个子智能体 v` 下拉按钮文字正上方，视觉上呈现叠字乱码（`...1 个子[待你拍板]体 v`）；
   - `← 私人主理人`（`x: 310..406`）与更多菜单按钮（`x: 398..426`）也发生横向碰撞。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/sidebar-slots.ts`](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts) 第 221–232 行在 `conversation.session.header.actions` 注入了不可压缩的 `← 私人主理人`（`flex-shrink: 0`）；
- 同文件第 275–283 行在 `conversation.session.header.utilities` 一次性注入了 3 个不收缩控件：`dsha-header-matter-tag`（`待你拍板`）、`dsha-header-archive-matter`（`✓ 办完归档`）以及与左栏底部常驻「幕僚」完全重复的 `dsha-header-cabinet-btn`（`我的幕僚`，宽约 70px）；
- 叠加 DSH 原生的会话标题、预设标签、`1 个子智能体` 按钮与 `...` 菜单后，中栏在右侧边栏展开时仅剩 400–512px，必然先挤没标题、再导致左右两区控件互相压盖。

## 复现

1. 在 1440×900 视口下打开任意含交付物和子代理记录的专项会话（如 `太太的 BBQ Party`）。
2. 打开该专项的「进展与成果」页签，点击「右栏溯源阅读」展开右侧边栏，再切回「对话」页签：可见专项标题已消失。
3. 将窗口宽度缩至 1024×768 或 900×700：可见顶栏 `待你拍板` 与 `1 个子智能体` 文字直接重叠。

## 修好定义

1. 移除专项顶栏右侧与左栏底部重复的 `dsha-header-cabinet-btn`（`我的幕僚`），保留主场顶栏右侧状态胶囊；
2. 通过 CSS 保证专项顶栏在右侧栏展开的 1440px / 1024px / 900px 窄中栏下，标题区域保留可读取最小宽度且 `← 返回` 与右侧控件互不压盖重叠；
3. 客户端单测 + 实机多视口 CDP 几何检查零重叠。

## 验收证据

- [sidebar-slots.ts](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts) · [theme.ts](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts)：移除专项顶栏重复 `dsha-header-cabinet-btn`，使用 DSH `.titleRow` 容器查询收敛 `← 返回` 与右侧控件间距并保障 `[class*="crumbCurrent"]` 最小可读宽度；
- [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts) + 实机 1024×768 Chrome CDP 验证：`titleW: 236`、`backArchOverlap: 0`、`titleBackOverlap: 0`。

## 修复方案（已选定）

- **方案 A（删冗余 + 窄宽容器响应折叠）**：从专项顶栏移除与左栏底部重复的 `我的幕僚` 按钮；在专项视图顶栏基于中栏容器宽度（`@container` 或窄态类）将 `← 私人主理人` 折叠为 `← 返回`、把 `待你拍板` 缩为紧凑态或收进标题旁，保证专项标题至少保留 `min-width: 80px` 截断显示。代价：需为中栏顶栏容器补少量 CSS 响应规则并更新对应 DOM 断言。
- **方案 B（仅删冗余 + 收敛专项顶栏为双控件）**：专项顶栏仅保留左侧 `← 私人主理人` 与右侧 `✓ 办完归档`（状态角标退回左栏和专项内页签，不再占顶栏宽度），并允许原生标题 `min-width: 72px; flex: 1 1 auto`。代价：专项顶栏不再单独显示「待你拍板」状态文字，但 1024px 下零拥挤。
