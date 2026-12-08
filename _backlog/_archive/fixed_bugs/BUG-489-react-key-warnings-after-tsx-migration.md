---
status: 已修
severity: P2
opened: 2026-12-08
---

# BUG-489：client TSX 迁移后仍有 25 条 React key 告警，分布在 9 个组件

> 严重级别：P2（不致功能立刻报错，但缺 key 会让 React 在列表重排/增删时复用错位的子节点状态；本包有可编辑的记忆条目与规则列表，属真实错配风险；同时是可开发期噪音）｜发现：2026-12-08（`pnpm check` 全量输出）｜状态：已修

## 现象与现场证据

- 命令：`pnpm check`（Node 24.23.0），测试阶段 stderr 反复输出
  `Warning: Each child in a list should have a unique "key" prop.`
- 计数（`grep -c '"key" prop'`）：**25 条**；按 `Check the render method of` 聚合：

  | 组件 | 条数 | 所在文件 |
  |---|---|---|
  | `CabinetMemoryHubPanel` | 5 | [`panels/memory-hub-panel.tsx`](../../../packages/dsh-smart-assistant/src/client/panels/memory-hub-panel.tsx) |
  | `CabinetAmbientDock` | 4 | [`conversation/ambient-dock.tsx`](../../../packages/dsh-smart-assistant/src/client/conversation/ambient-dock.tsx) |
  | `NRiskConfirm` | 3 | [`contract/primitives.tsx`](../../../packages/dsh-smart-assistant/src/client/contract/primitives.tsx) |
  | `NModal` | 3 | [`panels/cabinet-panel.tsx`](../../../packages/dsh-smart-assistant/src/client/panels/cabinet-panel.tsx) |
  | `CabinetProgressView` | 3 | [`conversation/session-views.tsx`](../../../packages/dsh-smart-assistant/src/client/conversation/session-views.tsx) |
  | `CabinetMainPanel` | 3 | [`panels/cabinet-panel.tsx`](../../../packages/dsh-smart-assistant/src/client/panels/cabinet-panel.tsx) |
  | `CabinetMemoryView` | 2 | [`conversation/session-views.tsx`](../../../packages/dsh-smart-assistant/src/client/conversation/session-views.tsx) |
  | `CabinetSessionMenuItem` | 1 | [`conversation/sidebar-slots.tsx`](../../../packages/dsh-smart-assistant/src/client/conversation/sidebar-slots.tsx) |
  | `CabinetAskCard` | 1 | [`conversation/matter-cards.tsx`](../../../packages/dsh-smart-assistant/src/client/conversation/matter-cards.tsx) |

- **不是本次战役引入的回归**：把 `2e4dcc2` 的旧文件 `packages/dsh-smart-assistant/src/client/memory-hub-panel.ts` 取出来对照，`card([row(…), ce('ul', …)])` 同样的数组形态、同样没有 key。**但 ts-02 的收口口径「修复 2 处 React `key` 告警」严重低估了实际数量**：真数是 25 条、9 个组件，而绿测试完全看不出来（React 只 warn）。

## 根因（读码确认）

React 只对**数组子节点**要求 key。本包把所有 children 数组都交给 `row()` / `card()` / `between()` / `stack()` 四个 helper 包装（[`cabCard`](../../../packages/dsh-smart-assistant/src/client/contract/primitives.tsx#L136) 等会把 `extra.key` 透传给外层 `div`），因此数组**成员**是否带 key 取决于每个按钮/标签 helper 的 options 参数：

- `smBtn(variant, children, onClick, extra?)` 接受 `extra.key` ✓
- `nTag(tone, children, id?)` **不接受** key ✗
- `opBtn` / `rBtn` / `muted` / `emptyRow` 各自的 options 形状不一致

迁移时只在部分调用点补了 key（多数通过 `mId(name, { key })` / `tid(name, { key })` 传入），其余调用点漏掉。

已确认的**误报排除**：`key` 藏在 `mId(...)` / `tid(...)` 的第二参数里，静态扫描时必须把这两个 helper 视作 key 载体，否则会虚报一倍以上。

## 复现

1. `pnpm check`（或 `pnpm test --lane spec`），在 `tests/client/slot-runtime-integration.spec.ts` 与 `assembled-web-boot.spec.ts` 的 stderr 里看到 25 条 `unique "key" prop` 警告。
2. 计数器基线：`grep -c 'unique "key" prop' <日志>` 应为 25，`grep -o 'render method of \`[A-Za-z]*\`' | sort -u` 应得 9 个组件。

## 修复方案（已选定）

按组件分批在**数组成员**上补 `key`，不改 helper 签名、不改任何 DOM 结构：

1. 优先用调用方已有的稳定标识（`id` / `fileName` / `lineIndex` / `seq`）；无天然标识时用语义常量（`'d'` / `'a'` / `'cancel'`）。
2. 走各 helper 现有的 options 通道：`smBtn(…, tid(name, { key: 'x' }))`；对不接受 options 的 helper（如 `nTag`）在调用处改为 `mId(...)`，或按需扩一个 `key?` 到其 options。
3. 每批修完立刻复跑第 1 步的计数器，以「警告数下降」为硬信号，直到归零。

## 修好定义

- `pnpm test` 全量输出里 `unique "key" prop` 计数 = **0**，且 `Check the render method of` 的组件集合为空。
- `pnpm lint` / `pnpm typecheck` / `pnpm verify` 全绿；`data-testid` 与 `--dsw-*` token 数量不变（现有门槛守卫保证）。
- 不新增任何 `oxlint-disable` 抑制。

## 修复记录（2026-12-08）

根因不是"漏了几个 key"，而是**包装层把单子元素当数组渲染**：`card([x])`、`muted(x)`、`sec(id, head, body)`、`pageShell(..., body)`、`svgBox(n, vb, extra, <path/>)`、`pill(..., ...tail)` 全都把收到的 children 直接交给 React，而 React 对**任意长度**的数组都要求 key——包括长度 1。

三处收敛（[`primitives.tsx`](../../../packages/dsh-smart-assistant/src/client/contract/primitives.tsx)）：

1. `childOrList(x)` —— 长度 1 的数组塌缩成单子元素，让"不是列表的包装"不再伪装成列表；
2. `tailSlots(x)` —— 位置固定的尾槽（`pill` 的计数/主操作/关闭、`sec` 的标题+正文、`pageShell` 的 body）按索引回填 key，因为这些槽的角色由位置唯一确定，索引即稳定身份；
3. `rdrBtn` 补 `key?` 通道（`smBtn`/`cabRow` 等本就有 `extra.key`）。

调用点侧另修：`renderDispatchActions` 返回的两个 `rdrBtn` 补 key（它被 `...` 展开进 `row([...])`）、`sidebar-slots` 的旋转图标改用 `keyed(...)`、`memory-hub` 的原文编辑三态与席位记忆状态链改走 `keyed(...)`。

**验收**：`pnpm test` 全量输出 `grep -c 'unique "key" prop'` = **0**（基线 25），`render method of` 集合为空；69 文件 589/589 通过、`pnpm lint` 0/0、`pnpm verify` 17/17、`vendor/dsh` 洁净。
