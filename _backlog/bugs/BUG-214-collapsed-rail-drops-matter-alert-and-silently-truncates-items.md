---
status: 排查中
severity: P2
opened: 2026-12-04
---

# BUG-214：侧栏收起态存在两处漏报——专项内顶栏「N 件等你拍板」提醒消失，且窄栏超过 6 件专项时静默截断无溢出提示

> 严重级别：P2（收起侧栏工作时无法获知其他待拍板事项，且第 7 件起的活跃专项在窄栏不可达）｜发现：2026-12-04（exploratory CDP 测试）｜状态：排查中

## 现象与现场证据

1. **专项内收起侧栏时顶栏提醒消失**：
   - 在含 8 件待拍板专项的实测实例中，于「私人主理人」主场收起侧栏，顶栏正常显示橙色 `• 8 件等你拍板`（`live-02-collapsed.png`、`03-light-lobby-collapsed.png`）；
   - 切入 `太太的 BBQ Party` 专项后收起侧栏（`07-matter-collapsed.png`），DOM 探针确认 `sidebarCollapsed: true` 但 `collapsedAlertExists: false`，其余 7 件待拍板专项在顶栏零提示。
2. **窄栏硬截断 6 个圆点无溢出提示**：
   - 实例共有 9 件未归档专项（8 件等你拍板 + 1 件办理中 `户外Party采购方案（水果+烧烤）`），收起侧栏后窄栏仅渲染 `railDotCount: 6` 个完全相同的橙色圆点，第 7、8 件待拍板与第 9 件「办理中」专项被静默截断，既无 `+3` 溢出提示也无一键展开入口。

## 根因（读码确认）

- [`packages/dsh-smart-assistant/src/client/sidebar-slots.ts`](../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts) 第 259–283 行：当 `!isPrimaryMain`（处于专项/专席视图）时直接提前返回专项工具条，未渲染 `.dsha-collapsed-alert` 胶囊（该胶囊仅在 291–301 行的主场分支中输出）；
- [`packages/dsh-smart-assistant/src/client/action-board.ts`](../../packages/dsh-smart-assistant/src/client/action-board.ts) 第 106 行：`[...waiting, ...active, ...done].slice(0, 6)` 静态截取前 6 项，没有计算并渲染剩余数量（如 `+N` 按钮触发 `props?.expandSidebar?.()`）。

## 复现

1. 在含 `> 6` 件未归档专项的 dev 实例中点击左栏收起按钮。
2. 观察窄栏：仅显示 6 个圆点，无任何 `+N` 溢出提示，第 7 件及以后无法直达。
3. 点击其中一个专项进入专项视图并保持侧栏收起，观察顶部栏：`N 件等你拍板` 提醒胶囊消失。

## 修复方案（候选，未选定）

- **方案 A（专项顶栏补收起态紧凑提醒 + 窄栏末尾渲染 `+N` 展开钮）**：在 `sidebar-slots.ts` 非主场分支按「排除当前专项后其余待拍板数 > 0」条件渲染 `.dsha-collapsed-alert`（窄宽下可收紧为 `• N`）；在 `action-board.ts` 窄栏超过 6 项时追加一个 `+N` 按钮，点击调用 `props?.expandSidebar?.()` 展开完整看板。代价：需与 [BUG-210](BUG-210-matter-header-title-loss-and-overlap-with-right-reader.md) 统筹专项顶栏宽度预算。
- **方案 B（仅补窄栏 `+N` 与滚动，专项内不在顶栏加提醒）**：在窄栏里允许垂直滚动或展示 `+N` 展开按钮，专项顶栏保持专注模式不打扰。代价：若用户在专项内收起侧栏专注对话，无法从顶栏直接感知其他待拍板数量，需明确写入产品契约。
