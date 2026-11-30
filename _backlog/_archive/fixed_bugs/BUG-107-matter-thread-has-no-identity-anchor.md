---
status: 已修
severity: P2
opened: 2026-11-30
---

# BUG-107：专事会话没有身份锚点，用户不知道自己在「独立专事」里，误以为还要"另开一个对话"

> 严重级别：P2（次要）｜发现：2026-11-30｜状态：已修 ｜ 审查：agent — hero 锚点用例（matter 生命周期 spec）+ 客户端 dock/leading/hover 断言；金样无涉 ｜ 去向：none

## 症状

用户从客厅卡片点「进入独立对话 →」进到一个专事，头部只有一枚很小的「事 · 独立专事」标签和一个「← 回客厅」按钮，**不显示是哪一件事、当前什么状态、有几份交付物**。于是用户在专事里问：

> 能继续跟你对话来调整这个方案吗 然后你再把它放到独立的对话里吗

助手只能回答「不用搬——这个窗口本身就已经是这件事的独立专事了」。

同一个坑还出现在另外两条追问里（20:05:03、20:05:27）：用户反复问"我在哪、你能不能通知到我"，本质是**界面没有告诉他这是哪、谁在里面、状态如何**。

## 现场证据（2026-11-30，profile `dev`）

- 20:04:32 「太太的 BBQ Party」专事 `489c3953-…`：原话如上；助手 20:04:40 回复「可以，而且不用搬——这个窗口本身就已经是这件事的独立专事了…」。
- 20:05:03 「研发部门改造与工具投资」专事： 「我在私人主理人那边怎么能看到呢」。
- 20:05:27 「AI 公司收购」专事：「我如果不换到这个对话里头，我的私人助理能通知我吗」。
- 20:05:59 客厅总结：「我在这个界面上什么都看不到，只能进入对话才能看到」。

界面上仅有的线索是会话列表里的一个「事」字头像点（`packages/dsh-smart-assistant/src/client/sidebar-slots.ts:17-28`），以及卡片按钮文案「进入独立对话 →」（`packages/dsh-smart-assistant/src/client/matter-cards.ts:75`）。进入后头部确实有一枚 `事 · 独立专事` 标签和「← 回客厅」按钮（见根因），但**没有专事名、状态、交付物数**。

## 根因（已确认）

- 头部确实注入了 `conversation.session.header.utilities`（`packages/dsh-smart-assistant/src/client/sidebar-slots.ts:278` → `createHeaderUtility`，实现见 `:211-266`），但在专事会话里它只渲染两样东西：
  - 一枚静态标签 `事 · 独立专事`（`data-testid="dsha-header-matter-tag"`，`:232-237`）；
  - 一个「← 回客厅」按钮（`data-testid="dsha-header-back-primary"`，`:238-244`）。
  标签里**没有专事标题**，整条 header **没有状态、没有交付物数、没有“是否在等你”**——所以用户知道“我在某个专事里”，但不知道“是哪件事、进展到哪”。
- `createSeatLeading()` 只在侧栏列表行给出一个 12px 的「事」点（`:17-28`），同样不携带标题。
- 卡片按钮文案强调“进入独立对话”（`matter-cards.ts:75`），而进入后头部只说“独立专事”，两者没有对应关系，形成语义断层。

## 复现

1. 客厅开一个专事，点卡片进入。
2. 观察会话头部与首屏：除标题（若无标题则为空）外，无「独立专事 · 标题 · 状态 · 交付物」信息。
3. 断言（正确行为）：进入即知道这是哪个专事、它当前在什么状态、有几份交付物、是否在等自己。

## 修复关联

- `packages/dsh-smart-assistant/src/client/sidebar-slots.ts:15-46`（专事行标识）
- `packages/dsh-smart-assistant/src/client/matter-cards.ts:74-76`（进入文案）
- 可承载槽位：vendor `conversation.header` / `conversation.composer.dock` 系列（只读消费，见 `vendor/dsh/packages/client/ui-conversation/src/client/contract/slots.ts`）
- 状态模型依赖：[BUG-098](BUG-098-matter-done-status-means-turn-end-not-delivered.md)（状态语义修好后再贴到头部）

## 修好定义

1. 专事会话头部常驻一条：`独立专事 · <标题> · <状态> · <交付物数>`，状态与 [BUG-098](BUG-098-matter-done-status-means-turn-end-not-delivered.md) 的新状态集合一致。
2. 从卡片进入时该条可点击回到客厅（或提供“在客厅查看”等价入口）。
3. 空专事（尚未有交付物）显示「尚无交付」而不是空白。
4. 回归：进入任一专事，首屏无需滚动即可回答“我在哪、这事的进展、我要不要动手”。

## 修复记录

已修（同上 commit）：专事 hero 常驻 `独立专事 · <标题> · <状态> · <交付物数/尚无交付>`，状态与 BUG-098 新状态集一致，「← 回客厅」保留；空专事显示尚无交付。回归：进入任一专事首屏即答「我在哪/进展/要不要动手」。
