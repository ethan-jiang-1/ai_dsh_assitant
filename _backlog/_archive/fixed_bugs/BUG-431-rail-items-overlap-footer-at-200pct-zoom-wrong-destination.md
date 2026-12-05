---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-431：200% 缩放/矮视口下左栏事项栈钻到底部导航下面——点事项跳到「流程规则」等错误页面，「展开全部」还被压出屏幕

> 严重级别：P1（无障碍常用设置 200% 缩放下，主路径「从 rail 打开事项」被底部导航覆盖：点第 3–6 行分别落到 记忆/流程规则/我的幕僚，事项根本打不开；「展开全部 N 件事项」在视口外）｜发现：2026-12-05（CDP 设备矩阵 800×428 CSS = 1600×857 @ dSF2；另一路 800×428 dSF1 复现）｜状态：已修 ｜ 审查：agent — 根因证据、回归测试与全量 `pnpm check` 均通过 ｜ 去向：none

## 现象与现场证据

**环境**：`runtime/harness-home` 隔离副本，Chromium；`Emulation.setDeviceMetricsOverride {width:800,height:428,deviceScaleFactor:2}`（等价浏览器 200% 缩放）与 `{800,428,1}` 均复现。

1. 800×428 CSS 时左栏自动收成 56px rail，事项栈从 y=160 起、每项 36px：
   ```
   dsha-board-item-…7157888c  y=160  hit → 自身 dot
   dsha-board-item-…442e0730  y=202  hit → 自身 dot
   dsha-board-item-…01c9eef4  y=244  hit → footer 图标（SVG）
   dsha-board-item-…96a33116  y=286  hit → footer 图标
   dsha-board-item-…b8fad59d  y=328  hit → footer 图标
   dsha-board-item-…bb7dc807  y=370  hit → footer 图标
   dsha-footer-utils          y=244  h=124（固定覆盖 244–368）
   dsha-rail-overflow（展开全部 8 件） y=412..448 → 视口高 428，中心不可见
   ```
2. 用真实鼠标点第 4 行（`销售团队外出Party与预算申请`，中心 (28,304)）：打开的是 **「流程规则」** 页面（body 文本「这里是你定义的流程规则…」），不是该事项；点第 3 行 (28,266) 打开 **「记忆与成果」**（tester D 的 d32 逐项 hit 结果与 coordinator 的 t45 一致）。
3. 768×900、1024×768（100%）无重叠（footer y=720 / 675，事项 y≤553），所以只在缩放/矮视口触发；1600×857 正常。

**证据文件**（scratch，不入库）：
- `runtime/tmp/scratch/r2/evidence/t45/01-vp-800-428-2.png`（重叠现场）与同次测量输出（footer y=244 h=124）。
- tester D：`runtime/tmp/scratch/r2/evidence/D-reader/01-W2-800-rail-hits.png`、`02-X2-after-sales-row.png`、`d31.log`、`d32.log`（逐项 rect + `elementFromPoint` 结果 + 点击后页面文本）。

## 根因（读码确认 + 假设）

- 读码：`.dsha-board-rail` 设 `height:100%; max-height:100%; overflow-y:auto`，但上方没有为底部固定导航预留高度的机制（[`theme-styles.ts`](../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 第 1870–1882 行）；`.dsha-footer-utils.rail` 是另一条固定/吸底布局（第 2219–2224 行），在矮视口下覆盖在 rail 的下半段上。
- 实测：footer 覆盖区从 y=244 起，正好压住第 3 项开始的 4 个按钮；rail 的滚动区域并未因此缩短（`railOverflow` 中心仍在视口外），说明高度分配/滚动容器没有扣除 footer 的实际占位。具体是 flex 父级高度还是 footer 的定位造成覆盖，需要在实现时确认（本卡只钉住可复现事实与 CSS 位置）。

## 复现

1. 1600×857 窗口加载后，用 CDP 设置 `Emulation.setDeviceMetricsOverride {width:800,height:428,deviceScaleFactor:2}`（或把浏览器缩放到 200%）。
2. 左栏收成 rail 后，用鼠标点第 3/4 行事项图标。
3. 观察：打开的是「记忆与成果」/「流程规则」/「我的幕僚」，不是该事项；「展开全部 8 件事项」按钮在屏幕下方不可见。

## 修复方案（候选，未选定）

- 方案 A：rail 与 footer 用同一 flex 列布局，rail `flex:1 1 auto; min-height:0`，footer `flex:none`，彻底不靠覆盖/绝对定位；矮视口下 rail 自己滚动。（代价：改布局根，需回归 1600/1280/1024 与折叠/展开切换。）
- 方案 B：给 rail 加 `padding-bottom: <footer 高度 + 8px>`，并让 footer 不透明吸底；同时把「展开全部」放在 rail 顶部而非底部。（代价：小改，但 footer 高度随宽度/语言变化，需用 CSS 变量统一。）
- 方案 C：200% 缩放/`max-height < 600px` 时改为「事项抽屉」——rail 只留首页与「全部事项」按钮，点开全屏列表。（代价：新交互面，改动最大但最可访问。）

## 修复方案（选定）

采用方案 A + B 的组合：

1. `.dsha-board-rail` 改为 `flex:1 1 auto; height:auto; min-height:0; overflow-y:auto; scrollbar-width:thin`，在原生 `regionArea` 内占据剩余高度并自行滚动，不再依赖百分比高度。
2. `overscroll-behavior:contain` 防止滚轮穿透；`.dsha-footer-utils.rail` 固定 `flex:none; position:relative; z-index:1`，与 rail 分层清晰。
3. 「展开全部 N 件事项」从 rail 末尾移到 home 锚点之后，矮视口下无需滚动即可见。
4. 回归断言 CSS 与 DOM 顺序；实机 800×428 复核作为补充证据。

## 修好定义

1. 800×428（200% 缩放等价）下 rail 是边界明确的滚动容器：滚动到底可见全部事项与「展开全部」，事项不再绘制到 footer 区域下面。
2. 「展开全部」按钮位于 rail 第二个子节点（home 之后），初始视口内可见可点。
3. 点击任一可见事项打开对应事项会话，不再打开「流程规则 / 记忆与成果」等 footer 页面。
4. 回归测试断言上述 CSS 与 DOM 顺序；1600×857 与 1024×768 布局不回归。

## 验收证据

- `pnpm test:spec -- action-board-and-native-ux`：断言 rail 为 `flex:1 1 auto; min-height:0; overflow-y:auto` 的滚动容器、「展开全部」位于 home 之后（初始视口可见）。
- `pnpm walk:dirty`：1024×560 窄轨几何检查绿（railItems=3, railActive=true），1024/1280/1440 无几何违规；`pnpm cdp:journeys` 8/8。
- `pnpm check`：424 passed / 1 skipped（live 无 Key） / 17 门禁全绿；`pnpm cdp:journeys` 8/8；`pnpm walk:dirty` 4 视口全绿。
