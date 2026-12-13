---
status: 已定性
opened: 2026-12-13
---

# 显性化与柔韧定制框架：面向 Fresh Coding Agent 与个人助手长期扩展

> 状态：已定性 ｜ 立题：2026-12-13
> 问题：后续继承本仓的 Fresh Coding Agent 如何快速理解全部定制面，并让当前架构在长期演进中具备充分暴露且柔韧的可扩展能力（覆盖 DSH 插件/组合、`vendor/dsh`、`~/deepseek-harness/_digested/`、以及 Muse / Grok Bot / Dots 思路对照）
> 历史消费者：[261213-customization-legibility-and-shell-split.md](../../settled_issues/261213-customization-legibility-and-shell-split.md)（Phase 1，已结） · [261213-sentinel-tool-policy-and-companion-seams.md](../../settled_issues/261213-sentinel-tool-policy-and-companion-seams.md)（Phase 2，已结）
> 产出的卡：[261213-customization-legibility-and-shell-split.md](../../settled_issues/261213-customization-legibility-and-shell-split.md)（Phase 1，已结） · [261213-sentinel-tool-policy-and-companion-seams.md](../../settled_issues/261213-sentinel-tool-policy-and-companion-seams.md)（Phase 2，已结）
> 结论：锁定「用 Coding Agent 改代码/写伴生插件的开发者」为第一画像，采纳方案 D 精炼版——不在 Cordis 之上再造第二套插件系统，分两阶段推进：① 显性单源图谱 + 单包内 `dsh.bundle.patch` 壳核拆层（零金样 diff，`power-user.overlay.yml` 排除 `permission`/`message-feedback`/`skill-office` 3 条红线）；② Sentinel `ToolPolicy` + MCP 四面围堵（`allow` fail-closed/`tools/change` 防重入/`guard`/Prompt 与资源围堵）+ `CabinetHostService` 三类自吃狗粮扩展位（`ToolPolicy` / Day-0+运行期 `PackSource` / `DeliverableVerifier`）与 Reference Companion Bundle；暂锁三档物理预设并暂不预造 `TriggerRegistry`。证据已完成 `vendor/dsh` 与本仓门禁/宿主源码双源核实。
> 归档：2026-12-13

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261213-audit-and-benchmarks.md](261213-audit-and-benchmarks.md) | 现状显性化审计（5 堵隐性墙）、DSH 原生能力对齐与 Muse/Grok Bot/Dots 标杆对照 | 2026-12-13 |
| [261213-architecture-options-and-roadmap.md](261213-architecture-options-and-roadmap.md) | 面向 Coding Agent 定制者的四方案比较、Owner 推荐架构定案（三条长期支点）与分阶段路线图 | 2026-12-13 |
| [261213-mechanism-deep-dive.md](261213-mechanism-deep-dive.md) | 源码级机制深挖与契约定案（MCP 四面围堵、Cordis 时序、Patch 审计、Gate 02 导出闭集、Rung 5 零金样策略） | 2026-12-13 |
