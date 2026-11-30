---
status: 已修
severity: P2
opened: 2026-11-30
---

# BUG-103：`matter.summary` 取「最后一条回复的第一行」，卡片/悬浮卡/dock 常显示半句话

> 严重级别：P2（次要）｜发现：2026-11-30｜状态：已修 ｜ 审查：agent — summarizeMatterReply 四例纯核用例（句末终止符截断/去表格前缀/长句省略号/空串）；isSubstantiveSummary 正反例；宿主用例断言机制解释句不覆盖摘要 ｜ 去向：none

## 症状

专事卡、侧栏悬浮卡、ambient dock 的 title 上显示的摘要，经常是一句没有主语、没有结论的碎句，例如：

- 「分两处看，我说明白：」
- 「不会。这个画面没有‘推送通道’：我不切回本对话，就看不到此处的任何东西…」
- 「可以，而且不用搬——这个窗口本身就已经是这件事的独立专事了…」

它们是**助手最后一条回复的第一行**，不是这件事的摘要。而且每发生一轮对话就被覆盖一次：交付完成后主人再问一句「能通知我吗」，专事卡上的摘要就从交付结论变成了这句反问。

## 现场证据（2026-11-30，profile `dev`）

`cabinet/shared/matters.json` 三条记录（当时）：

```json
{ "title": "研发部门改造与工具投资", "summary": "分两处看，我说明白：" }
{ "title": "太太的 BBQ Party",      "summary": "可以，而且不用搬——这个窗口本身就已经是这件事的独立专事了…" }
{ "title": "AI 公司收购",            "summary": "不会。这个画面没有“推送通道”：我不切回本对话，就看不到此处的任何东西…" }
```

对应源码取首行逻辑见下。渲染面：

- `packages/dsh-smart-assistant/src/client/matter-cards.ts:59`（`const summary = matter?.summary ?? …`）→ 卡片 `.dsha-matter-sum`
- `packages/dsh-smart-assistant/src/client/sidebar-slots.ts:62`（hover 卡）
- `packages/dsh-smart-assistant/src/client/ambient-dock.ts:48`（dock pill 的 `title`）

## 根因（已确认）

`packages/dsh-smart-assistant/src/host/roster-bridge.ts:115-137` 的 `summarizeMatterText(raw)`：

- 按行切分，跳过 `#`、`|`、`---`、`[`、`<` 开头的行；
- 取**第一个长度 ≥8 的行**，清洗后截 110 字；
- 失败再退到"第一个 ≥4 字"的行，最后退到整段截断。

也就是说：它不是摘要器，是"第一行非表格文本"取词器。而调用点有两处：

- `:430-448` `handleMatterTurnEnd()`：每次 `turn/end` 用最新回复覆盖 `summary`；
- `:406-427` `syncMatterFromDispatch()`：派单回传时用回传正文覆盖。

## 复现

1. 开一个专事，让助手回一段以短句开头的正文（如「分两处看，我说明白：」后接列表）。
2. 查 `cabinet/shared/matters.json`：`summary` 变成该短句。
3. 看客厅卡片/hover/dock title：显示该短句。
4. 再在专事里问一句无关的话，`summary` 被再次覆盖。

## 修复关联

- `packages/dsh-smart-assistant/src/host/roster-bridge.ts:115-137`（`summarizeMatterText`）
- `packages/dsh-smart-assistant/src/host/roster-bridge.ts:406-448`（两处覆盖调用）
- `packages/dsh-smart-assistant/src/client/matter-cards.ts:59`、`sidebar-slots.ts:62`、`ambient-dock.ts:48`（渲染）

## 修好定义

1. 有交付物的专事，摘要优先取「交付结论/首个交付路径所在段落」，而不是最后一条回复的第一行。
2. 新一轮普通对话结束时，**不得**用无结论的短句覆盖已有摘要；至少满足「新摘要包含结论词或交付路径」才允许覆盖，否则保留旧值。
3. 摘要长度以完整句子为界（不以 110 字符硬切）；显示端已有省略号可保留。
4. 回归：三种场景（交付后追问 / 反问式回复 / 列表开头）下，摘要均不低于“可独立读懂”的判据。

## 修复记录

已修（同上 commit）：摘要按句末终止符截断不再 110 字硬切；覆盖门槛——新摘须含交付路径或结论词才允许覆盖，否则保留旧值；有交付物时优先取含 deliverables/ 的句子。
