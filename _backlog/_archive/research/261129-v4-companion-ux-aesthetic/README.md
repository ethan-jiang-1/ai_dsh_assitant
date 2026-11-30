---
status: 已定性
opened: 2026-11-29
---

# V4 私人幕僚台 UI/UX 蓝图：借鉴 Meta Muse / OpenAI Dots / xAI Grok Bot（DSH Web 落地）

> 状态：已定性 ｜ 立题：2026-11-29
> 问题：立足本仓 **DSH Web 原生环境**（零改 `vendor/dsh`，保留三档物理隔离与原生槽位），如何消化 **Meta Muse**、**OpenAI Dots**、**xAI Grok Bot** 三家 2026 代 Always-On Personal Agent 的核心 UX、UI 与背后运行机制，定型 V4 演进路线？
> 历史消费者：[261129-v4-grokbot-ux-and-native-routines.md](../../settled_issues/261129-v4-grokbot-ux-and-native-routines.md)
> 产出的卡：[261129-v4-grokbot-ux-and-native-routines.md](../../settled_issues/261129-v4-grokbot-ux-and-native-routines.md)
> 结论：经用户逐一实审 3 份可交互 HTML 原型后定案——V4 采用 **方案 C（xAI Grok Bot 味）UI/UX 与底层协同/Routines 机制**，强制交付 **明/暗双套同等精致主题**（基于 DSH 原生 `ctx.theme.overrideTokens`），并 100% 吃透 DSH 官方基线闭包原生能力（`ui-theme`、`ui-chat` `standard`/`compact`、`conversation.input.dock`、`conversation.chat.assistant-actions`、`ctx.schedule` + `dsh-skill` + `ctx.commands` + `DeskInboxWatcher` 构成 Routines、`dsh-goal` + `ui-goal` 原生持久目标、`cabinet-roster` 扩展结构化协同交接轨），零重复造影子引擎、零改动 `vendor/dsh`。
> 归档：2026-11-29（V4 `V4-S1..V4-S4` 全量落地并通过 Light/Dark 真机 CDP 终验，已升格为 [2026-11-29-v4-grokbot-ux-and-native-routines.md](../../../../notes/implemented/feature/2026-11-29-v4-grokbot-ux-and-native-routines.md)）

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261129-v4-companion-ui-ux-blueprint.md](261129-v4-companion-ui-ux-blueprint.md) | Meta Muse / OpenAI Dots / xAI Grok Bot 三家 UI/UX 与底层机制拆解、DSH 基线闭包原生能力实证矩阵及最终拍板口径 | 2026-11-29 |
| [proto-a-meta-muse.html](proto-a-meta-muse.html) | 原型 A：Meta Muse 味（反 AI 软件感 + Sentinel 分级确认卡 + 轻生成式对话卡片 + DSH 审批/交付透视） | 2026-11-29 |
| [proto-b-openai-dots.html](proto-b-openai-dots.html) | 原型 B：OpenAI Dots 味（常驻专属实体 + DSH 原生 GoalBar & 一键 Pause + 自主权规则边界） | 2026-11-29 |
| [proto-c-xai-grokbot.html](proto-c-xai-grokbot.html) | 原型 C（**拍板选定基准**）：xAI Grok Bot 味（明/暗双态高对比 + 幕僚长带队协同交接轨 + Routines 常规流程） | 2026-11-29 |
