---
status: 已定性
opened: 2026-11-28
---

# V3 Personal Agent UX/UI 与渐进显露架构研究

> 状态：已定性 ｜ 立题：2026-11-28 ｜ 定性：2026-11-29
> 问题：承接 [V2 UI/UX 实机对照](../261128-v2-cabinet-ui-ux-evaluation/README.md)，为何 V2 工程底座已闭环但实机仍不像 Dots / Muse / Grok Bot 这类 personal agent？在不破 V2 核心护栏（物理三档隔离、原生侧栏、极薄客户端、零重型底座）的前提下，如何将 V3 定义为「前台唯一低摩擦私人主理人 + 后台按需掀盖的专业幕僚示范室」？
> 历史消费者：[产品契约（product.md）](../../../../docs/contracts/product.md) · [三档预设契约（presets.md）](../../../../docs/contracts/presets.md) · [安全契约（security.md）](../../../../docs/contracts/security.md) · [V3 落地决定笔记](../../../../notes/implemented/feature/2026-11-28-v3-personal-agent-progressive-cabinet.md)
> 产出的卡：[261128-v3-personal-agent-progressive-cabinet-plan.md](../../settled_issues/261128-v3-personal-agent-progressive-cabinet-plan.md)
> 归档：2026-11-29（V3 `S0–S5+` 落地、8 剧本原型逐页实机 CDP 对照终验与合入 `master` 全部闭环）
> 结论：V3 双层渐进显露方案（前台唯一低摩擦私人主理人 + 非阻塞异步跨席并行/FIFO 回流 + 动态 `confidentialRead` Lite-IFC + 来源分轨活记忆与 B8 增量 delta + 活收件箱 + `<1,000` 行原生槽位幕僚室）已全量落地并通过全新隔离 Day-0 全 8 剧本真机 CDP 逐页对照验收（浏览器 0 报错、`hdrs=1`、`cacheHit=93.5%`、客户端 998/1,000 行）。
> 审查：agent — 全 8 剧本实机 CDP 逐页审图对照、`pnpm diagnose --cabinet` 与 `pnpm check`（17 套件 91/91 + 17/17 门禁）全绿。

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261128-v3-diagnosis-and-progressive-architecture.md](261128-v3-diagnosis-and-progressive-architecture.md) | 基于 2026-11-28 实机痕迹、2026 标杆、本仓源码与真实 DSH 异步内核实验的 V3 根因诊断、双层渐进显露 UX/UI 蓝图、异步秒回/并行回流方案及演进路线 | 2026-11-28 |
| [v3-personal-agent-ux-prototype.html](v3-personal-agent-ux-prototype.html) | 单文件零依赖 V3 交互原型（浏览器双击即用），覆盖 Day-0 首屏、L0 轻对话 vs V2、隐形外网+活记忆、活收件箱+溯源、动态 IFC 审批、统一节律、专业幕僚室与「连灌 3 事+并行回流」共 8 条核心路径 | 2026-11-28 |
