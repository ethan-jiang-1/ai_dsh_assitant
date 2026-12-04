---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-230：窄屏下专项顶栏 `collapsedPill` 隐藏后缀后只剩无 `title` 提示的孤立数字胶囊

> 严重级别：P2（窄屏收起左栏时，顶栏右侧突然出现一个无任何文字说明和悬浮提示的橙色「1」胶囊，用户完全看不出含义）｜发现：2026-12-04（exploratory CDP 实测 `900×700` + 读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（349/349 测试 + 17 门禁） + `pnpm cdp:journeys`（5/5） + `pnpm walk:dirty`（全绿）｜去向：none
> 可关闭：是

## 现象与现场证据

1. 实测隔离启动的 Web 实例（`explore3.mjs`，`900×700` 视口，打开右侧「溯源阅读」栏，此时 `titleRowRect.width === 352px`、`hdrRect.width === 400px`）：
   - 收起左栏后，顶栏渲染 `dsha-header-collapsed-alert`；
   - 因 `@container (max-width:520px)` 命中（`.titleRow` 宽度 352px <= 520px），`.dsha-alert-suffix`（「 件等你拍板」）被 `display: none` 隐藏，胶囊内仅剩裸数字 `"1"`（`width: 33.36px`）；
   - 同时检查元素属性：该 `<button data-testid="dsha-header-collapsed-alert">` **既无 `title` 属性也无 `aria-label`**，鼠标悬停没有任何提示。
2. 同组几何探针还测得此时 `titleRowOverflows: true`（`archRect.right: 436 > titleRowRect.right: 428`），在包含返回钮、外露提醒胶囊、状态徽章与「✓ 归档」时顶栏右侧产生轻微横向溢出。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/sidebar-slots.ts`](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts#L270-L275) 构造 `collapsedPill` 时未设置 `title` 或 `aria-label`（与相邻的 `dsha-header-back-primary`、`dsha-header-matter-tag` 相比漏设提示），导致 [`theme.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts#L32) 在 `@container (max-width:520px)` 隐藏 `.dsha-alert-suffix` 后退化为无语义的纯数字。

## 复现

1. 存在至少 2 个待拍板专项，进入其中一个，打开右侧栏使对话区宽度 <= 520px（或缩窄浏览器窗口）并收起左栏。
2. 观察顶栏右上角：出现仅显示 `"1"` 的橙色胶囊，悬停无任何说明文字。

## 修复方案（候选，未选定）

- **方案 A**：在 `collapsedPill` 补充 `title` 与 `aria-label`（如 `${count} 件其他事项等你拍板 · 点击前往`），并在 `<=520px` 时显示紧凑后缀或提示文本（如 `${count} 待拍板`）替代纯数字（代价：仅 ~2 LOC，语义与可访问性立即完整）。
- **方案 B**：当容器宽度 `<=520px` 时保留短词 `待定`（`${count} 待定`）替代纯数字并补 `title`（代价：占用约 +24px 顶栏宽度，需复核 352px 顶栏预算）。

## 修好定义

- `collapsedPill` 补全 `title` 与 `aria-label`（说明有多少件事项等你拍板），且在 `@container (max-width:520px)` 下切为紧凑短后缀「待拍板」/「due」而非裸数字；同步收紧窄屏 `.titleCluster`/`.headerUtilities` 弹性尺寸防横向溢出。
- 回归测试证明：`dsha-header-collapsed-alert` 具备完整 `title`/`aria-label` 且窄屏含短后缀。

## 验收证据

- [sidebar-slots.ts](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts)、[theme.ts](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts) 与 [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts)：`collapsedPill` 补 `title`、`aria-label` 与窄屏 `.dsha-alert-short`（待拍板/due）。
