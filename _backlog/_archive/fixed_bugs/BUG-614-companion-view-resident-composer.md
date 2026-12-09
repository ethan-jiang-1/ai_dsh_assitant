---
status: 已修
severity: P2
opened: 2026-12-10
---

# BUG-614：非「对话」镜头下仍挂着会话输入座，输入变成看不见的静默死路

> 严重级别：P2（只读参考页上出现可输入却无回显的假入口，破坏主区唯一的输入心智；不改写数据，故不升 P1）｜发现：2026-12-10（用户两张截图 + 读码确认）｜状态：已修｜授权：用户 2026-12-10 点名「按流程修复」，并拍板方案 A（隐藏输入座 + 本页 sticky 页脚）｜修复落地：2026-12-10｜审查：agent — 行为 spec + 真浏览器 CDP 取证 + 负例（删规则即红）；机械门禁 `pnpm verify:fast` 全绿｜去向：none（局部 UI 呈现决定，理由住本卡与代码注释，按 note 判据豁免）

## 现象与现场证据

- 用户截图（`Progress & Files` 与 `Memory & Rules` 两个镜头）：底部仍长出原生输入卡「Message or run a task / commands, @ files or sessions」+ `Quick / Deep` + `Team: Auto`，且输入卡压住正文最后一段。
- 读码 `vendor/dsh/packages/client/ui-conversation/src/client/skeleton/ConversationContent.tsx:202-205`：`scrollBody` 里 `<Views />`（当前镜头）与 `composerSeat` 是**兄弟**节点，座位无条件渲染；座位渲染与镜头选择无关。
- 读码 `.../skeleton/DefaultConversationViews.tsx:35-45`：`conversation.view` 一次只渲染一个镜头（`.viewArea` 内），座位在其外。
- 读码 `.../contract/slots.ts:285`、`:455-467`、`.../contract/views.ts`：`conversation.view` 的注册项只有 `id/order/label`，视图 props 只有 `inspectCall / viewRequest / openView / completeViewRequest` —— 全 vendor 无「本镜头是否需要输入座」的表达，也无 `hideComposer` 一类开关。
- 读码 `.../client/stores.ts`：`view` 是 per-session 持久状态；`ui-chat` / `ui-conversation` 的提交路径无任何 `setView('chat')`（提交不切回对话镜头）。
- 读码 `.../skeleton/InputBar.tsx:546-550`：「停止」按钮住在输入座内 —— 隐藏座位会一并拿走停止入口。

## 根因（读码确认）

原生把 `conversation.view` 定义成**同一场会话的另一个视角**（trajectory 亦然），输入座是**会话级常驻**，不属于任何镜头。本插件按产品决定（[`docs/contracts/product.md`](../../../docs/contracts/product.md) `ui-trajectory` 行）把两张只读参考资料页注册进这个镜头位：页面语义与座位语义因此错位 —— 座位继续指向会话，读者以为它是本页的提问区；提交后这一轮进对话、回复渲染在 `Chat` 镜头，而页面不切换，形成「输入了、什么都没发生」的静默死路。

## 复现

1. `pnpm start`，打开交出的 URL，进入任一主理人会话。
2. 点顶部 `TA 记得的`（或 `进展与成果`）。
3. 底部输入座仍在；框内输入并回车 → 本轮进对话，但当前仍停在只读页，回复不可见。

## 修复方案（候选，未选定）

- **方案 A（选定）**：皮肤层（`theme-surface.css`，全局 CSS）在插件镜头挂载时隐藏原生 `[data-composer-seat]`；两张视图各渲染一条 sticky 页脚：只读说明 +「回到对话继续 ▸」（走 `conversation.view` 原生给的 `openView('chat', …)`），运行中追加「停止」（经 `sessions` 服务的 session face `cancel()`）。
  - 代价：依赖原生 `data-composer-seat` / 插件自有 `data-dsha-view` 两个 DOM 契约（座位标记已有先例：`theme-surface.css:45`），需守卫测试防原生改名后静默失效。
- 方案 B：不隐藏，提交时自动切回 `Chat`。代价：只读页顶着输入框的视觉矛盾保留，切页突兀。
- 方案 C：两张参考面搬出 `conversation.view`（右栏 tab / 独立面板）。代价：放弃 `product.md` 记的「伴随工作面占住 `conversation.view`」产品决定。

## 修好定义

1. 切到 `进展与成果` / `TA 记得的`：`[data-composer-seat]` 在视口内不可见，本页页脚可见且含「回到对话继续」。✅
2. 页面正文不再被输入座遮挡（最后一段不被压住）。✅
3. 点页脚「回到对话继续」→ 切回 `chat` 镜头，原生输入座复原可见。✅
4. 会话运行中停在参考页：页脚呈现运行态，并提供可用的「停止」（`cancel()` 成功）——不再出现「必须切回对话才能停」的次级死路。✅（证据边界：行为 spec 覆盖，未在真浏览器里真跑一轮对话）
5. 回归：`Chat` 镜头行为零变化（输入座、停止、`Quick / Deep`、`Team` 选择、`conversation.input.dock` 均照旧）；原生 `trajectory` 等其它视角不受影响（隐藏规则只认插件镜头标记）。✅

## 修复与证据

改动面（插件侧，`vendor/dsh` 零改动）：

- `src/client/contract/theme-surface.css`：只在插件镜头挂载时隐藏原生输入座 —— `[data-conversation-scroll]:has([data-dsha-view]) > [data-composer-seat] { display: none }`；原生 `Chat` / `trajectory` 不受影响。
- `src/client/conversation/view-footer.tsx`（新）：页脚组件 —— 只读说明 +「回到对话继续 ▸」（走原生 `conversation.view` 提供的 `openView('chat', …)`）；运行中显示「停止这一轮」，经 `sessions` 绑定的 session face `cancel()` 停轮。
- `src/client/conversation/session-views.tsx`：两个视图签名接 `openView`，四条返回路径都挂页脚。
- `src/client/contract/shared.module.css`：`.viewWrap` 撑满镜头列并去掉只为清让输入座的 120px 底垫。
- `src/client/contract/contracts.ts`：镜像 `cancel?()`（与 `ui-conversation` `service.cancel` 同形）。
- `src/client/conversation/conversation.module.css`：页脚样式（实底 + 顶部渐隐，复刻原生输入座的视觉过渡）。

证据（全部真跑过）：

- 行为 spec：`tests/client/cabinet-ui-slots.spec.ts` V3.5 S2 §5 —— ≤ 页脚在场、`openView('chat','dsha-view-footer-back')` 被调用、运行态出「停止」并触发 `cancel('sess-alpha')`、两张视图都带页脚；`28 passed`。
- 负例（真红）：把皮肤层那条规则删掉 → 同 spec `1 failed`（`Tests 1 failed | 27 passed`），随后原样还原。
- 真浏览器（CDP，1500×950，`probes/cdp/webui-shots.ts`）：`Memory & Rules` → `[data-composer-seat]` `display:none`、高 0；`Progress & Files` → 同为 `none`；点页脚按钮后 → 座位 `display:flex` 高 128、页脚消失（`seat=flex footer=gone`）；内容压短后页脚底 934 / 视口 950（贴地、无浮空）。
- 机械门禁：`pnpm typecheck` 绿；`pnpm verify:fast` 16 项通过；`pnpm check` 的测试段 `625 passed`（首轮 Gate 02 因本文件两处 `as unknown as` 判红，已改为单次断言后转绿）。
