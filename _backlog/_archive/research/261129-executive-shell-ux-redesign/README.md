---
status: 已定性
opened: 2026-11-29
---

# 面向普通用户的桌面私人助理 UX 重塑与原生槽位布局研究（V3.5）

> 状态：已定性 ｜ 立题：2026-11-29 ｜ 定性：2026-11-29
> 问题：基于 2026-11-29 真实用户 5 分钟连续试用痕迹与带红/绿框标注的实机截图，为何 V3 在脚本化 CDP 验收全绿后，真实普通用户上手仍感到“初级、迷路、不知道谁在接我”？如何通过“做减法（移除工程师噪音）+ 做加法（把 4 块原生黄金槽位按真实操作动线各归其位）+ 统一私人助理多话题心智”，在不修改 `vendor/dsh` 的前提下彻底消除割裂感？
> 历史消费者：[产品契约（product.md）](../../../../docs/contracts/product.md) · [V3.5 落地决定笔记](../../../../notes/implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md)
> 产出的卡：[261129-ordinary-user-ux-shell-redesign.md](../../settled_issues/261129-ordinary-user-ux-shell-redesign.md)
> 归档：2026-11-29（V3.5 `S1–S4` 全量落地、全新隔离 Day-0 `M1–M6` 真机 CDP 逐屏审图终验与合入 `master` 全部闭环）
> 结论：已通过 2026-11-29 真实会话痕迹复盘、6 条普通用户操作模拟（`M1–M6`）与 `vendor/dsh` 真实槽位核查确立并全量落地 V3.5 体验方案——① 禁用 `ui-trajectory` / `ui-brand-official` / `ui-open-in-app` 去工程噪音并换中文品牌 `私人幕僚台`；② 顺应 `+ 新会话` 肌肉记忆将 `<deskDir>` 下 `cabinet-general` 新建根会话收编为同源 `primary-topic`；③ 按眼动与手动线精准落位 4 块绿框（左栏 `私人助理`/`记忆与日程`/`我的幕僚`、对话旁 `进展与成果`/`TA 记得的`、右上角全场景 `← 回到<主理人>`+活态胶囊、输入栏 `快答/深想`+`🤝 请幕僚`）；④ 同步修复 `start.sh` 漏杀旧实例与上调薄客户端预算至 `<= 1,800` 行（实测 1,701 行）。
> 审查：agent — 全新隔离 Day-0 `M1–M6` 真机 CDP 逐屏审图、`pnpm check`（17 套件 96/96 + 17/17 门禁）、`pnpm export-dist` 与 `pnpm release-smoke` 全绿。

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261129-user-journey-and-slot-architecture.md](261129-user-journey-and-slot-architecture.md) | 2026-11-29 真实对话痕迹复盘、6 条普通用户端到端操作模拟、红/绿 5 区原生 DSH 槽位精准落位、底层心智模型与技术约束核查、分切片落地路线图 | 2026-11-29 |
