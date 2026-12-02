---
status: 已修
severity: P1
opened: 2026-12-01
---

# BUG-127：「记忆与成果」来源会话被截成 `session-`，且 7 个新增 `dsha-*` 类缺 CSS 定义、记忆质询按钮默认 `opacity: 0` 隐身

> 严重级别：P1（记忆溯源与界面可用性级）｜发现：2026-12-01（端到端截图 + CSS 全量核查）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
在「记忆与成果」面板里，刚刚为 BUG-112 补上的来源会话显示成了毫无意义的 **`来源会话 session-`**；同时每条记忆的「改 / 别记 / 为什么记这个」按钮在非悬停状态下全部隐形（`opacity: 0`），且 BUG-110/112 新引入的 7 个 `dsha-*` 布局类在 `theme.ts` 中完全没有对应的 CSS 规则。

## 现象与现场证据

1. 实机截图 `runtime/tmp/ux-e2e-walk/07-panel-memory-hub.png`：
   - 底部 `研发团队定位` 下方的溯源行赫然渲染出：`[你的原话] 来源会话 session-`；用户既看不出是哪次会话，也不能直接点击跳转；
   - 所有 5 条记忆行右侧的「改 / 别记 / 为什么记这个」按钮全部不可见（因 `.dsha-mem-act { opacity: 0 }`），页面看起来依然只是静态清单；
   - 顶部「告诉主理人记住一条偏好或约定，回车即记…」与「搜索记忆、待办或交付…」输入框 placeholder 对比度极低，在浅色背景下几乎发白看不清。
2. 静态核查 `packages/dsh-smart-assistant/src/client/` 对 `chrome/theme.ts` 的类名覆盖：以下 7 个真实 `className` 在 [theme.ts](../../packages/dsh-smart-assistant/src/client/chrome/theme.ts) 中**零定义**：
   - `dsha-mem-prov`（[memory-hub-panel.ts:103](../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts#L103)）
   - `dsha-dock-rows`、`dsha-dock-row`（[ambient-dock.ts:95-97](../../packages/dsh-smart-assistant/src/client/ambient-dock.ts#L95-L97)）
   - `dsha-pending-block`、`dsha-pending-row`、`dsha-pending-label`、`dsha-pending-input`（[chrome/cards.ts:155](../../packages/dsh-smart-assistant/src/client/chrome/cards.ts#L155)）

## 根因（读码确认）

1. [memory-hub-panel.ts:108](../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts#L108) 对 `proposal.sessionId` 调用了 `.slice(0, 8)`；而 DSH 会话 ID 格式固定为 `session-<uuid>`，前 8 个字符恒为字面量 `"session-"`，导致 UUID 信息被 100% 切掉；
2. [theme.ts:26](../../packages/dsh-smart-assistant/src/client/chrome/theme.ts#L26) 定义 `.dsha-mem-act{opacity:0;}`，将原本用于行内铅笔图标的 hover 隐藏规则误用到了承载「对 / 改 / 别记 / 为什么记这个」四动作的新容器上；
3. BUG-110 与 BUG-112 落地时在 JSX 中新增了 `dsha-mem-prov`、`dsha-dock-rows/row`、`dsha-pending-*` 类名，但未同步往 [theme.ts](../../packages/dsh-smart-assistant/src/client/chrome/theme.ts) 追加样式规则。

## 复现

1. `pnpm start` 打开浏览器，点击左栏「记忆与成果」；
2. 观察「我的画像与偏好」底部 `研发团队定位` 一栏：来源显示为 `来源会话 session-`，且鼠标未移上去时看不到「改 / 别记 / 为什么记这个」按钮；
3. 检查 `theme.ts`：检索 `dsha-mem-prov`、`dsha-dock-rows`、`dsha-pending-block` 均无命中。

## 修复方案（选定）

- **方案 A（选定）**（会话标题/短 ID 解析 + 常显轻按钮 + 补齐 CSS 并在门禁加未定义类名守卫）：把 `sessionId` 优先映射为可读会话名（如主理人/专事标题）或剥离 `session-` 前缀后再取短码并支持一键跳转；让记忆质询条常显（低饱和度样式不抢眼）并在 `theme.ts` 补齐全部 7 个类样式与 placeholder 对比度。代价：需保持客户端体积精简。
- **方案 B（未选，理由见下）**（仅修 `.slice` 与补齐 CSS，保持 hover 显示按钮）：修复 `session-` 截断并补全 7 个类样式，但维持 `.dsha-mem-act` 悬停显现。代价：触控板/初次浏览用户依然发现不了「为什么记这个 / 别记」能力，可发现性差。

## 修好定义

1. 「记忆与成果」的来源会话显示可识别短码（剥掉 `session-` 前缀后的 8 位；有席位/专事标题时优先标题），不再出现 `来源会话 session-`。
2. 「对 / 改 / 别记 / 为什么记这个」四动作在非 hover 状态可见（低饱和常态），hover / focus 时恢复强调；行内铅笔图标保持原有悬停语义不被一并翻掉。
3. `theme.ts` 补齐 `dsha-mem-prov`、`dsha-dock-rows`、`dsha-dock-row`、`dsha-pending-block`、`dsha-pending-row`、`dsha-pending-label`、`dsha-pending-input` 七类规则；`pnpm walk` 实跑另外查出 `dsha-adv-details`（`cabinet-panel.ts:193`）同样零定义，一并补齐——界面渲染出的每个 `dsha-*` 类都能在已安装样式表命中。
4. 顶部「记住一条偏好」「搜索记忆、待办或交付」输入框 placeholder 有显式颜色 token，浅色背景下可读（实机截图判定）。
5. 测试：`tests/client/` 挂载记忆面板与 Ambient Dock，断言 1–3；样式覆盖用「渲染出的 `dsha-*` 类 ⊆ 样式表类集合」断言，替代一次性类名清单。

## 验收证据

- 代码：`memory-hub-panel.ts` 以「席位名 → 专事标题 → 去 `session-` 前缀的 8 位短码」解析来源；四动作容器 `.dsha-mem-act` 改为常显 `opacity:.72`、hover/focus 恢复 1，行内铅笔拆到独立的 `.dsha-mem-pencil` 保留悬停语义；`theme.ts` 补齐 9 个缺定义类（含 `pnpm walk` 查出的 `dsha-adv-details` 与测试查出的 `dsha-input-wrap`）并给 placeholder 显式颜色。
- 单测：`tests/client/companion-and-provenance.spec.ts` 断言 `来源会话 9ccde8f7` / `来源会话 私人主理人`、不再出现 `来源会话 session-`，并做「渲染出的 `dsha-*` 类 ⊆ 已安装样式表类集合」覆盖断言（不再维护一次性清单）。
- 实机：`pnpm walk` 记忆与成果屏 `dsha-classes-defined: used 36 / missing []`、`no-truncated-session-id` 绿（修前 missing `dsha-mem-prov`、文本含 `来源会话 session-`）。
