---
status: 已定性
opened: 2026-12-05
---

# UI/UX 改动后缺陷集中爆发的根因取证与系统性预防方案

> 状态：已定性 ｜ 立题：2026-12-05
> 问题：为什么每次做完 UI/UX 改动（甚至在 6-Slice 系统加固之后）仍集中冒出 15–45 个 UI/UX 与客户端接缝 Bug？今后怎样以最高 ROI 的测试资产、机械门禁、架构收口与验证节拍避免复演？
> 历史消费者：[261205 UI/UX 改动防漏治理收口卡](../../settled_issues/261205-ui-ux-change-guardrails-and-prevention.md)
> 产出的卡：[261205 UI/UX 改动防漏治理收口卡](../../settled_issues/261205-ui-ux-change-guardrails-and-prevention.md)
> 结论：已选定并全量落地 Option B+ 五切片（修复点分服务正则、裸 `.toISOString()` Gate 2、抗 Goodhart Gate 7b `<=340,000` 非空白字符+`>220` 字符行与 `[class*=]` 棘轮、4 套客户端参数化 UX 契约测试与 `routines-panel.ts` `busyRef` 单飞锁、5 视口含 `720×450` 与 8 项通用物理/`en` 探针、`cdp:journeys` J1–J10 含 `Page.reload()` 及跨面板 `rAF`/陈旧 `RightbarSeat` 修复、`walk:dirty` 晋升 CI 阻塞门与 `pnpm check:ui`），决定归入 [2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md](../../../../notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md)。
> 归档：2026-12-05

## 材料

| 文件 | 作用 | 日期 |
|---|---|---|
| [261205-ui-ux-bug-waves-forensics.md](261205-ui-ux-bug-waves-forensics.md) | 基于 `git log` 与 `HEAD (280c2d6)` 的 UI/UX 缺陷波次取证、六大复发家族与「加固后仍爆发 45 个 Bug」结构性盲区分析 | 2026-12-05 |
| [261205-prevention-architecture-options.md](261205-prevention-architecture-options.md) | 面向 UI/UX 改动的五层正交防漏体系方案、不采纳的伪方案边界与分期 ROI 选项 | 2026-12-05 |
