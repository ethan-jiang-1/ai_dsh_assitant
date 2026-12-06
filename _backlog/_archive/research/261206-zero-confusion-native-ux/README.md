---
status: 已定性
opened: 2026-12-06
---

# V5.5 零困惑原生桌面 UX：消除 DSH 工程师暴露面、对话流降噪与正交单入口

> 状态：已定性 ｜ 立题：2026-12-06
> 归档：2026-12-06
> 版本脉络：沿用本仓真实演进序列 `V1（外置壳，已否决）→ V2（双包纯核与三档隔离）→ V3（前台主理人与异步回流）→ V3.5（首轮去工程师壳与伴随视图）→ V4（双态主题与对话流初降噪）→ V5（多事项暖纸卷宗 + 原生子代理 + 薄壳行动看板 + 显性蓝图）→ V5.5（零困惑原生桌面 UX 收口）`
> 问题：在沿用现有 V5 DSH-Native-First 架构且不触碰 `vendor/dsh` 的前提下，普通高管用户还会遇到哪些难以理解、易误操作或与幕僚台心智冲突的 DSH 原生选择、对话流噪音与自家重复入口？作为 UX/UI Owner 应如何裁剪、收拢与诚实界定边界以实现 V5.5 极致体验？
> 历史消费者：V5.5 桌面幕僚台 UX 极致化迭代（已随产出卡全量落地；现行基线见 [产品契约](../../../../docs/contracts/product.md) 与 [面向普通用户的桌面私人助理 UX](../../../../notes/implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md)）
> 产出的卡：[261206-v55-zero-confusion-native-ux.md](../../settled_issues/261206-v55-zero-confusion-native-ux.md)
> 结论：已通过两切片全量落地（声明式禁用 15 项 DSH 开发者插件与 `goal`/`compact`、`ui-chat` 切 `compact`、输入栏 `medium -> deep` 同步与条件 CSS 隐藏、`/cabinet-diagnostics` 切 dev-only、右栏 `sidebar.right.tab.guide` 成果速览与表单/记忆渐进披露），并经 `pnpm test` (472/472)、`pnpm verify` (17/17) 与 `pnpm check:ui` 真机终验结案。

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261206-dsh-native-ux-audit-and-owner-decisions.md](261206-dsh-native-ux-audit-and-owner-decisions.md) | V5.5 全量实证盘点（P0–P3 共 18 项）、7 条 Owner 拍板（含上游不可改边界诚实声明）、门禁核验与两阶段切片方案 | 2026-12-06 |
| [prototype-target-ui.html](prototype-target-ui.html) | V5.5 最终调整后全界面高保真交互式 HTML 原型（含 `compact` 对话流、净化 4 条 `/` 菜单、真实两级 `ModelSelect`、正交导航、净化设置弹窗与透视对比模式） | 2026-12-06 |
